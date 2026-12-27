"""Tally sync agent for the Khata dashboard.

Runs on the PC (or LAN) where TallyPrime is open, pulls ledgers and vouchers
over Tally's XML port, and pushes them as JSON to your own HTTPS endpoint.
Every push is a complete snapshot of the period, so edits, deletions and
back-dated entries of any age come through, and a lost server refills itself.
Only outbound calls are made, so nothing on the office network is exposed.

Standard library only (Python 3.9+). Settings live in khata.ini next to this file
(see khata.example.ini). The names there are the ones
below in lower case. An environment variable of the same name wins over the file:

    TALLY_URL       Tally's HTTP port         default http://127.0.0.1:9000
    TALLY_COMPANY   company name as in Tally  required
    SYNC_URL        your API endpoint         required, e.g. https://api.example.com/tally/sync
    SYNC_TOKEN      bearer token for your API required
    SYNC_EVERY      seconds between runs      default 300
    SYNC_FROM       first date to send        default 1 April, the start of the financial year (YYYY-MM-DD)

In TallyPrime, turn the HTTP server on (act as Server or Both, port 9000) and
keep the company loaded. Run:  python tally_sync.py

    --check   read Tally and print totals to compare with Tally's own reports; sends nothing
    --once    sync one time and stop
"""

from __future__ import annotations

import configparser
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG_FILE = os.path.join(HERE, "khata.ini")
LOG_FILE = os.path.join(HERE, "khata.log")


def read_config(path: str) -> dict:
    parser = configparser.ConfigParser(interpolation=None)
    parser.read(path, encoding="utf-8-sig")  # Notepad and PowerShell may add a BOM
    return dict(parser["khata"]) if parser.has_section("khata") else {}


_file: dict = {}


def setting(name: str, default: str = "") -> str:
    return os.environ.get(name) or _file.get(name.lower()) or default


TALLY_URL = "http://127.0.0.1:9000"
COMPANY = ""
SYNC_URL = ""
SYNC_TOKEN = ""
SYNC_EVERY = 300
SYNC_FROM = ""
SYNC_PRIOR_YEAR = True
_prior_year: dict = {}  # last year's vouchers, read once a day because they rarely change


def _truthy(value: str, default: bool = True) -> bool:
    v = (value or "").strip().lower()
    if not v:
        return default
    return v not in ("0", "no", "false", "off")


def load_settings(config_path: str | None = None) -> dict:
    """Load or reload settings from khata.ini; environment variables still win."""
    global CONFIG_FILE, _file, TALLY_URL, COMPANY, SYNC_URL, SYNC_TOKEN, SYNC_EVERY, SYNC_FROM, SYNC_PRIOR_YEAR
    if config_path is not None:
        CONFIG_FILE = config_path
    _file = read_config(CONFIG_FILE)
    TALLY_URL = setting("TALLY_URL", "http://127.0.0.1:9000")
    COMPANY = setting("TALLY_COMPANY")
    SYNC_URL = setting("SYNC_URL")
    SYNC_TOKEN = setting("SYNC_TOKEN")
    SYNC_EVERY = int(setting("SYNC_EVERY", "300"))
    SYNC_FROM = setting("SYNC_FROM")
    SYNC_PRIOR_YEAR = _truthy(setting("SYNC_PRIOR_YEAR"), default=True)
    return dict(_file)


load_settings()

# Between full reads the agent only asks Tally whether anything changed, which is
# quick. A full read still happens this often, in case a change goes unnoticed.
FULL_READ_EVERY = 3600

# Voucher types that never touch the accounts, by Tally's built-in names.
NOT_ACCOUNTING = {
    "sales order", "purchase order", "delivery note", "receipt note", "rejections in", "rejections out",
    "stock journal", "physical stock", "memorandum", "reversing journal", "material in", "material out",
    "job work in order", "job work out order", "attendance",
}

# Tally sometimes emits control characters as &#4; etc., which break XML parsers.
_BAD_REFS = re.compile(r"&#(?:x0*[0-8bcef]|x0*1[0-9a-f]|0*[0-8]|0*1[1-9]|0*2[0-9]|0*3[01]);", re.I)
_BAD_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def collection_request(name: str, tally_type: str, fields: str, extra_vars: str = "") -> str:
    """Build an XML export request that defines an inline TDL collection."""
    return f"""<ENVELOPE>
 <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST>
  <TYPE>Collection</TYPE><ID>{name}</ID></HEADER>
 <BODY><DESC>
  <STATICVARIABLES>
   <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
   <SVCURRENTCOMPANY>{escape(COMPANY)}</SVCURRENTCOMPANY>{extra_vars}
  </STATICVARIABLES>
  <TDL><TDLMESSAGE>
   <COLLECTION NAME="{name}" ISMODIFY="No">
    <TYPE>{tally_type}</TYPE>
    <FETCH>{fields}</FETCH>
   </COLLECTION>
  </TDLMESSAGE></TDL>
 </DESC></BODY>
</ENVELOPE>"""


