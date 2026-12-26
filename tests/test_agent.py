"""Tests for agent/tally_sync.py against hand-written Tally answers. Run: npm test"""
import os
import sys
import tempfile
import unittest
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


if __name__ == "__main__":
    unittest.main()
