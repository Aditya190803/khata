"""A stand-in for TallyPrime's XML port, for trying the sync without Tally.

Serves data/sample.json in the XML shapes tally_sync.py asks for:
company, group, ledger, voucher type and voucher collections, and the Bills Receivable / Bills Payable reports.

    python agent/mock_tally.py            # listens on http://localhost:9000
    TALLY_COMPANY="Saffron Street Media LLP" SYNC_URL=http://localhost:3000/api/tally/sync \\
      SYNC_TOKEN=dev-token python agent/tally_sync.py --once

It answers like Tally but is not Tally: test against a real copy before relying on it.
"""

import re
import json
import os
import sys
from datetime import date
from http.server import BaseHTTPRequestHandler, HTTPServer
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
SAMPLE = os.path.join(HERE, "..", "data", "sample.json")
PORT = int(os.environ.get("MOCK_TALLY_PORT", "9000"))

with open(SAMPLE, encoding="utf-8") as f:
    BOOKS = json.load(f)


def tally_report_date(iso: str) -> str:
    d = date.fromisoformat(iso)
    return d.strftime("%-d-%b-%Y") if sys.platform != "win32" else d.strftime("%#d-%b-%Y")


def collection(rows) -> str:
    return f"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION>{''.join(rows)}</COLLECTION></DATA></BODY></ENVELOPE>"


def attr(value: str) -> str:
    return escape(value, {'"': "&quot;"})


def company_xml() -> str:
    return collection([f'<COMPANY NAME="{attr(BOOKS["company"])}"><ALTMSTID>1</ALTMSTID><ALTVCHID>1</ALTVCHID></COMPANY>'])


def groups_xml() -> str:
    parents = {}
    for led in BOOKS["ledgers"]:
        for group, parent in zip(led["groups"], led["groups"][1:] + ["Primary"]):
            parents[group] = parent
    return collection(f'<GROUP NAME="{attr(g)}"><PARENT>{escape(p)}</PARENT></GROUP>' for g, p in parents.items())


def voucher_types_xml() -> str:
    types = {v["type"]: v["base_type"] for v in BOOKS["vouchers"]}
    return collection(f'<VOUCHERTYPE NAME="{attr(t)}"><PARENT>{escape(b)}</PARENT></VOUCHERTYPE>' for t, b in types.items())


def ledgers_xml(start: str, end: str) -> str:
    """Balances as at the start and end of the asked-for period, as Tally gives them."""
    before, during = {}, {}
    for v in BOOKS["vouchers"]:
        d = v["date"].replace("-", "")
        for e in v["entries"]:
            if d <= end:
                bucket = before if d < start else during
                bucket[e["ledger"]] = bucket.get(e["ledger"], 0) + e["amount"]
    rows = []
    for led in BOOKS["ledgers"]:
        opening = led["opening_balance"] + before.get(led["name"], 0)
        extra = ""
        if led.get("phone"):
            extra += f"<LEDGERMOBILE>{escape(led['phone'])}</LEDGERMOBILE>"
        if led.get("email"):
            extra += f"<EMAIL>{escape(led['email'])}</EMAIL>"
        rows.append(
            f'<LEDGER NAME="{attr(led["name"])}"><PARENT>{escape(led["groups"][0])}</PARENT>'
            f'<OPENINGBALANCE>{opening:.2f}</OPENINGBALANCE>'
            f'<CLOSINGBALANCE>{opening + during.get(led["name"], 0):.2f}</CLOSINGBALANCE>{extra}</LEDGER>'
        )
    return collection(rows)


def vouchers_xml(start: str, end: str) -> str:
    rows = []
    all_vouchers = list(BOOKS["vouchers"]) + list(BOOKS.get("prior_vouchers", []))
    for v in all_vouchers:
        d = v["date"].replace("-", "")
        if start <= d <= end:
            entry_parts = []
            for e in v["entries"]:
                cc_xml = ""
                if e.get("cost_centres"):
                    cc_items = "".join(
                        f'<COSTCENTREALLOCATIONS.LIST><NAME>{escape(c["name"])}</NAME>'
                        f'<AMOUNT>{c["amount"]:.2f}</AMOUNT></COSTCENTREALLOCATIONS.LIST>'
                        for c in e["cost_centres"]
                    )
                    cc_xml = (
                        "<CATEGORYALLOCATIONS.LIST><CATEGORY>Primary Cost Category</CATEGORY>"
                        f"{cc_items}</CATEGORYALLOCATIONS.LIST>"
                    )
                entry_parts.append(
                    f'<ALLLEDGERENTRIES.LIST><LEDGERNAME>{escape(e["ledger"])}</LEDGERNAME>'
                    f'<AMOUNT>{e["amount"]:.2f}</AMOUNT>{cc_xml}</ALLLEDGERENTRIES.LIST>'
                )
            lines = "".join(entry_parts)
            rows.append(
                f'<VOUCHER><DATE>{d}</DATE><GUID>{v["guid"]}</GUID>'
                f'<VOUCHERTYPENAME>{escape(v["type"])}</VOUCHERTYPENAME><VOUCHERNUMBER>{escape(v["number"])}</VOUCHERNUMBER>'
                f'<ISCANCELLED>No</ISCANCELLED><ISOPTIONAL>No</ISOPTIONAL>'
                f'<NARRATION>{escape(v.get("narration", ""))}</NARRATION>{lines}</VOUCHER>'
            )
    return collection(rows)


def bills_xml(kind: str) -> str:
    parts = []
    for b in BOOKS.get("bills", []):
        if b["kind"] != kind:
            continue
        sign = -1 if kind == "receivable" else 1  # Tally shows receivables as debits
        parts.append(
            f"<BILLFIXED><BILLDATE>{tally_report_date(b['date'])}</BILLDATE><BILLREF>{escape(b['ref'])}</BILLREF>"
            f"<BILLPARTY>{escape(b['party'])}</BILLPARTY></BILLFIXED>"
            f"<BILLCL>{sign * b['pending']:.2f}</BILLCL><BILLDUE>{tally_report_date(b['due_date'])}</BILLDUE>"
        )
    return f"<ENVELOPE>{''.join(parts)}</ENVELOPE>"


def between(text: str, tag: str) -> str:
    found = re.search(rf"<{tag}(?: [^>]*)?>(.*?)</{tag}>", text, re.S)
    return found.group(1) if found else ""


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8")
        request_id = between(body, "ID")
        if re.search(r"<SV(FROM|TO)DATE>", body):
            # The real TallyPrime 7.1 freezes on this.
            out = '<ENVELOPE><LINEERROR>Date without TYPE="Date"</LINEERROR></ENVELOPE>'
        elif request_id == "SyncCompany":
            out = company_xml()
        elif request_id == "SyncGroups":
            out = groups_xml()
        elif request_id == "SyncVoucherTypes":
            out = voucher_types_xml()
        elif request_id == "SyncLedgers":
            out = ledgers_xml(between(body, "SVFROMDATE"), between(body, "SVTODATE"))
        elif request_id == "SyncVouchers":
            out = vouchers_xml(between(body, "SVFROMDATE"), between(body, "SVTODATE"))
        elif request_id == "Bills Receivable":
            out = bills_xml("receivable")
        elif request_id == "Bills Payable":
            out = bills_xml("payable")
        else:
            out = "<ENVELOPE><LINEERROR>Unknown request</LINEERROR></ENVELOPE>"
        data = out.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/xml; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        print("mock tally:", fmt % args)


if __name__ == "__main__":
    print(f"Mock Tally on http://localhost:{PORT} serving {BOOKS['company']}")
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