def period_vars(start: date, end: date) -> str:
    # Keep TYPE="Date". Without it TallyPrime 7.1 freezes on the ledger balances until it is killed.
    return (
        f'\n   <SVFROMDATE TYPE="Date">{tally_date(start)}</SVFROMDATE>'
        f'\n   <SVTODATE TYPE="Date">{tally_date(end)}</SVTODATE>'
    )


def ask_tally(xml_request: str) -> ET.Element:
    req = urllib.request.Request(
        TALLY_URL,
        data=xml_request.encode("utf-8"),
        headers={"Content-Type": "text/xml; charset=utf-8"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        raw = resp.read()
    # Tally answers in UTF-8, or UTF-16 when it exports Unicode data.
    text = raw.decode("utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else raw.decode("utf-8", "replace")
    text = _BAD_CHARS.sub("", _BAD_REFS.sub("", text))
    root = ET.fromstring(text)
    error = root.findtext(".//LINEERROR")
    if error:
        raise RuntimeError(f"Tally error: {error}")
    if (root.findtext("./HEADER/STATUS") or "1").strip() == "0":
        raise RuntimeError("Tally refused the request")
    return root


def fetch_collection(name: str, tally_type: str, fields: str, extra_vars: str = "", allow_empty: bool = False) -> list:
    """Rows of a collection. An unexpectedly empty answer is an error, never "there is nothing"."""
    root = ask_tally(collection_request(name, tally_type, fields, extra_vars))
    collection = root.find(".//COLLECTION")
    if collection is None:
        raise RuntimeError(f"Tally sent no {tally_type} collection. Is the company open?")
    rows = collection.findall(tally_type.upper())
    if not rows and not allow_empty:
        raise RuntimeError(f"Tally sent an empty {tally_type} list. Is the company open?")
    return rows


def row_name(el: ET.Element) -> str:
    return (el.get("NAME") or el.findtext("NAME") or "").strip()


def text_of(el: ET.Element, tag: str) -> str:
    return (el.findtext(tag) or "").strip()


def fetch_parents(name: str, tally_type: str) -> dict:
    return {row_name(el): text_of(el, "PARENT") for el in fetch_collection(name, tally_type, "Name, Parent")}


def ancestors(name: str, parents: dict) -> list:
    """The name itself, then each parent up to the top."""
    chain = []
    while name and name not in chain and name.lower() != "primary":
        chain.append(name)
        name = parents.get(name, "")
    return chain


def amount(value) -> float:
    """Tally amounts are plain numbers; negative means debit. Blank is zero, anything else is an error."""
    value = (value or "").replace(",", "").strip()
    try:
        return float(value or 0)
    except ValueError:
        raise RuntimeError(f"Could not read the amount {value!r} from Tally") from None


def tally_date(d: date) -> str:
    return d.strftime("%Y%m%d")


def fetch_change_marker() -> tuple:
    """Counters Tally raises on every master or voucher change. Also proves the company is open."""
    rows = fetch_collection("SyncCompany", "Company", "Name, AltMstId, AltVchId")
    for el in rows:
        if row_name(el).casefold() == COMPANY.casefold():
            return text_of(el, "ALTMSTID"), text_of(el, "ALTVCHID")
    raise RuntimeError(f"{COMPANY!r} is not open in Tally. Open now: {', '.join(row_name(el) for el in rows)}")


def fetch_ledgers(start: date, end: date) -> list:
    parents = fetch_parents("SyncGroups", "Group")
    base_fields = "Name, Parent, OpeningBalance, ClosingBalance"
    try:
        rows = fetch_collection(
            "SyncLedgers",
            "Ledger",
            f"{base_fields}, Email, LedgerPhone, LedgerMobile",
            period_vars(start, end),
        )
    except Exception:
        rows = fetch_collection("SyncLedgers", "Ledger", base_fields, period_vars(start, end))
    out = []
    for led in rows:
        item = {
            "name": row_name(led),
            "groups": ancestors(text_of(led, "PARENT"), parents),
            "opening_balance": amount(led.findtext("OPENINGBALANCE")),
            "closing_balance": amount(led.findtext("CLOSINGBALANCE")),
        }
        phone = text_of(led, "LEDGERMOBILE") or text_of(led, "LEDGERPHONE")
        email = text_of(led, "EMAIL")
        if phone:
            item["phone"] = phone
        if email:
            item["email"] = email
        out.append(item)
    return out


def fetch_vouchers(start: date, end: date) -> list:
    """Accounting vouchers in the period, each with every ledger line it touches."""
    type_parents = fetch_parents("SyncVoucherTypes", "VoucherType")
    fields = "Date, VoucherTypeName, VoucherNumber, Narration, GUID, IsCancelled, IsOptional, AllLedgerEntries"
    rows = fetch_collection("SyncVouchers", "Voucher", fields, period_vars(start, end), allow_empty=True)
    vouchers = []
    for v in rows:
        if "yes" in (text_of(v, "ISCANCELLED").lower(), text_of(v, "ISOPTIONAL").lower()):
            continue
        type_name = text_of(v, "VOUCHERTYPENAME")
        base_type = (ancestors(type_name, type_parents) or [type_name])[-1]
        if base_type.lower() in NOT_ACCOUNTING:
            continue
        day = datetime.strptime(text_of(v, "DATE"), "%Y%m%d").date()
        if not start <= day <= end:  # some Tally exports ignore the requested period
            continue
        lines = v.findall("ALLLEDGERENTRIES.LIST") or v.findall("LEDGERENTRIES.LIST")
        totals: dict = {}
        cost_centres_by_ledger: dict = {}
        for line in lines:
            ledger = text_of(line, "LEDGERNAME")
            if ledger:
                totals[ledger] = totals.get(ledger, 0.0) + amount(line.findtext("AMOUNT"))
                for cc in line.findall(".//COSTCENTREALLOCATIONS.LIST"):
                    cc_name = text_of(cc, "NAME")
                    if cc_name:
                        cc_map = cost_centres_by_ledger.setdefault(ledger, {})
                        cc_map[cc_name] = cc_map.get(cc_name, 0.0) + amount(cc.findtext("AMOUNT"))
        entries = []
        for name, total in totals.items():
            entry: dict = {"ledger": name, "amount": round(total, 2)}
            cc_map = cost_centres_by_ledger.get(name)
            if cc_map:
                allocs = [
                    {"name": cc_name, "amount": round(cc_amt, 2)}
                    for cc_name, cc_amt in cc_map.items()
                    if abs(cc_amt) > 0.005
                ]
                if allocs:
                    entry["cost_centres"] = allocs
            entries.append(entry)
        vouchers.append({
            "guid": text_of(v, "GUID"),
            "date": day.isoformat(),
            "type": type_name,
            "base_type": base_type,
            "number": text_of(v, "VOUCHERNUMBER"),
            "narration": text_of(v, "NARRATION"),
            "entries": entries,
        })
    if vouchers and not any(v["entries"] for v in vouchers):
        raise RuntimeError("Tally sent vouchers without their ledger lines")
    return vouchers


def tally_text_date(value: str):
    """Report exports write dates like 1-Apr-2026 or 1-Apr-26."""
    value = (value or "").strip()
    for fmt in ("%d-%b-%Y", "%d-%b-%y", "%Y%m%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def fetch_bills(report: str, kind: str, as_of: date) -> list:
    """Open bills from Tally's own Bills Receivable / Bills Payable report.

    Needs bill-wise details turned on for party ledgers. The report comes back as
    a flat run of BILLFIXED, BILLCL, BILLDUE and BILLOVERDUE elements per bill.
    """
    request = f"""<ENVELOPE>
 <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST>
  <TYPE>Data</TYPE><ID>{report}</ID></HEADER>
 <BODY><DESC>
  <STATICVARIABLES>
   <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
   <SVCURRENTCOMPANY>{escape(COMPANY)}</SVCURRENTCOMPANY>
   <SVTODATE TYPE="Date">{tally_date(as_of)}</SVTODATE>
  </STATICVARIABLES>
 </DESC></BODY>
</ENVELOPE>"""
    root = ask_tally(request)
    bills, current = [], None
    for el in root.iter():
        if el.tag == "BILLFIXED":
            current = {
                "kind": kind,
                "party": el.findtext("BILLPARTY", ""),
                "ref": el.findtext("BILLREF", ""),
                "date": tally_text_date(el.findtext("BILLDATE", "")),
                "due_date": None,
                "pending": None,
            }
            bills.append(current)
        elif current is not None and el.tag == "BILLCL":
            current["pending"] = amount(el.text)
        elif current is not None and el.tag == "BILLDUE":
            current["due_date"] = tally_text_date(el.text)

    unreadable = [b for b in bills if not b["party"] or b["pending"] is None]
    if unreadable:
        raise RuntimeError(f"{len(unreadable)} of {len(bills)} rows in {report} could not be read")
    if bills and not any(b["due_date"] for b in bills):
        raise RuntimeError(f"No due dates could be read in {report}")
    # Make "pending" positive for money owed the usual way round. A bill with the
    # opposite sign to the rest is an advance, and must stay negative.
    if sum(b["pending"] for b in bills) < 0:
        for b in bills:
            b["pending"] = -b["pending"]
    return [b for b in bills if b["pending"]]


def push(payload: dict) -> None:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    body = gzip.compress(raw, compresslevel=6)
    headers = {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "Authorization": f"Bearer {SYNC_TOKEN}",
    }
    req = urllib.request.Request(SYNC_URL, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            if resp.status >= 300:
                raise RuntimeError(f"Push failed with HTTP {resp.status}")
        return
    except urllib.error.HTTPError as exc:
        # Better this year's books without last year's than nothing at all.
        if exc.code == 413 and "prior_vouchers" in payload:
            return push({k: v for k, v in payload.items() if k != "prior_vouchers"})
        # Older servers reject gzipped bodies with 400 ("body is not JSON") or 415/501.
        if exc.code not in (400, 415, 501):
            raise

    plain_headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {SYNC_TOKEN}",
    }
    plain_req = urllib.request.Request(SYNC_URL, data=raw, headers=plain_headers, method="POST")
    with urllib.request.urlopen(plain_req, timeout=60) as resp:
        if resp.status >= 300:
            raise RuntimeError(f"Push failed with HTTP {resp.status}")


def period_start(today: date) -> date:
    if SYNC_FROM:
        return date.fromisoformat(SYNC_FROM)
    return date(today.year if today.month >= 4 else today.year - 1, 4, 1)


def prior_year_range(start: date) -> tuple[date, date]:
    """The 12-month period ending the day before `start` (leap-year safe)."""
    try:
        prev_start = date(start.year - 1, start.month, start.day)
    except ValueError:
        prev_start = date(start.year - 1, start.month, 28)
    return prev_start, start - timedelta(days=1)


def fetch_prior_year(start: date, today: date) -> list:
    key = (COMPANY, start, today)
    if key not in _prior_year:
        vouchers = fetch_vouchers(*prior_year_range(start))
        _prior_year.clear()
        _prior_year[key] = vouchers
    return _prior_year[key]


def read_books() -> dict:
    today = date.today()
    start = period_start(today)
    payload = {
        "format": 2,
        "company": COMPANY,
        "synced_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "period": {"from": start.isoformat(), "to": today.isoformat()},
        "ledgers": fetch_ledgers(start, today),
        "vouchers": fetch_vouchers(start, today),
        "bills": None,
    }
    # Bill-wise outstanding gives the dashboard Tally's own due dates and lateness.
    # Without it the dashboard works bills out from vouchers, and says so.
    try:
        payload["bills"] = (
            fetch_bills("Bills Receivable", "receivable", today)
            + fetch_bills("Bills Payable", "payable", today)
        )
    except Exception as exc:  # noqa: BLE001
        print(f"Could not read bill-wise outstanding, sending without it: {exc}", file=sys.stderr)
    # Last year's vouchers, for comparisons only. They come last and stay separate, so they can
    # disturb neither the balances nor the totals check, and a failure here never stops the sync.
    if SYNC_PRIOR_YEAR:
        try:
            prior = fetch_prior_year(start, today)
            if prior:
                payload["prior_vouchers"] = prior
        except Exception as exc:  # noqa: BLE001
            print(f"Could not read previous-year vouchers, continuing without them: {exc}", file=sys.stderr)
    return payload


def summary(books: dict) -> str:
    bills = "no bill-wise data" if books["bills"] is None else f"{len(books['bills'])} open bills"
    return (f"{len(books['ledgers'])} ledgers, {len(books['vouchers'])} vouchers and {bills} "
            f"({books['period']['from']} to {books['period']['to']})")


def sync_step(sent_marker=None, sent_at: float = 0.0, force: bool = False, now: float | None = None) -> tuple:
    """Ask Tally for its change marker, push a full read if changed or due, and report whether anything was sent.

    Returns (pushed, sent_marker, sent_at, summary_text).
    """
    current_time = time.monotonic() if now is None else now
    marker = (date.today(), *fetch_change_marker())
    unchanged = all(marker) and marker == sent_marker
    if force or not unchanged or current_time - sent_at >= FULL_READ_EVERY:
        books = read_books()
        push(books)
        return True, marker, current_time, summary(books)
    return False, sent_marker, sent_at, ""


def check(print_output: bool = True) -> str:
    """Read Tally and return (and optionally print) totals to hold against Tally's own reports."""
    fetch_change_marker()
    books = read_books()
    lines = [f"{COMPANY}: {summary(books)}", ""]

    moved: dict = {}
    types: dict = {}
    for v in books["vouchers"]:
        key = (v["type"], v["base_type"])
        types[key] = types.get(key, 0) + 1
        for e in v["entries"]:
            moved[e["ledger"]] = moved.get(e["ledger"], 0.0) + e["amount"]

    lines.append("Voucher types (name, treated as, how many):")
    for (name, base), count in sorted(types.items()):
        lines.append(f"  {name} -> {base}: {count}")

    lines.append("\nClosing balance by group (compare with Group Summary; Dr = they owe you):")
    groups: dict = {}
    for led in books["ledgers"]:
        group = " < ".join(led["groups"][:2]) or led["name"]
        groups[group] = groups.get(group, 0.0) + led["closing_balance"]
    for group, total in sorted(groups.items()):
        if abs(total) > 0.5:
            lines.append(f"  {group}: {abs(total):,.2f} {'Dr' if total < 0 else 'Cr'}")

    for kind in ("receivable", "payable"):
        if books["bills"] is not None:
            rows = [b for b in books["bills"] if b["kind"] == kind]
            lines.append(f"\nBills {kind}: {len(rows)} open, {sum(b['pending'] for b in rows):,.2f} pending")

    off = [
        (led["name"], led["opening_balance"] + moved.get(led["name"], 0.0), led["closing_balance"])
        for led in books["ledgers"]
        if led["groups"]  # Profit & Loss A/c has none: Tally works it out instead of posting to it
        and abs(led["opening_balance"] + moved.get(led["name"], 0.0) - led["closing_balance"]) > 1
    ]
    lines.append(f"\nLedgers where opening + entries does not equal closing: {len(off)}")
    for name, worked_out, closing in off[:20]:
        lines.append(f"  {name}: entries give {worked_out:,.2f}, Tally says {closing:,.2f}")
    lines.append("\nNothing was sent.")

    text = "\n".join(lines)
    if print_output:
        print(text)
    return text


def log_to_file() -> None:
    """Under pythonw (the scheduled task) there is no console, so keep a small log instead."""
    try:
        if os.path.getsize(LOG_FILE) > 1_000_000:
            os.replace(LOG_FILE, LOG_FILE + ".old")
    except FileNotFoundError:
        pass
    sys.stdout = sys.stderr = open(LOG_FILE, "a", encoding="utf-8", buffering=1)
    print(f"--- started {datetime.now():%Y-%m-%d %H:%M}")


def main() -> None:
    if sys.stdout is None:
        log_to_file()
    checking = "--check" in sys.argv
    needed = [("TALLY_COMPANY", COMPANY)]
    if not checking:
        needed += [("SYNC_URL", SYNC_URL), ("SYNC_TOKEN", SYNC_TOKEN)]
    missing = [n for n, v in needed if not v]
    if missing:
        sys.exit(f"Set these in {CONFIG_FILE} first: {', '.join(n.lower() for n in missing)}")
    if checking:
        check()
        return
    if not SYNC_URL.startswith("https://"):
        print("Warning: SYNC_URL is not HTTPS, so data travels unencrypted.", file=sys.stderr)

    once = "--once" in sys.argv
    sent_marker, sent_at = None, 0.0
    while True:
        try:
            pushed, sent_marker, sent_at, info = sync_step(sent_marker, sent_at)
            if pushed:
                print(f"{datetime.now():%Y-%m-%d %H:%M} Pushed {info}")
        except Exception as exc:  # Tally closed, company not loaded, network down...
            print(f"{datetime.now():%Y-%m-%d %H:%M} Sync failed{'' if once else ', will retry'}: {exc}", file=sys.stderr)
            if once:
                sys.exit(1)
        if once:
            break
        time.sleep(SYNC_EVERY)


if __name__ == "__main__":
    main()
