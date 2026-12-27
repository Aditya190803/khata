"""Tests for packaged tray app self-update logic against a local fake HTTP server."""

import hashlib
import json
import os
import sys
import tempfile
import threading
import unittest
from unittest import mock
from http.server import BaseHTTPRequestHandler, HTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "agent"))
import app_update as upd  # noqa: E402
import khata_tray as tray  # noqa: E402


class _FakeReleaseServer:
    def __init__(self, routes: dict):
        self.routes = routes
        parent = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                spec = parent.routes.get(self.path)
                if spec is None:
                    self.send_response(404)
                    self.end_headers()
                    return
                status, headers, body = spec
                self.send_response(status)
                for k, v in headers.items():
                    self.send_header(k, v)
                if body is not None:
                    self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if body:
                    self.wfile.write(body)

            def log_message(self, fmt, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class AppUpdateTests(unittest.TestCase):
    def test_new_exe_unpacks_itself_instead_of_using_the_old_ones_files(self):
        with mock.patch.object(upd.subprocess, "Popen") as popen:
            upd._start_fresh(["KhataSync.exe"])
        self.assertEqual(popen.call_args.kwargs["env"]["PYINSTALLER_RESET_ENVIRONMENT"], "1")

    def test_repo_constant_and_https_github_host_policy(self):
        self.assertEqual(upd.GITHUB_REPO, "Aditya190803/khata")
        self.assertIn(upd.GITHUB_REPO, upd.releases_api_url())

        # Valid HTTPS GitHub URLs pass.
        for ok in (
            "https://api.github.com/repos/Aditya190803/khata/releases",
            "https://github.com/Aditya190803/khata/releases/download/v0.3.0/KhataSync.exe",
            "https://objects.githubusercontent.com/github-production-release-asset/123",
            "https://release-assets.githubusercontent.com/file.exe",
        ):
            self.assertEqual(upd.validate_url(ok), ok)

        # Plain HTTP or non-GitHub hosts are rejected.
        for bad in (
            "http://api.github.com/repos/Aditya190803/khata/releases",
            "http://github.com/Aditya190803/khata/releases",
            "https://evil.example/KhataSync.exe",
            "https://github.com.evil.example/KhataSync.exe",
            "https://notgithub.com/KhataSync.exe",
            "file:///C:/KhataSync.exe",
        ):
            with self.assertRaises(RuntimeError, msg=bad):
                upd.validate_url(bad)

    def test_version_ordering_including_prereleases(self):
        self.assertTrue(upd.is_newer_version("v0.2.0-beta.3", "v0.2.0-beta.2"))
        self.assertTrue(upd.is_newer_version("v0.2.0-beta.10", "v0.2.0-beta.2"))
        self.assertTrue(upd.is_newer_version("v0.2.0", "v0.2.0-beta.2"))
        self.assertTrue(upd.is_newer_version("v0.3.0-alpha.1", "v0.2.0"))
        self.assertFalse(upd.is_newer_version("v0.2.0-beta.2", "v0.2.0-beta.2"))
        self.assertFalse(upd.is_newer_version("v0.2.0-beta.1", "v0.2.0-beta.2"))
        self.assertFalse(upd.is_newer_version("v0.2.0-beta.2", "v0.2.0"))

    def test_daily_check_throttling_and_opt_out(self):
        self.assertTrue(upd.should_check_now({}, now=100_000.0, env={}))
        self.assertFalse(upd.should_check_now({"last_update_check": "90000"}, now=100_000.0, env={}))
        self.assertTrue(upd.should_check_now({"last_update_check": "10000"}, now=100_000.0, env={}))
        self.assertFalse(upd.should_check_now({"check_updates": "no"}, now=100_000.0, env={}))
        self.assertFalse(upd.should_check_now({}, now=100_000.0, env={"UPDATE_CHECK": "no"}))

        with tempfile.TemporaryDirectory() as folder:
            ini = os.path.join(folder, "khata.ini")
            tray.set_update_check_enabled(ini, False)
            self.assertFalse(upd.is_update_check_enabled(tray.read_config_safe(ini), env={}))
            tray.record_update_check(ini, timestamp=123456)
            self.assertEqual(tray.read_config_safe(ini).get("last_update_check"), "123456")

    def test_check_follows_allowed_redirect_and_rejects_disallowed_redirect(self):
        good_bytes = b"NEW-EXE-CONTENT-v0.2.0-beta.3"
        good_sha = hashlib.sha256(good_bytes).hexdigest()

        # Server first redirects /old-repo/releases -> /new-repo/releases (simulating repo rename).
        server = _FakeReleaseServer({})
        try:
            releases_payload = [
                # Draft should be ignored.
                {
                    "tag_name": "v9.9.9",
                    "draft": True,
                    "prerelease": False,
                    "assets": [
                        {
                            "name": "KhataSync.exe",
                            "browser_download_url": f"{server.base_url}/bin/KhataSync.exe",
                            "digest": f"sha256:{good_sha}",
                        }
                    ],
                },
                # Release without a published SHA-256 digest must be ignored.
                {
                    "tag_name": "v0.9.0",
                    "draft": False,
                    "prerelease": False,
                    "assets": [
                        {
                            "name": "KhataSync.exe",
                            "browser_download_url": f"{server.base_url}/bin/KhataSync.exe",
                        }
                    ],
                },
                # Pre-release with valid SHA-256 digest should be selected.
                {
                    "tag_name": "v0.2.0-beta.3",
                    "draft": False,
                    "prerelease": True,
                    "html_url": f"{server.base_url}/releases/v0.2.0-beta.3",
                    "assets": [
                        {
                            "name": "KhataSync.exe",
                            "browser_download_url": f"{server.base_url}/dl/redirect",
                            "digest": f"sha256:{good_sha}",
                        }
                    ],
                },
            ]
            server.routes.update(
                {
                    "/old-repo/releases": (302, {"Location": f"{server.base_url}/new-repo/releases"}, b""),
                    "/new-repo/releases": (
                        200,
                        {"Content-Type": "application/json"},
                        json.dumps(releases_payload).encode("utf-8"),
                    ),
                    "/dl/redirect": (302, {"Location": f"{server.base_url}/bin/KhataSync.exe"}, b""),
                    "/bin/KhataSync.exe": (200, {"Content-Type": "application/octet-stream"}, good_bytes),
                    "/bad-redirect": (302, {"Location": "https://evil.example/KhataSync.exe"}, b""),
                }
            )

            found = upd.check_for_update(
                current_version="v0.2.0-beta.2",
                api_url=f"{server.base_url}/old-repo/releases",
                allowed_domains=("127.0.0.1",),
                require_https=False,
            )
            self.assertIsNotNone(found)
            self.assertEqual(found.tag, "v0.2.0-beta.3")
            self.assertEqual(found.sha256, good_sha)

            # Redirect to disallowed host must fail.
            with self.assertRaises(RuntimeError):
                upd.check_for_update(
                    current_version="v0.2.0-beta.2",
                    api_url=f"{server.base_url}/bad-redirect",
                    allowed_domains=("127.0.0.1",),
                    require_https=False,
                )

            # End-to-end install: requires frozen=True, verifies SHA-256, replaces exe, calls spawn.
            with tempfile.TemporaryDirectory() as folder:
                exe = os.path.join(folder, "KhataSync.exe")
                with open(exe, "wb") as f:
                    f.write(b"OLD-EXE-v0.2.0-beta.2")

                # Refuses when not frozen.
                with self.assertRaises(RuntimeError):
                    upd.install_update_and_restart(
                        found,
                        exe_path=exe,
                        frozen=False,
                        allowed_domains=("127.0.0.1",),
                        require_https=False,
                    )

                spawned = []
                released = []
                backup = upd.install_update_and_restart(
                    found,
                    exe_path=exe,
                    frozen=True,
                    before_spawn=lambda: released.append(True),
                    spawn_fn=lambda cmd: spawned.append(cmd),
                    allowed_domains=("127.0.0.1",),
                    require_https=False,
                )
                self.assertEqual(released, [True])
                self.assertEqual(spawned, [[os.path.abspath(exe)]])
                with open(exe, "rb") as f:
                    self.assertEqual(f.read(), good_bytes)
                with open(backup, "rb") as f:
                    self.assertEqual(f.read(), b"OLD-EXE-v0.2.0-beta.2")
        finally:
            server.close()

    def test_tampered_download_and_spawn_failure_keep_old_exe(self):
        real_bytes = b"REAL-EXE"
        bad_bytes = b"TAMPERED-EXE"
        expected_sha = hashlib.sha256(real_bytes).hexdigest()

        server = _FakeReleaseServer({
            "/tampered.exe": (200, {"Content-Type": "application/octet-stream"}, bad_bytes),
            "/real.exe": (200, {"Content-Type": "application/octet-stream"}, real_bytes),
        })
        try:
            with tempfile.TemporaryDirectory() as folder:
                exe = os.path.join(folder, "KhataSync.exe")
                with open(exe, "wb") as f:
                    f.write(b"ORIGINAL-EXE")

                tampered_upd = upd.ReleaseUpdate(
                    tag="v0.3.0",
                    asset_name="KhataSync.exe",
                    download_url=f"{server.base_url}/tampered.exe",
                    sha256=expected_sha,
                    html_url="",
                )
                with self.assertRaises(RuntimeError):
                    upd.install_update_and_restart(
                        tampered_upd,
                        exe_path=exe,
                        frozen=True,
                        allowed_domains=("127.0.0.1",),
                        require_https=False,
                    )
                with open(exe, "rb") as f:
                    self.assertEqual(f.read(), b"ORIGINAL-EXE")

                # If spawning the new exe fails, original exe must be rolled back.
                good_upd = upd.ReleaseUpdate(
                    tag="v0.3.0",
                    asset_name="KhataSync.exe",
                    download_url=f"{server.base_url}/real.exe",
                    sha256=expected_sha,
                    html_url="",
                )
                def broken_spawn(cmd):
                    raise OSError("cannot launch")

                with self.assertRaises(OSError):
                    upd.install_update_and_restart(
                        good_upd,
                        exe_path=exe,
                        frozen=True,
                        spawn_fn=broken_spawn,
                        allowed_domains=("127.0.0.1",),
                        require_https=False,
                    )
                with open(exe, "rb") as f:
                    self.assertEqual(f.read(), b"ORIGINAL-EXE")
        finally:
            server.close()


if __name__ == "__main__":
    unittest.main()
