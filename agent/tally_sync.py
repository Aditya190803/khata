"""Tally sync agent for the Khata dashboard.

Runs on the PC (or LAN) where TallyPrime is open, pulls ledgers and vouchers
over Tally's XML port, and pushes them as JSON to your own HTTPS endpoint.
Only outbound calls are made, so nothing on the office network is exposed.

Standard library only (Python 3.9+). Configure with environment variables:

    TALLY_URL       Tally's HTTP port         default http://localhost:9000
    TALLY_COMPANY   company name as in Tally  required
    SYNC_URL        your API endpoint         required, e.g. https://api.example.com/tally/sync
    SYNC_TOKEN      bearer token for your API required
    SYNC_EVERY      seconds between runs      default 300
    SYNC_DAYS_BACK  first run: days to fetch  default: back to 1 April (start of the financial year)
    STATE_FILE      where last sync is kept   default tally_sync_state.json

In TallyPrime, turn the HTTP server on (act as Server or Both, port 9000) and
keep the company loaded. Run:  python tally_sync.py   (or --once for one run)
"""

import json
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from xml.sax.saxutils import escape

TALLY_URL = os.environ.get("TALLY_URL", "http://localhost:9000")
COMPANY = os.environ.get("TALLY_COMPANY", "")
SYNC_URL = os.environ.get("SYNC_URL", "")
SYNC_TOKEN = os.environ.get("SYNC_TOKEN", "")
SYNC_EVERY = int(os.environ.get("SYNC_EVERY", "300"))
DAYS_BACK = os.environ.get("SYNC_DAYS_BACK")  # None = from the start of the financial year
STATE_FILE = os.environ.get("STATE_FILE", "tally_sync_state.json")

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
    return root


def amount(value) -> float:
    """Tally amounts are plain numbers; negative means debit for ledgers."""
    try:
        return float((value or "0").replace(",", "").strip())
    except ValueError:
        return 0.0


def tally_date(d: date) -> str:
    return d.strftime("%Y%m%d")


def fetch_ledgers() -> list:
    root = ask_tally(collection_request("SyncLedgers", "Ledger", "Name, Parent, ClosingBalance"))
    return [
        {
            "name": led.get("NAME") or led.findtext("NAME", ""),
            "group": led.findtext("PARENT", ""),
            "closing_balance": amount(led.findtext("CLOSINGBALANCE")),
        }
        for led in root.iter("LEDGER")
    ]


def fetch_vouchers(start: date, end: date) -> list:
    period = (
        f"\n   <SVFROMDATE>{tally_date(start)}</SVFROMDATE>"
        f"\n   <SVTODATE>{tally_date(end)}</SVTODATE>"
    )
    fields = "Date, VoucherTypeName, VoucherNumber, PartyLedgerName, Amount, Narration, GUID, AlterID"
    root = ask_tally(collection_request("SyncVouchers", "Voucher", fields, period))
    vouchers = []
    for v in root.iter("VOUCHER"):
        raw_date = v.findtext("DATE", "")
        vouchers.append({
            "guid": v.findtext("GUID", ""),
            "alter_id": v.findtext("ALTERID", ""),
            "date": datetime.strptime(raw_date, "%Y%m%d").date().isoformat() if raw_date else None,
            "type": v.findtext("VOUCHERTYPENAME", ""),
            "number": v.findtext("VOUCHERNUMBER", ""),
            "party": v.findtext("PARTYLEDGERNAME", ""),
            "amount": amount(v.findtext("AMOUNT")),
            "narration": v.findtext("NARRATION", ""),
        })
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
   <SVTODATE>{tally_date(as_of)}</SVTODATE>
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
                "pending": 0.0,
                "overdue_days": 0,
            }
            bills.append(current)
        elif current is not None and el.tag == "BILLCL":
            current["pending"] = abs(amount(el.text))
        elif current is not None and el.tag == "BILLDUE":
            current["due_date"] = tally_text_date(el.text)
        elif current is not None and el.tag == "BILLOVERDUE":
            try:
                current["overdue_days"] = max(0, int(float(el.text or 0)))
            except ValueError:
                pass
    return [b for b in bills if b["party"] and b["pending"]]


def push(payload: dict) -> None:
    req = urllib.request.Request(
        SYNC_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {SYNC_TOKEN}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        if resp.status >= 300:
            raise RuntimeError(f"Push failed with HTTP {resp.status}")


def load_state() -> dict:
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_state(state: dict) -> None:
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f)


def run_once() -> None:
    state = load_state()
    today = date.today()
    # Re-read the last few days each run, since entries can be back-dated or edited.
    if state.get("last_synced"):
        start = date.fromisoformat(state["last_synced"]) - timedelta(days=3)
    elif DAYS_BACK:
        start = today - timedelta(days=int(DAYS_BACK))
    else:
        start = date(today.year if today.month >= 4 else today.year - 1, 4, 1)

    payload = {
        "company": COMPANY,
        "synced_at": datetime.now().isoformat(timespec="seconds"),
        "period": {"from": start.isoformat(), "to": today.isoformat()},
        "ledgers": fetch_ledgers(),
        "vouchers": fetch_vouchers(start, today),
    }
    # Bill-wise outstanding gives the dashboard Tally's own due dates and lateness.
    # If the report isn't available, the dashboard works it out from vouchers instead.
    try:
        payload["bills"] = (
            fetch_bills("Bills Receivable", "receivable", today)
            + fetch_bills("Bills Payable", "payable", today)
        )
    except Exception as exc:  # noqa: BLE001
        print(f"Skipping bill-wise outstanding: {exc}", file=sys.stderr)
    push(payload)
    save_state({"last_synced": today.isoformat()})
    print(f"Pushed {len(payload['ledgers'])} ledgers, {len(payload['vouchers'])} vouchers "
          f"and {len(payload.get('bills', []))} open bills ({start} to {today})")


def main() -> None:
    missing = [n for n, v in (("TALLY_COMPANY", COMPANY), ("SYNC_URL", SYNC_URL), ("SYNC_TOKEN", SYNC_TOKEN)) if not v]
    if missing:
        sys.exit(f"Set these environment variables first: {', '.join(missing)}")
    if not SYNC_URL.startswith("https://"):
        print("Warning: SYNC_URL is not HTTPS, so data travels unencrypted.", file=sys.stderr)

    while True:
        try:
            run_once()
        except Exception as exc:  # Tally closed, company not loaded, network down...
            print(f"Sync failed, will retry: {exc}", file=sys.stderr)
        if "--once" in sys.argv:
            break
        time.sleep(SYNC_EVERY)


if __name__ == "__main__":
    main()
