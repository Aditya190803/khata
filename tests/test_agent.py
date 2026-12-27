"""Tests for agent/tally_sync.py against hand-written Tally answers. Run: npm test"""
import gzip
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
import xml.etree.ElementTree as ET
from datetime import date
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "agent"))
import tally_sync as agent  # noqa: E402

START, END = date(2026, 4, 1), date(2026, 12, 15)


def answers(**by_id):
    def reply(request):
        body = by_id[ET.fromstring(request).findtext("./HEADER/ID").replace(" ", "")]
        return ET.fromstring(body)
    return mock.patch.object(agent, "ask_tally", reply)


def collection(rows):
    return f"<ENVELOPE><BODY><DATA><COLLECTION>{rows}</COLLECTION></DATA></BODY></ENVELOPE>"


def voucher(guid, day, kind, lines, extra=""):
    entries = "".join(
        f"<ALLLEDGERENTRIES.LIST><LEDGERNAME>{n}</LEDGERNAME><AMOUNT>{a}</AMOUNT></ALLLEDGERENTRIES.LIST>" for n, a in lines)
    return f"<VOUCHER><GUID>{guid}</GUID><DATE>{day}</DATE><VOUCHERTYPENAME>{kind}</VOUCHERTYPENAME>{extra}{entries}</VOUCHER>"


TYPES = collection("".join(
    f'<VOUCHERTYPE NAME="{n}"><PARENT>{p}</PARENT></VOUCHERTYPE>'
    for n, p in [("Sales", "Sales"), ("Tax Invoice", "Sales"), ("Sales Order", "Sales Order"), ("Payment", "Payment")]))


def bills(rows):
    return "<ENVELOPE>" + "".join(
        f"<BILLFIXED><BILLDATE>1-Sep-2026</BILLDATE><BILLREF>R</BILLREF><BILLPARTY>{p}</BILLPARTY></BILLFIXED>"
        f"<BILLCL>{a}</BILLCL><BILLDUE>1-Oct-2026</BILLDUE>" for p, a in rows) + "</ENVELOPE>"


