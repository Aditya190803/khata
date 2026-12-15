"""A stand-in for TallyPrime's XML port, for trying the sync without Tally.

Serves data/sample.json in the XML shapes tally_sync.py asks for:
ledger and voucher collections, and the Bills Receivable / Bills Payable reports.

    python agent/mock_tally.py            # listens on http://localhost:9000
    TALLY_COMPANY="Saffron Street Media LLP" SYNC_URL=http://localhost:3000/api/tally/sync \\
      SYNC_TOKEN=dev-token python agent/tally_sync.py --once

It answers like Tally but is not Tally: test against a real copy before relying on it.
"""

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


def ledgers_xml() -> str:
    rows = "".join(
        f'<LEDGER NAME="{escape(l["name"], {chr(34): "&quot;"})}"><PARENT>{escape(l["group"])}</PARENT>'
        f'<CLOSINGBALANCE>{l["closing_balance"]:.2f}</CLOSINGBALANCE></LEDGER>'
        for l in BOOKS["ledgers"]
    )
    return f"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION>{rows}</COLLECTION></DATA></BODY></ENVELOPE>"


def vouchers_xml(start: str, end: str) -> str:
    rows = []
    for v in BOOKS["vouchers"]:
        d = v["date"].replace("-", "")
        if start <= d <= end:
            rows.append(
                f'<VOUCHER><DATE>{d}</DATE><GUID>{v["guid"]}</GUID><ALTERID>{v["alter_id"]}</ALTERID>'
                f'<VOUCHERTYPENAME>{escape(v["type"])}</VOUCHERTYPENAME><VOUCHERNUMBER>{escape(v["number"])}</VOUCHERNUMBER>'
                f'<PARTYLEDGERNAME>{escape(v["party"])}</PARTYLEDGERNAME><AMOUNT>{v["amount"]:.2f}</AMOUNT>'
                f'<NARRATION>{escape(v.get("narration", ""))}</NARRATION></VOUCHER>'
            )
    return f"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION>{''.join(rows)}</COLLECTION></DATA></BODY></ENVELOPE>"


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
            f"<BILLOVERDUE>{b.get('overdue_days', 0)}</BILLOVERDUE>"
        )
    return f"<ENVELOPE>{''.join(parts)}</ENVELOPE>"


def between(text: str, tag: str) -> str:
    start = text.find(f"<{tag}>")
    end = text.find(f"</{tag}>")
    return text[start + len(tag) + 2 : end] if start >= 0 and end > start else ""


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8")
        request_id = between(body, "ID")
        if request_id == "SyncLedgers":
            out = ledgers_xml()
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
