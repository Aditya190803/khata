"""Unit tests for tray app logic and tally_sync runtime helpers (no GUI or pystray needed)."""

import io
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "agent"))
import khata_tray as tray  # noqa: E402
import tally_sync as agent  # noqa: E402


class TrayLogicTests(unittest.TestCase):
    def test_url_completion_and_origin(self):
        self.assertEqual(
            tray.normalize_sync_url("https://khata.example.com"),
            "https://khata.example.com/api/tally/sync",
        )
        self.assertEqual(
            tray.normalize_sync_url("https://khata.example.com/"),
            "https://khata.example.com/api/tally/sync",
        )
        self.assertEqual(
            tray.normalize_sync_url("http://127.0.0.1:3000"),
            "http://127.0.0.1:3000/api/tally/sync",
        )
        self.assertEqual(
            tray.normalize_sync_url("https://khata.example.com/api/tally/sync"),
            "https://khata.example.com/api/tally/sync",
        )
        self.assertEqual(
            tray.normalize_sync_url("https://khata.example.com/custom/hook"),
            "https://khata.example.com/custom/hook",
        )
        self.assertEqual(
            tray.normalize_sync_url("  khata.example.com  "),
            "https://khata.example.com/api/tally/sync",
        )
        self.assertEqual(tray.normalize_sync_url(""), "")
        self.assertEqual(
            tray.dashboard_origin("https://khata.example.com:8443/api/tally/sync"),
            "https://khata.example.com:8443",
        )
        self.assertEqual(tray.dashboard_origin("not-a-url"), "")

    def test_ini_save_preserves_other_keys_and_special_chars(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "khata.ini")
            with open(path, "w", encoding="utf-8-sig") as f:
                f.write(
                    "[khata]\n"
                    "tally_company = Old Co\n"
                    "sync_url = https://old.example.com/api/tally/sync\n"
                    "sync_token = keep%this;tok#1\n"
                    "tally_url = http://127.0.0.1:9001\n"
                    "sync_every = 120\n"
                    "sync_from = 2026-04-01\n"
                    "extra_note = 100%;ok#yes\n"
                    "\n"
                    "[other]\n"
                    "flag = a%b;c#d\n"
                )

            tray.save_settings(
                path,
                company="Rang & Co 100%; #1",
                sync_url="https://dash.example.com",
                sync_token="new%tok;val#9",
            )
            got = agent.read_config(path)
            self.assertEqual(got["tally_company"], "Rang & Co 100%; #1")
            self.assertEqual(got["sync_url"], "https://dash.example.com/api/tally/sync")
            self.assertEqual(got["sync_token"], "new%tok;val#9")
            self.assertEqual(got["tally_url"], "http://127.0.0.1:9001")
            self.assertEqual(got["sync_every"], "120")
            self.assertEqual(got["sync_from"], "2026-04-01")
            self.assertEqual(got["extra_note"], "100%;ok#yes")

            # Blank token preserves the existing token.
            tray.save_settings(
                path,
                company="Rang & Co 100%; #1",
                sync_url="https://dash2.example.com",
                sync_token="",
            )
            got2 = agent.read_config(path)
            self.assertEqual(got2["sync_token"], "new%tok;val#9")
            self.assertEqual(got2["sync_url"], "https://dash2.example.com/api/tally/sync")

            # Other sections survive intact.
            parser = tray._read_parser(path)
            self.assertEqual(parser["other"]["flag"], "a%b;c#d")

    def test_approval_persisted_and_cleared_on_company_change(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "khata.ini")
            tray.save_settings(path, "Alpha LLP", "https://dash.example.com", "secret-1")
            self.assertFalse(tray.is_approved(agent.read_config(path)))

            tray.set_approved(path, True)
            cfg = agent.read_config(path)
            self.assertTrue(tray.is_approved(cfg))
            self.assertEqual(cfg.get("approved"), "yes")

            # Same company (case-insensitive) keeps approval.
            tray.save_settings(path, "alpha llp", "https://dash2.example.com", "")
            self.assertTrue(tray.is_approved(agent.read_config(path)))

            # Different company clears approval.
            tray.save_settings(path, "Beta LLP", "https://dash2.example.com", "")
            cfg_after = agent.read_config(path)
            self.assertFalse(tray.is_approved(cfg_after))
            self.assertNotIn("approved", cfg_after)

    def test_no_push_before_approval_and_notify_once_on_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "khata.ini")
            tray.save_settings(path, "Alpha LLP", "https://dash.example.com", "tok-1")

            calls = []

            def fake_sync(marker, sent_at, force=False):
                calls.append((marker, sent_at, force))
                return True, ("2026-04-01", "1", "1"), 10.0, "1 ledger"

            now = [1000.0]

            runner = tray.SyncRunner(
                path,
                sync_fn=fake_sync,
                load_fn=agent.read_config,
                env={},
                clock=lambda: now[0],
                fail_alert_after=1800.0,
            )

            # Unapproved: must never push or invoke sync_step.
            res = runner.run_once(force=True)
            self.assertEqual(res["action"], "unapproved")
            self.assertEqual(calls, [])

            # Approve: now sync runs.
            tray.set_approved(path, True)
            res = runner.run_once()
            self.assertEqual(res["action"], "pushed")
            self.assertEqual(res["status"], "synced")
            self.assertIsNone(res["notify"])
            self.assertEqual(len(calls), 1)

            # Transient failures before the threshold do not notify.
            def failing_sync(marker, sent_at, force=False):
                raise RuntimeError("Tally is closed")

            runner.sync_fn = failing_sync
            err1 = runner.run_once()
            self.assertEqual(err1["action"], "error")
            self.assertIsNone(err1["notify"])

            now[0] += 600.0
            err2 = runner.run_once()
            self.assertEqual(err2["action"], "error")
            self.assertIsNone(err2["notify"])

            # Once failing past the threshold (30 min), notify once.
            now[0] += 1200.0
            err3 = runner.run_once()
            self.assertEqual(err3["action"], "error")
            self.assertIsNotNone(err3["notify"])
            self.assertIn("30 min", err3["notify"])

            # Further failures during the same outage do not notify again.
            now[0] += 1800.0
            err4 = runner.run_once()
            self.assertEqual(err4["action"], "error")
            self.assertIsNone(err4["notify"])

            # Recovering resets the alert so a later prolonged outage notifies once again.
            runner.sync_fn = fake_sync
            ok_again = runner.run_once()
            self.assertEqual(ok_again["status"], "synced")

            runner.sync_fn = failing_sync
            now[0] += 10.0
            self.assertIsNone(runner.run_once()["notify"])
            now[0] += 1800.0
            self.assertIsNotNone(runner.run_once()["notify"])
            now[0] += 1800.0
            self.assertIsNone(runner.run_once()["notify"])

    def test_failing_from_startup_notifies_once_after_threshold(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "khata.ini")
            tray.save_settings(path, "Alpha LLP", "https://dash.example.com", "tok-1")
            tray.set_approved(path, True)

            now = [100.0]

            def failing_sync(marker, sent_at, force=False):
                raise RuntimeError("Tally not open")

            runner = tray.SyncRunner(
                path,
                sync_fn=failing_sync,
                load_fn=agent.read_config,
                env={},
                clock=lambda: now[0],
                fail_alert_after=1800.0,
            )
            self.assertIsNone(runner.run_once()["notify"])
            now[0] += 1800.0
            self.assertIsNotNone(runner.run_once()["notify"])
            now[0] += 1800.0
            self.assertIsNone(runner.run_once()["notify"])

    def test_sync_step_sends_only_when_changed_or_hourly_or_forced(self):
        marker_box = [("10", "20")]
        pushed_payloads = []
        books = {
            "ledgers": [],
            "vouchers": [],
            "bills": [],
            "period": {"from": "2026-04-01", "to": "2026-05-01"},
        }

        with (
            mock.patch.object(agent, "fetch_change_marker", side_effect=lambda: marker_box[0]),
            mock.patch.object(agent, "read_books", return_value=books) as mock_read,
            mock.patch.object(agent, "push", side_effect=pushed_payloads.append),
        ):
            # Initial sync pushes.
            pushed, m, t, info = agent.sync_step(None, 0.0, now=100.0)
            self.assertTrue(pushed)
            self.assertEqual(m, (date.today(), "10", "20"))
            self.assertEqual(t, 100.0)
            self.assertIn("0 ledgers", info)
            self.assertEqual(len(pushed_payloads), 1)

            # Same marker within an hour: skips full read and push.
            pushed, m, t, info = agent.sync_step(m, t, now=200.0)
            self.assertFalse(pushed)
            self.assertEqual(t, 100.0)
            self.assertEqual(info, "")
            self.assertEqual(mock_read.call_count, 1)
            self.assertEqual(len(pushed_payloads), 1)

            # Marker changed: reads and pushes.
            marker_box[0] = ("10", "21")
            pushed, m, t, _ = agent.sync_step(m, t, now=250.0)
            self.assertTrue(pushed)
            self.assertEqual(t, 250.0)
            self.assertEqual(len(pushed_payloads), 2)

            # Same marker after FULL_READ_EVERY: reads and pushes.
            pushed, m, t, _ = agent.sync_step(m, t, now=250.0 + agent.FULL_READ_EVERY)
            self.assertTrue(pushed)
            self.assertEqual(len(pushed_payloads), 3)

            # Forced sync pushes even when marker unchanged and recent.
            pushed, m, t, _ = agent.sync_step(m, t, force=True, now=t + 5.0)
            self.assertTrue(pushed)
            self.assertEqual(len(pushed_payloads), 4)

    def test_check_returns_text_without_pushing_and_settings_reload(self):
        books = {
            "ledgers": [
                {"name": "Bank", "groups": ["Bank Accounts"], "opening_balance": 0.0, "closing_balance": -500.0}
            ],
            "vouchers": [
                {
                    "type": "Sales",
                    "base_type": "Sales",
                    "entries": [{"ledger": "Bank", "amount": -500.0}],
                }
            ],
            "bills": [{"kind": "receivable", "pending": 500.0}],
            "period": {"from": "2026-04-01", "to": "2026-05-01"},
        }
        buf = io.StringIO()
        with (
            mock.patch.object(agent, "COMPANY", "Demo Co"),
            mock.patch.object(agent, "fetch_change_marker", return_value=("1", "1")),
            mock.patch.object(agent, "read_books", return_value=books),
            mock.patch.object(agent, "push") as mock_push,
            redirect_stdout(buf),
        ):
            out = agent.check(print_output=False)
        self.assertEqual(buf.getvalue(), "")
        self.assertIn("Demo Co:", out)
        self.assertIn("Nothing was sent.", out)
        mock_push.assert_not_called()

        # Reloading settings updates globals while keeping env precedence.
        old_config = agent.CONFIG_FILE
        try:
            with tempfile.TemporaryDirectory() as folder:
                path = os.path.join(folder, "khata.ini")
                tray.save_settings(path, "Reloaded Co", "https://reloaded.example.com", "file-tok")
                with mock.patch.dict(os.environ, {"SYNC_TOKEN": "env-tok"}, clear=False):
                    agent.load_settings(path)
                    self.assertEqual(agent.COMPANY, "Reloaded Co")
                    self.assertEqual(agent.SYNC_URL, "https://reloaded.example.com/api/tally/sync")
                    self.assertEqual(agent.SYNC_TOKEN, "env-tok")
        finally:
            agent.load_settings(old_config)

    def test_data_dir_tooltip_log_rotation_and_autostart_guards(self):
        self.assertEqual(
            tray.data_dir(frozen=True, appdata=r"C:\FakeAppData"),
            os.path.join(r"C:\FakeAppData", "Khata"),
        )
        self.assertEqual(
            tray.data_dir(frozen=False, script_dir=r"C:\FakeScript"),
            r"C:\FakeScript",
        )

        # Tooltip never exceeds 127 characters.
        long_tip = tray.format_tooltip("Error " + "x" * 200, "14:30")
        self.assertLessEqual(len(long_tip), 127)
        self.assertTrue(long_tip.endswith("..."))

        # Autostart is never active when not frozen (and never touches real registry).
        self.assertFalse(tray.is_autostart_enabled(frozen=False))
        self.assertFalse(tray.set_autostart(True, frozen=False))
        self.assertEqual(
            tray.autostart_command(r"C:\Program Files\Khata\KhataSync.exe"),
            '"' + os.path.abspath(r"C:\Program Files\Khata\KhataSync.exe") + '"',
        )

        # RotatingLog rotates at max_bytes and redacts token.
        with tempfile.TemporaryDirectory() as folder:
            log_path = os.path.join(folder, "khata.log")
            log = tray.RotatingLog(log_path, max_bytes=80)
            log.write("first line with secret-tok-123", token="secret-tok-123")
            with open(log_path, encoding="utf-8") as f:
                first = f.read()
            self.assertNotIn("secret-tok-123", first)
            self.assertIn("[redacted]", first)
            log.write("a" * 100)
            log.write("after rotation")
            self.assertTrue(os.path.exists(log_path + ".old"))


class SafetyTests(unittest.TestCase):
    def test_totals_only_count_for_the_company_they_came_from(self):
        cfg = {"tally_company": "New Co"}
        self.assertTrue(tray.check_is_current(cfg, "new co", env={}))
        self.assertFalse(tray.check_is_current(cfg, "Old Co", env={}))
        self.assertFalse(tray.check_is_current(cfg, "", env={}))

    def test_damaged_settings_show_as_an_error(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "khata.ini")
            with open(path, "w", encoding="utf-8") as f:
                f.write("no section header\n")
            self.assertEqual(tray.read_config_safe(path), {})
            self.assertEqual(tray.SyncRunner(path).run_once()["action"], "error")


if __name__ == "__main__":
    unittest.main()