class Agent(unittest.TestCase):
    def test_dates_are_always_typed(self):
        """TallyPrime 7.1 freezes on ledger balances when these dates have no type."""
        sent = []

        def reply(request):
            sent.append(request)
            raise RuntimeError("stop")

        with mock.patch.object(agent, "ask_tally", reply):
            for read in (lambda: agent.fetch_bills("Bills Receivable", "receivable", END),
                         lambda: agent.fetch_collection("L", "Ledger", "Name", agent.period_vars(START, END))):
                with self.assertRaises(RuntimeError):
                    read()
        for request in sent:
            dates = [el for el in ET.fromstring(request).iter() if el.tag in ("SVFROMDATE", "SVTODATE")]
            self.assertTrue(dates)
            self.assertTrue(all(el.get("TYPE") == "Date" for el in dates))

    def test_profit_and_loss_is_not_reported_as_missing_entries(self):
        books = {"ledgers": [
            {"name": "Profit & Loss A/c", "groups": [], "opening_balance": 0.0, "closing_balance": 500.0},
            {"name": "Bank", "groups": ["Bank Accounts"], "opening_balance": 0.0, "closing_balance": 70.0},
        ], "vouchers": [], "bills": None, "period": {"from": "2026-04-01", "to": "2026-12-15"}}
        with mock.patch.object(agent, "fetch_change_marker", lambda: ("1", "1")), \
                mock.patch.object(agent, "read_books", lambda: books):
            report = agent.check(print_output=False)
        self.assertIn("does not equal closing: 1", report)
        self.assertIn("Bank: entries give", report)

    def test_settings_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "khata.ini")
            self.assertEqual(agent.read_config(path), {})
            with open(path, "w", encoding="utf-8-sig") as f:
                f.write("[khata]\ntally_company = Rang & Co 100%\nsync_token = a%b=c;d#e\n")
            got = agent.read_config(path)
        self.assertEqual(got, {"tally_company": "Rang & Co 100%", "sync_token": "a%b=c;d#e"})
        with mock.patch.object(agent, "_file", got), mock.patch.dict(os.environ, {"SYNC_TOKEN": "env"}):
            self.assertEqual(agent.setting("SYNC_TOKEN"), "env")

    def test_empty_answers_are_errors(self):
        for body in ("<ENVELOPE/>", collection("")):
            with answers(SyncGroups=body), self.assertRaises(RuntimeError):
                agent.fetch_ledgers(START, END)

    def test_company_must_be_open(self):
        body = collection('<COMPANY NAME="Other"/>')
        with answers(SyncCompany=body), mock.patch.object(agent, "COMPANY", "Mine"), self.assertRaises(RuntimeError):
            agent.fetch_change_marker()

    def test_vouchers(self):
        rows = (
            voucher("split", "20261010", "Payment", [("Riya", "-60000"), ("Kabir", "-40000"), ("Bank", "1,00,000.00")])
            + voucher("renamed", "20261010", "Tax Invoice", [("A", "-5")])
            + voucher("order", "20261010", "Sales Order", [("A", "-400000")])
            + voucher("cancelled", "20261010", "Sales", [("A", "-9")], "<ISCANCELLED>Yes</ISCANCELLED>")
            + voucher("optional", "20261010", "Sales", [("A", "-9")], "<ISOPTIONAL>Yes</ISOPTIONAL>")
            + voucher("last year", "20260310", "Sales", [("A", "-9")])
        )
        with answers(SyncVoucherTypes=TYPES, SyncVouchers=collection(rows)):
            got = {v["guid"]: v for v in agent.fetch_vouchers(START, END)}
        self.assertEqual(set(got), {"split", "renamed"})
        self.assertEqual(got["split"]["entries"][2], {"ledger": "Bank", "amount": 100000.0})
        self.assertEqual(got["renamed"]["base_type"], "Sales")

    def test_vouchers_without_lines_are_an_error(self):
        rows = collection(voucher("v", "20261010", "Sales", []))
        with answers(SyncVoucherTypes=TYPES, SyncVouchers=rows), self.assertRaises(RuntimeError):
            agent.fetch_vouchers(START, END)

    def test_advances_keep_the_opposite_sign(self):
        for flip in (1, -1):
            with answers(BillsReceivable=bills([("A", -100 * flip), ("B", 40 * flip)])):
                got = agent.fetch_bills("Bills Receivable", "receivable", END)
            self.assertEqual([b["pending"] for b in got], [100, -40])

    def test_unreadable_bills_are_an_error(self):
        body = bills([("A", -100)]).replace("BILLCL", "BILLCLOSING")
        with answers(BillsReceivable=body), self.assertRaises(RuntimeError):
            agent.fetch_bills("Bills Receivable", "receivable", END)

    def test_push_sends_gzip_and_falls_back_to_plain_on_old_server(self):
        payload = {"format": 2, "company": "Demo", "ledgers": [], "vouchers": [], "bills": None}
        seen = []

        class _OkResp:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): return False

        def fake_urlopen(req, timeout=60):
            seen.append((dict(req.header_items()), req.data))
            return _OkResp()

        with (
            mock.patch.object(agent, "SYNC_URL", "https://dash.example.com/api/tally/sync"),
            mock.patch.object(agent, "SYNC_TOKEN", "tok-123"),
            mock.patch("urllib.request.urlopen", side_effect=fake_urlopen),
        ):
            agent.push(payload)

        self.assertEqual(len(seen), 1)
        headers, body = seen[0]
        self.assertEqual(headers.get("Content-encoding"), "gzip")
        self.assertEqual(headers.get("Authorization"), "Bearer tok-123")
        self.assertEqual(json.loads(gzip.decompress(body).decode("utf-8")), payload)

        # When an older server rejects gzip with 400 or 415, push retries once with plain JSON.
        for reject_code in (400, 415):
            attempts = []

            def reject_gzip_then_ok(req, timeout=60):
                hdrs = dict(req.header_items())
                attempts.append((hdrs, req.data))
                if hdrs.get("Content-encoding") == "gzip":
                    raise urllib.error.HTTPError(req.full_url, reject_code, "Bad", {}, io.BytesIO(b""))
                return _OkResp()

            with (
                mock.patch.object(agent, "SYNC_URL", "https://dash.example.com/api/tally/sync"),
                mock.patch.object(agent, "SYNC_TOKEN", "tok-123"),
                mock.patch("urllib.request.urlopen", side_effect=reject_gzip_then_ok),
            ):
                agent.push(payload)

            self.assertEqual(len(attempts), 2)
            self.assertEqual(attempts[0][0].get("Content-encoding"), "gzip")
            self.assertNotIn("Content-encoding", attempts[1][0])
            self.assertEqual(json.loads(attempts[1][1].decode("utf-8")), payload)

        # On 401, push must NOT retry plain.
        auth_attempts = []

        def reject_401(req, timeout=60):
            auth_attempts.append(req)
            raise urllib.error.HTTPError(req.full_url, 401, "Unauthorised", {}, io.BytesIO(b""))

        with (
            mock.patch.object(agent, "SYNC_URL", "https://dash.example.com/api/tally/sync"),
            mock.patch.object(agent, "SYNC_TOKEN", "bad"),
            mock.patch("urllib.request.urlopen", side_effect=reject_401),
            self.assertRaises(urllib.error.HTTPError),
        ):
            agent.push(payload)
        self.assertEqual(len(auth_attempts), 1)

    def test_prior_year_vouchers_are_optional_and_never_break_sync(self):
        self.assertEqual(agent.prior_year_range(date(2026, 4, 1)), (date(2025, 4, 1), date(2026, 3, 31)))
        self.assertEqual(agent.prior_year_range(date(2024, 2, 29)), (date(2023, 2, 28), date(2024, 2, 28)))

        current_v = [{"guid": "c1", "date": "2026-05-01", "entries": [{"ledger": "A", "amount": -100}]}]
        prior_v = [{"guid": "p1", "date": "2025-05-01", "entries": [{"ledger": "A", "amount": -80}]}]

        def fake_fetch_vouchers(s, e):
            return prior_v if s.year < 2026 else current_v

        with (
            mock.patch.object(agent, "COMPANY", "Demo"),
            mock.patch.object(agent, "SYNC_FROM", "2026-04-01"),
            mock.patch.object(agent, "SYNC_PRIOR_YEAR", True),
            mock.patch.object(agent, "fetch_ledgers", return_value=[{"name": "A", "groups": ["Sundry Debtors"], "opening_balance": 0, "closing_balance": -100}]),
            mock.patch.object(agent, "fetch_vouchers", side_effect=fake_fetch_vouchers),
            mock.patch.object(agent, "fetch_bills", return_value=[]),
        ):
            books = agent.read_books()
        self.assertEqual(books["vouchers"], current_v)
        self.assertEqual(books["prior_vouchers"], prior_v)

        agent._prior_year.clear()
        # If reading prior-year vouchers fails, read_books still succeeds without prior_vouchers.
        def failing_prior(s, e):
            if s.year < 2026:
                raise RuntimeError("No prior year in Tally")
            return current_v

        with (
            mock.patch.object(agent, "COMPANY", "Demo"),
            mock.patch.object(agent, "SYNC_FROM", "2026-04-01"),
            mock.patch.object(agent, "SYNC_PRIOR_YEAR", True),
            mock.patch.object(agent, "fetch_ledgers", return_value=[{"name": "A", "groups": ["Sundry Debtors"], "opening_balance": 0, "closing_balance": -100}]),
            mock.patch.object(agent, "fetch_vouchers", side_effect=failing_prior),
            mock.patch.object(agent, "fetch_bills", return_value=[]),
        ):
            books_fallback = agent.read_books()
        self.assertEqual(books_fallback["vouchers"], current_v)
        self.assertNotIn("prior_vouchers", books_fallback)

    def test_prior_year_is_read_once_a_day_and_dropped_when_too_large(self):
        agent._prior_year.clear()
        with mock.patch.object(agent, "fetch_vouchers", return_value=[{"guid": "p"}]) as fetch:
            start = agent.date(2026, 4, 1)
            for today in (agent.date(2026, 12, 1), agent.date(2026, 12, 1), agent.date(2026, 12, 2)):
                agent.fetch_prior_year(start, today)
        self.assertEqual(fetch.call_count, 2)
        agent._prior_year.clear()

        sent = []

        def too_large(req, timeout=0):
            books = json.loads(gzip.decompress(req.data))
            sent.append(books)
            if "prior_vouchers" in books:
                raise urllib.error.HTTPError(req.full_url, 413, "too large", {}, None)
            return mock.MagicMock(__enter__=lambda s: mock.MagicMock(status=200))

        with mock.patch.object(agent, "SYNC_URL", "https://x.example/api"), \
                mock.patch("urllib.request.urlopen", side_effect=too_large):
            agent.push({"vouchers": [1], "prior_vouchers": [2]})
        self.assertEqual(sent[-1], {"vouchers": [1]})

    def test_fetch_ledgers_reads_optional_contact_fields(self):
        groups = collection('<GROUP NAME="Sundry Debtors"><PARENT>Primary</PARENT></GROUP>')
        ledgers = collection(
            '<LEDGER NAME="With Contact"><PARENT>Sundry Debtors</PARENT>'
            '<OPENINGBALANCE>0</OPENINGBALANCE><CLOSINGBALANCE>-100</CLOSINGBALANCE>'
            '<LEDGERPHONE>022-123456</LEDGERPHONE><LEDGERMOBILE>+91 98765 43210</LEDGERMOBILE>'
            '<EMAIL>ap@example.com</EMAIL></LEDGER>'
            '<LEDGER NAME="Plain"><PARENT>Sundry Debtors</PARENT>'
            '<OPENINGBALANCE>0</OPENINGBALANCE><CLOSINGBALANCE>0</CLOSINGBALANCE></LEDGER>'
        )
        with answers(SyncGroups=groups, SyncLedgers=ledgers):
            got = {l["name"]: l for l in agent.fetch_ledgers(START, END)}
        self.assertEqual(got["With Contact"]["phone"], "+91 98765 43210")
        self.assertEqual(got["With Contact"]["email"], "ap@example.com")
        self.assertNotIn("phone", got["Plain"])
        self.assertNotIn("email", got["Plain"])

    def test_fetch_vouchers_extracts_optional_cost_centres(self):
        xml_row = (
            "<VOUCHER><GUID>cc-1</GUID><DATE>20261015</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>"
            "<ALLLEDGERENTRIES.LIST><LEDGERNAME>Client A</LEDGERNAME><AMOUNT>-100000</AMOUNT></ALLLEDGERENTRIES.LIST>"
            "<ALLLEDGERENTRIES.LIST><LEDGERNAME>Advertising Services</LEDGERNAME><AMOUNT>100000</AMOUNT>"
            "<CATEGORYALLOCATIONS.LIST><CATEGORY>Primary Cost Category</CATEGORY>"
            "<COSTCENTREALLOCATIONS.LIST><NAME>Diwali Launch</NAME><AMOUNT>60000</AMOUNT></COSTCENTREALLOCATIONS.LIST>"
            "<COSTCENTREALLOCATIONS.LIST><NAME>Monsoon Drop</NAME><AMOUNT>40000</AMOUNT></COSTCENTREALLOCATIONS.LIST>"
            "</CATEGORYALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST></VOUCHER>"
        )
        with answers(SyncVoucherTypes=TYPES, SyncVouchers=collection(xml_row)):
            got = agent.fetch_vouchers(START, END)
        self.assertEqual(len(got), 1)
        by_ledger = {e["ledger"]: e for e in got[0]["entries"]}
        self.assertNotIn("cost_centres", by_ledger["Client A"])
        self.assertEqual(
            by_ledger["Advertising Services"]["cost_centres"],
            [{"name": "Diwali Launch", "amount": 60000.0}, {"name": "Monsoon Drop", "amount": 40000.0}],
        )


if __name__ == "__main__":
    unittest.main()
