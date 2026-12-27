"""Windows system-tray app for the Khata Tally sync agent.

Pure configuration, URL, logging, and sync-state helpers at the top of this
module use only the Python standard library so they can be imported and tested
without pystray, Pillow, or tkinter installed.
"""

from __future__ import annotations

import configparser
import ctypes
import os
import queue
import sys
import tempfile
import threading
import time
import urllib.parse
import webbrowser
from datetime import datetime

if not getattr(sys, "frozen", False):
    _SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
    if _SCRIPT_DIR not in sys.path:
        sys.path.insert(0, _SCRIPT_DIR)

import app_update
import tally_sync

APP_NAME = "Khata Sync"
RUN_VALUE_NAME = "KhataSync"
RUN_REG_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
MUTEX_NAME = r"Local\KhataTallySyncMutex"
DEFAULT_SYNC_PATH = "/api/tally/sync"
LOG_MAX_BYTES = 1_000_000
TOOLTIP_MAX_LEN = 127
DEFAULT_FAIL_ALERT_AFTER = 1800.0  # seconds of continuous failure before notifying once
_ERROR_ALREADY_EXISTS = 183


# ---------------------------------------------------------------------------
# Pure logic (standard library only)
# ---------------------------------------------------------------------------

def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def data_dir(
    frozen: bool | None = None,
    appdata: str | None = None,
    script_dir: str | None = None,
) -> str:
    """Return the folder for khata.ini and khata.log."""
    use_frozen = is_frozen() if frozen is None else frozen
    if use_frozen:
        base = os.environ.get("APPDATA", "") if appdata is None else appdata
        return os.path.join(base, "Khata")
    return script_dir or os.path.dirname(os.path.abspath(__file__))


def normalize_sync_url(raw: str) -> str:
    """Complete a dashboard host URL with /api/tally/sync when no path is given."""
    url = (raw or "").strip()
    if not url:
        return ""
    if "://" not in url:
        url = "https://" + url
    parts = urllib.parse.urlsplit(url)
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        return url
    if parts.path in ("", "/"):
        return urllib.parse.urlunsplit(
            (parts.scheme, parts.netloc, DEFAULT_SYNC_PATH, parts.query, parts.fragment)
        )
    return url


def is_valid_sync_url(url: str) -> bool:
    parts = urllib.parse.urlsplit((url or "").strip())
    return parts.scheme.lower() in ("http", "https") and bool(parts.netloc)


def dashboard_origin(sync_url: str) -> str:
    """Return scheme://host[:port] from sync_url, or empty string if invalid."""
    parts = urllib.parse.urlsplit((sync_url or "").strip())
    if parts.scheme.lower() in ("http", "https") and parts.netloc:
        return f"{parts.scheme}://{parts.netloc}"
    return ""


def _read_parser(path: str) -> configparser.ConfigParser:
    parser = configparser.ConfigParser(interpolation=None)
    parser.read(path, encoding="utf-8-sig")
    return parser


def _write_parser_atomic(path: str, parser: configparser.ConfigParser) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=".khata.", suffix=".tmp", dir=parent or ".")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            parser.write(f)
        os.replace(tmp_path, path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def save_settings(
    path: str,
    company: str,
    sync_url: str,
    sync_token: str = "",
) -> dict:
    """Save core settings in khata.ini, preserving all other keys and sections.

    Clears ``approved`` if the company name changed. Leaves an existing
    ``sync_token`` intact when ``sync_token`` is blank.
    """
    parser = _read_parser(path)
    if not parser.has_section("khata"):
        parser.add_section("khata")
    sec = parser["khata"]

    old_company = sec.get("tally_company", "").strip()
    new_company = company.strip()
    new_url = normalize_sync_url(sync_url)

    sec["tally_company"] = new_company
    sec["sync_url"] = new_url
    if sync_token.strip():
        sec["sync_token"] = sync_token.strip()

    if old_company.casefold() != new_company.casefold():
        sec.pop("approved", None)

    _write_parser_atomic(path, parser)
    return dict(sec)


def set_approved(path: str, approved: bool = True) -> dict:
    """Persist or clear ``approved = yes`` in khata.ini without touching other keys."""
    parser = _read_parser(path)
    if not parser.has_section("khata"):
        parser.add_section("khata")
    if approved:
        parser["khata"]["approved"] = "yes"
    else:
        parser["khata"].pop("approved", None)
    _write_parser_atomic(path, parser)
    return dict(parser["khata"])


def is_approved(cfg: dict) -> bool:
    return (cfg.get("approved") or "").strip().lower() == "yes"


def set_update_check_enabled(path: str, enabled: bool) -> dict:
    """Persist ``check_updates = yes/no`` in khata.ini without touching other keys."""
    parser = _read_parser(path)
    if not parser.has_section("khata"):
        parser.add_section("khata")
    parser["khata"]["check_updates"] = "yes" if enabled else "no"
    _write_parser_atomic(path, parser)
    return dict(parser["khata"])


def record_update_check(path: str, timestamp: float | None = None) -> dict:
    """Persist the last update-check epoch time in khata.ini."""
    parser = _read_parser(path)
    if not parser.has_section("khata"):
        parser.add_section("khata")
    parser["khata"]["last_update_check"] = str(int(time.time() if timestamp is None else timestamp))
    _write_parser_atomic(path, parser)
    return dict(parser["khata"])


def read_config_safe(path: str) -> dict:
    """The settings file, or nothing when it is damaged, so the app opens Settings instead of crashing."""
    try:
        return tally_sync.read_config(path)
    except (OSError, UnicodeDecodeError, configparser.Error):
        return {}


def current_company(cfg: dict, env: dict | None = None) -> str:
    env_map = os.environ if env is None else env
    return (env_map.get("TALLY_COMPANY") or cfg.get("tally_company", "")).strip()


def check_is_current(cfg: dict, checked_company: str, env: dict | None = None) -> bool:
    """Totals may only be approved for the company they were read from."""
    return bool(checked_company) and current_company(cfg, env).casefold() == checked_company.casefold()


def missing_settings(cfg: dict, env: dict | None = None) -> list[str]:
    env_map = os.environ if env is None else env
    needed = ("TALLY_COMPANY", "SYNC_URL", "SYNC_TOKEN")
    return [k for k in needed if not (env_map.get(k) or cfg.get(k.lower(), "")).strip()]


def format_tooltip(status_text: str, last_sync: str | None = None) -> str:
    """Build a tray tooltip within Windows' 127-character limit."""
    text = f"{APP_NAME} - {status_text}"
    if last_sync:
        text = f"{text} (last sync: {last_sync})"
    if len(text) > TOOLTIP_MAX_LEN:
        return text[: TOOLTIP_MAX_LEN - 3] + "..."
    return text


def sanitize_log_text(message: str, token: str = "") -> str:
    if token and token in message:
        return message.replace(token, "[redacted]")
    return message


class RotatingLog:
    """Thread-safe log file that rotates at ~1 MB."""

    def __init__(self, path: str, max_bytes: int = LOG_MAX_BYTES) -> None:
        self.path = path
        self.max_bytes = max_bytes
        self._lock = threading.Lock()

    def ensure_exists(self) -> None:
        with self._lock:
            parent = os.path.dirname(os.path.abspath(self.path))
            if parent:
                os.makedirs(parent, exist_ok=True)
            if not os.path.exists(self.path):
                with open(self.path, "a", encoding="utf-8"):
                    pass

    def write(self, message: str, token: str = "") -> None:
        safe = sanitize_log_text(message, token)
        line = f"{datetime.now():%Y-%m-%d %H:%M:%S} {safe}\n"
        with self._lock:
            parent = os.path.dirname(os.path.abspath(self.path))
            if parent:
                os.makedirs(parent, exist_ok=True)
            try:
                if os.path.getsize(self.path) >= self.max_bytes:
                    os.replace(self.path, self.path + ".old")
            except OSError:
                pass
            with open(self.path, "a", encoding="utf-8") as f:
                f.write(line)


def fail_alert_after_seconds(cfg: dict, env: dict | None = None) -> float:
    env_map = os.environ if env is None else env
    raw = (env_map.get("SYNC_FAIL_ALERT_AFTER") or cfg.get("sync_fail_alert_after", "")).strip()
    if not raw:
        return DEFAULT_FAIL_ALERT_AFTER
    try:
        val = float(raw)
        return val if val >= 0 else DEFAULT_FAIL_ALERT_AFTER
    except ValueError:
        return DEFAULT_FAIL_ALERT_AFTER


class SyncRunner:
    """Stateful sync controller: enforces approval and failure notification rules."""

    def __init__(
        self,
        config_path: str,
        sync_fn=None,
        load_fn=None,
        env: dict | None = None,
        clock=None,
        fail_alert_after: float | None = None,
    ) -> None:
        self.config_path = config_path
        self.sync_fn = tally_sync.sync_step if sync_fn is None else sync_fn
        self.load_fn = tally_sync.load_settings if load_fn is None else load_fn
        self.env = env
        self.clock = time.monotonic if clock is None else clock
        self._fail_alert_override = fail_alert_after
        self.sent_marker = None
        self.sent_at = 0.0
        self.status = "waiting"
        self.last_sync_str: str | None = None
        self.failing_since: float | None = None
        self.failure_notified = False

    def _alert_threshold(self, cfg: dict | None = None) -> float:
        if self._fail_alert_override is not None:
            return self._fail_alert_override
        return fail_alert_after_seconds(cfg or {}, env=self.env)

    def failed(self, exc: Exception, cfg: dict | None = None) -> dict:
        err = sanitize_log_text(str(exc), tally_sync.SYNC_TOKEN)
        now = self.clock()
        if self.failing_since is None:
            self.failing_since = now
        elapsed = now - self.failing_since
        threshold = self._alert_threshold(cfg)
        notify = None
        if not self.failure_notified and elapsed >= threshold:
            self.failure_notified = True
            mins = max(1, round(elapsed / 60))
            notify = (
                f"Sync has been failing for {mins} min: {err}"
                if threshold > 0
                else f"Sync failed: {err}"
            )
        self.status = "error"
        return {
            "action": "error",
            "status": "error",
            "label": "Last sync failed",
            "last_sync": self.last_sync_str,
            "error": err,
            "notify": notify,
        }

    def run_once(self, force: bool = False) -> dict:
        try:
            cfg = self.load_fn(self.config_path)
        except Exception as exc:  # a damaged khata.ini must show as red, not stop the app
            return self.failed(exc)
        missing = missing_settings(cfg, env=self.env)
        if missing:
            self.status = "waiting"
            return {
                "action": "unconfigured",
                "status": "waiting",
                "label": "Setup needed",
                "last_sync": self.last_sync_str,
                "notify": None,
            }
        if not is_approved(cfg):
            self.status = "waiting"
            return {
                "action": "unapproved",
                "status": "waiting",
                "label": "Waiting for totals check",
                "last_sync": self.last_sync_str,
                "notify": None,
            }
        try:
            pushed, self.sent_marker, self.sent_at, info = self.sync_fn(
                self.sent_marker, self.sent_at, force=force
            )
            now_str = datetime.now().strftime("%H:%M")
            if pushed or self.last_sync_str is None:
                self.last_sync_str = now_str
            self.status = "synced"
            self.failing_since = None
            self.failure_notified = False
            return {
                "action": "pushed" if pushed else "unchanged",
                "status": "synced",
                "label": f"Synced at {self.last_sync_str}",
                "last_sync": self.last_sync_str,
                "info": info,
                "notify": None,
            }
        except Exception as exc:  # noqa: BLE001
            return self.failed(exc, cfg=cfg)


def autostart_command(exe_path: str) -> str:
    return f'"{os.path.abspath(exe_path)}"'


def is_autostart_enabled(
    exe_path: str | None = None,
    frozen: bool | None = None,
) -> bool:
    if not (is_frozen() if frozen is None else frozen) or sys.platform != "win32":
        return False
    import winreg

    target = autostart_command(exe_path or sys.executable).casefold()
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_REG_KEY, 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, RUN_VALUE_NAME)
            return str(val).strip().casefold() == target
    except OSError:
        return False


def set_autostart(
    enabled: bool,
    exe_path: str | None = None,
    frozen: bool | None = None,
) -> bool:
    if not (is_frozen() if frozen is None else frozen) or sys.platform != "win32":
        return False
    import winreg

    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_REG_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if enabled:
            winreg.SetValueEx(
                key,
                RUN_VALUE_NAME,
                0,
                winreg.REG_SZ,
                autostart_command(exe_path or sys.executable),
            )
            return True
        try:
            winreg.DeleteValue(key, RUN_VALUE_NAME)
        except FileNotFoundError:
            pass
        return False


class SingleInstanceMutex:
    """Named Windows mutex so only one tray instance runs per user session."""

    def __init__(self, name: str = MUTEX_NAME) -> None:
        self.name = name
        self._handle = None
        self.already_running = False

    def acquire(self) -> bool:
        if sys.platform != "win32":
            return True
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        handle = kernel32.CreateMutexW(None, False, self.name)
        err = ctypes.get_last_error()
        if not handle:
            return True
        if err == _ERROR_ALREADY_EXISTS:
            kernel32.CloseHandle(handle)
            self.already_running = True
            return False
        self._handle = handle
        return True

    def release(self) -> None:
        if self._handle and sys.platform == "win32":
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.CloseHandle(self._handle)
            self._handle = None


# ---------------------------------------------------------------------------
# Tray icon & Tkinter GUI (loaded only when launching the desktop app)
# ---------------------------------------------------------------------------

def _make_tray_icon(state: str):
    from PIL import Image, ImageDraw

    palette = {
        "synced": (22, 163, 74, 255),
        "waiting": (217, 119, 6, 255),
        "syncing": (217, 119, 6, 255),
        "error": (220, 38, 38, 255),
    }
    bg = palette.get(state, palette["waiting"])
    size = 128
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((6, 6, size - 6, size - 6), radius=26, fill=bg)

    # Crisp geometric "K" mark in white.
    white = (255, 255, 255, 255)
    draw.rectangle((34, 28, 50, 100), fill=white)
    draw.polygon([(50, 62), (82, 28), (98, 28), (64, 65)], fill=white)
    draw.polygon([(50, 66), (64, 61), (98, 100), (80, 100)], fill=white)

    return img.resize((64, 64), Image.Resampling.LANCZOS)


class KhataTrayApp:
    def __init__(self, mutex: SingleInstanceMutex | None = None) -> None:
        import pystray
        import tkinter as tk

        self._pystray = pystray
        self._tk = tk
        self._frozen = is_frozen()
        self._mutex = mutex
        if self._frozen:
            app_update.cleanup_old_backup(sys.executable)

        folder = data_dir(frozen=self._frozen)
        os.makedirs(folder, exist_ok=True)
        self.config_path = os.path.join(folder, "khata.ini")
        self.log_path = os.path.join(folder, "khata.log")
        self.log = RotatingLog(self.log_path)
        self.log.write("--- Khata Sync started")

        self.tally_lock = threading.Lock()
        self.runner = SyncRunner(self.config_path)

        self.ui_queue: queue.Queue = queue.Queue()
        self.stop_event = threading.Event()
        self.wake_event = threading.Event()
        self._force_lock = threading.Lock()
        self._force_next = False
        self._quitting = False

        self.status_state = "waiting"
        self.status_menu_text = "Starting..."
        self._last_sync: str | None = None
        self._can_sync = False
        self._dashboard_url = ""
        self._autostart_on = is_autostart_enabled(frozen=self._frozen)
        self._update_check_on = app_update.is_update_check_enabled(read_config_safe(self.config_path))
        self._available_update: app_update.ReleaseUpdate | None = None
        self._update_installing = False
        self._tray_ready = False

        # Tkinter owns the main thread.
        self.root = tk.Tk()
        self.root.withdraw()
        self.root.title(APP_NAME)
        self._settings_win = None
        self._check_win = None
        self._check_running = False
        self._checked_company = ""

        self._icons = {
            state: _make_tray_icon(state)
            for state in ("synced", "waiting", "syncing", "error")
        }
        self._refresh_config_flags()

        menu = pystray.Menu(
            pystray.MenuItem(lambda item: self.status_menu_text, None, enabled=False),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem(
                "Sync now",
                lambda icon, item: self._post("sync_now"),
                enabled=lambda item: self._can_sync,
            ),
            pystray.MenuItem(
                "Check totals...",
                lambda icon, item: self._post("open_check"),
            ),
            pystray.MenuItem(
                "Open dashboard",
                lambda icon, item: self._post("open_dashboard"),
                enabled=lambda item: bool(self._dashboard_url),
            ),
            pystray.MenuItem(
                "Settings...",
                lambda icon, item: self._post("open_settings"),
            ),
            pystray.MenuItem(
                "Open log",
                lambda icon, item: self._post("open_log"),
            ),
            pystray.MenuItem(
                "Start with Windows",
                lambda icon, item: self._post("toggle_autostart"),
                checked=lambda item: self._autostart_on,
                enabled=lambda item: self._frozen,
            ),
            pystray.MenuItem(
                "Check for updates",
                lambda icon, item: self._post("toggle_update_check"),
                checked=lambda item: self._update_check_on,
                enabled=lambda item: self._frozen,
            ),
            pystray.MenuItem(
                lambda item: (
                    f"Install update ({self._available_update.tag})"
                    if self._available_update
                    else "Up to date"
                ),
                lambda icon, item: self._post("install_update"),
                visible=lambda item: bool(self._frozen and self._available_update),
                enabled=lambda item: bool(self._frozen and self._available_update and not self._update_installing),
            ),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Quit", lambda icon, item: self._post("quit")),
        )
        self.icon = pystray.Icon(
            "KhataSync",
            self._icons["waiting"],
            format_tooltip("Starting..."),
            menu,
        )

    def _post(self, event: str, payload=None) -> None:
        self.ui_queue.put((event, payload))

    def _refresh_config_flags(self) -> dict:
        # Runs on the window thread, so it must not wait for tally_lock: a sync can hold it for minutes.
        cfg = read_config_safe(self.config_path)
        sync_url = os.environ.get("SYNC_URL") or cfg.get("sync_url", "")
        missing = missing_settings(cfg)
        approved = is_approved(cfg)
        self._can_sync = (not missing) and approved
        self._dashboard_url = dashboard_origin(sync_url)
        return cfg

    def _update_tray(self, state: str, label: str, last_sync: str | None = None) -> None:
        self.status_state = state
        self.status_menu_text = label
        if last_sync is not None:
            self._last_sync = last_sync
        if not self._tray_ready:
            return
        try:
            self.icon.icon = self._icons.get(state, self._icons["waiting"])
            self.icon.title = format_tooltip(label, self._last_sync)
            self.icon.update_menu()
        except Exception:  # noqa: BLE001
            pass

    def _request_sync(self, force: bool = False) -> None:
        if force:
            with self._force_lock:
                self._force_next = True
        self.wake_event.set()

    def _sync_worker(self) -> None:
        while not self.stop_event.is_set():
            with self._force_lock:
                force = self._force_next
                self._force_next = False

            cfg = read_config_safe(self.config_path)
            if not missing_settings(cfg) and is_approved(cfg):
                self._post("syncing")
            with self.tally_lock:
                result = self.runner.run_once(force=force)
                interval = max(1, tally_sync.SYNC_EVERY)
                token = tally_sync.SYNC_TOKEN
            if result["action"] == "pushed":
                self.log.write(f"Pushed {result['info']}", token=token)
            elif result["action"] == "error":
                self.log.write(f"Sync failed: {result['error']}", token=token)
            self._post("sync_result", result)

            if self.stop_event.is_set():
                break
            self.wake_event.wait(timeout=interval)
            self.wake_event.clear()

    def _poll_queue(self) -> None:
        if self._quitting:
            return
        try:
            while True:
                event, payload = self.ui_queue.get_nowait()
                self._handle_event(event, payload)
                if self._quitting:
                    return
        except queue.Empty:
            pass
        self.root.after(100, self._poll_queue)

    def _handle_event(self, event: str, payload) -> None:
        if event == "tray_ready":
            self._tray_ready = True
            self._update_tray(self.status_state, self.status_menu_text, self._last_sync)
        elif event == "sync_now":
            self._request_sync(force=True)
        elif event == "open_settings":
            self._open_settings()
        elif event == "open_check":
            self._open_check()
        elif event == "open_dashboard":
            if self._dashboard_url:
                webbrowser.open(self._dashboard_url)
        elif event == "open_log":
            self.log.ensure_exists()
            try:
                os.startfile(self.log_path)
            except OSError as exc:
                self.log.write(f"Could not open log: {exc}")
        elif event == "toggle_autostart":
            if self._frozen:
                try:
                    self._autostart_on = set_autostart(not self._autostart_on, frozen=True)
                    self.log.write(
                        f"Start with Windows {'enabled' if self._autostart_on else 'disabled'}."
                    )
                except OSError as exc:
                    self.log.write(f"Could not update Start with Windows: {exc}")
                self._update_tray(self.status_state, self.status_menu_text)
        elif event == "toggle_update_check":
            if self._frozen:
                try:
                    next_on = not self._update_check_on
                    set_update_check_enabled(self.config_path, next_on)
                    self._update_check_on = next_on
                    if not next_on:
                        self._available_update = None
                    self.log.write(
                        f"Daily update check {'enabled' if next_on else 'disabled'}."
                    )
                except (OSError, configparser.Error) as exc:
                    self.log.write(f"Could not update check_updates setting: {exc}")
                self._update_tray(self.status_state, self.status_menu_text)
        elif event == "update_available":
            self._available_update = payload
            self._update_tray(self.status_state, self.status_menu_text)
            if payload and self._tray_ready:
                try:
                    self.icon.notify(
                        f"Khata Sync {payload.tag} is available. Open the tray menu to install it.",
                        APP_NAME,
                    )
                except Exception:  # noqa: BLE001
                    pass
        elif event == "install_update":
            self._start_update_install()
        elif event == "update_failed":
            self._update_installing = False
            self._update_tray(self.status_state, self.status_menu_text)
            if self._tray_ready:
                try:
                    self.icon.notify(f"Update failed (kept current version): {payload}", APP_NAME)
                except Exception:  # noqa: BLE001
                    pass
        elif event == "syncing":
            self._update_tray("syncing", "Syncing...")
        elif event == "sync_result":
            self._refresh_config_flags()
            self._update_tray(
                payload["status"],
                payload["label"],
                payload.get("last_sync"),
            )
            if payload.get("notify") and self._tray_ready:
                try:
                    self.icon.notify(payload["notify"], APP_NAME)
                except Exception:  # noqa: BLE001
                    pass
        elif event == "check_done":
            self._finish_check(*payload)
        elif event == "quit":
            self._quit()

    def _open_settings(self) -> None:
        import tkinter as tk
        from tkinter import ttk

        cfg = read_config_safe(self.config_path)
        has_token = bool(cfg.get("sync_token", "").strip())

        if self._settings_win is None or not self._settings_win.winfo_exists():
            win = tk.Toplevel(self.root)
            win.title(f"{APP_NAME} - Settings")
            win.resizable(False, False)
            win.protocol("WM_DELETE_WINDOW", win.withdraw)

            frame = ttk.Frame(win, padding=16)
            frame.grid(row=0, column=0, sticky="nsew")

            ttk.Label(frame, text="Company name (exact name in Tally):").grid(
                row=0, column=0, sticky="w", pady=(0, 4)
            )
            self._company_var = tk.StringVar()
            company_entry = ttk.Entry(frame, textvariable=self._company_var, width=48)
            company_entry.grid(row=1, column=0, sticky="ew", pady=(0, 10))

            ttk.Label(frame, text="Dashboard address (e.g. https://khata.example.com):").grid(
                row=2, column=0, sticky="w", pady=(0, 4)
            )
            self._url_var = tk.StringVar()
            ttk.Entry(frame, textvariable=self._url_var, width=48).grid(
                row=3, column=0, sticky="ew", pady=(0, 10)
            )

            self._token_label_var = tk.StringVar()
            ttk.Label(frame, textvariable=self._token_label_var).grid(
                row=4, column=0, sticky="w", pady=(0, 4)
            )
            self._token_var = tk.StringVar()
            ttk.Entry(frame, textvariable=self._token_var, width=48, show="*").grid(
                row=5, column=0, sticky="ew", pady=(0, 10)
            )

            self._settings_err_var = tk.StringVar()
            tk.Label(
                frame,
                textvariable=self._settings_err_var,
                fg="#b91c1c",
                wraplength=360,
                justify="left",
            ).grid(row=6, column=0, sticky="w", pady=(0, 8))

            btns = ttk.Frame(frame)
            btns.grid(row=7, column=0, sticky="e")
            ttk.Button(btns, text="Cancel", command=win.withdraw).grid(
                row=0, column=0, padx=(0, 8)
            )
            ttk.Button(btns, text="Save", command=self._save_settings_clicked).grid(
                row=0, column=1
            )

            self._settings_win = win
            self._company_entry = company_entry

        self._company_var.set(cfg.get("tally_company", ""))
        self._url_var.set(cfg.get("sync_url", ""))
        self._token_var.set("")
        self._token_label_var.set(
            "Sync token (leave blank to keep current):" if has_token else "Sync token:"
        )
        self._settings_err_var.set("")

        self._settings_win.deiconify()
        self._settings_win.lift()
        self._settings_win.focus_force()
        self._company_entry.focus_set()

    def _save_settings_clicked(self) -> None:
        company = self._company_var.get().strip()
        raw_url = self._url_var.get().strip()
        token = self._token_var.get().strip()
        existing = read_config_safe(self.config_path)

        if not company:
            self._settings_err_var.set("Enter the company name as shown in Tally.")
            return
        normalized = normalize_sync_url(raw_url)
        if not is_valid_sync_url(normalized):
            self._settings_err_var.set("Enter a valid dashboard address (for example https://your-host).")
            return
        if not token and not existing.get("sync_token", "").strip():
            self._settings_err_var.set("Enter the sync token from the dashboard server.")
            return

        try:
            save_settings(self.config_path, company, normalized, token)
        except (OSError, configparser.Error) as exc:
            self._settings_err_var.set(f"Could not save settings: {exc}")
            return

        self._token_var.set("")
        cfg = self._refresh_config_flags()
        self.log.write("Settings saved.")
        if is_approved(cfg):
            self._request_sync(force=True)  # use the new address or token straight away
        else:
            self._update_tray("waiting", "Waiting for totals check")

        if self._settings_win is not None and self._settings_win.winfo_exists():
            self._settings_win.withdraw()
        self._open_check()

    def _open_check(self) -> None:
        import tkinter as tk
        from tkinter import ttk

        if self._check_win is None or not self._check_win.winfo_exists():
            win = tk.Toplevel(self.root)
            win.title(f"{APP_NAME} - Check totals")
            win.geometry("680x480")
            win.minsize(520, 360)
            win.protocol("WM_DELETE_WINDOW", win.withdraw)

            win.columnconfigure(0, weight=1)
            win.rowconfigure(1, weight=1)

            header = ttk.Label(
                win,
                text=(
                    "Compare these totals with Tally's Group Summary and "
                    "Bills Receivable / Payable before syncing."
                ),
                padding=(14, 12, 14, 6),
                wraplength=640,
            )
            header.grid(row=0, column=0, sticky="ew")

            text_frame = ttk.Frame(win, padding=(14, 0, 14, 10))
            text_frame.grid(row=1, column=0, sticky="nsew")
            text_frame.columnconfigure(0, weight=1)
            text_frame.rowconfigure(0, weight=1)

            text = tk.Text(
                text_frame,
                wrap="none",
                font=("Consolas", 9),
                state="disabled",
            )
            vscroll = ttk.Scrollbar(text_frame, orient="vertical", command=text.yview)
            hscroll = ttk.Scrollbar(text_frame, orient="horizontal", command=text.xview)
            text.configure(yscrollcommand=vscroll.set, xscrollcommand=hscroll.set)
            text.grid(row=0, column=0, sticky="nsew")
            vscroll.grid(row=0, column=1, sticky="ns")
            hscroll.grid(row=1, column=0, sticky="ew")

            btns = ttk.Frame(win, padding=(14, 0, 14, 12))
            btns.grid(row=2, column=0, sticky="ew")

            approve_btn = ttk.Button(
                btns,
                text="Totals match, start syncing",
                command=self._approve_clicked,
            )
            retry_btn = ttk.Button(
                btns,
                text="Try again",
                command=self._start_check_worker,
            )
            close_btn = ttk.Button(btns, text="Close", command=win.withdraw)

            approve_btn.pack(side="left")
            retry_btn.pack(side="left", padx=(8, 0))
            close_btn.pack(side="right")

            self._check_win = win
            self._check_text = text
            self._approve_btn = approve_btn
            self._retry_btn = retry_btn

        self._check_win.deiconify()
        self._check_win.lift()
        self._check_win.focus_force()
        self._start_check_worker()

    def _set_check_text(self, content: str) -> None:
        self._check_text.configure(state="normal")
        self._check_text.delete("1.0", "end")
        self._check_text.insert("1.0", content)
        self._check_text.configure(state="disabled")

    def _start_check_worker(self) -> None:
        if self._check_running:
            return
        self._check_running = True
        self._checked_company = ""
        self._set_check_text("Reading from Tally...\n\nNothing is being sent.")
        self._approve_btn.configure(state="disabled")
        self._retry_btn.configure(state="disabled")

        def worker() -> None:
            company = ""
            try:
                with self.tally_lock:
                    cfg = tally_sync.load_settings(self.config_path)
                    company = tally_sync.COMPANY
                    if not company:
                        raise RuntimeError("Company name is not set. Open Settings first.")
                    report = tally_sync.check(print_output=False)
                self._post("check_done", (True, report, company))
            except Exception as exc:  # noqa: BLE001
                err = sanitize_log_text(str(exc), tally_sync.SYNC_TOKEN)
                self._post("check_done", (False, err, company))

        threading.Thread(target=worker, daemon=True).start()

    def _finish_check(self, ok: bool, text: str, company: str) -> None:
        self._check_running = False
        if self._check_win is None or not self._check_win.winfo_exists():
            return
        cfg = read_config_safe(self.config_path)
        if company and not check_is_current(cfg, company):
            self._start_check_worker()  # the company was changed while this check was running
            return
        self._checked_company = company if ok else ""
        approved = is_approved(cfg)
        self._retry_btn.configure(state="normal")
        if ok:
            self._set_check_text(text)
            self._retry_btn.configure(text="Check again")
            if approved or missing_settings(cfg):
                self._approve_btn.pack_forget()
            else:
                self._approve_btn.configure(state="normal")
                if not self._approve_btn.winfo_ismapped():
                    self._approve_btn.pack(side="left", before=self._retry_btn)
        else:
            self._set_check_text(
                f"Could not read from Tally:\n\n{text}\n\n"
                "Make sure TallyPrime is open, the company is loaded, and "
                "Tally's HTTP port (default 9000) is turned on."
            )
            self._retry_btn.configure(text="Try again")
            self._approve_btn.configure(state="disabled")

    def _approve_clicked(self) -> None:
        if not check_is_current(read_config_safe(self.config_path), self._checked_company):
            self._start_check_worker()
            return
        set_approved(self.config_path, True)
        if self._frozen:
            try:
                self._autostart_on = set_autostart(True, frozen=True)
            except OSError as exc:
                self.log.write(f"Could not enable Start with Windows: {exc}")
        self._refresh_config_flags()
        self.log.write("Totals approved; starting sync.")
        if self._check_win is not None and self._check_win.winfo_exists():
            self._check_win.withdraw()
        self._request_sync(force=True)

    def _quit(self) -> None:
        if self._quitting:
            return
        self._quitting = True
        self.log.write("--- Khata Sync stopped")
        self.stop_event.set()
        self.wake_event.set()
        try:
            self.icon.stop()
        except Exception:  # noqa: BLE001
            pass
        try:
            self.root.quit()
            self.root.destroy()
        except Exception:  # noqa: BLE001
            pass

    def _update_check_worker(self) -> None:
        """Look once a day. The app stays open for weeks, so looking only at the start isn't enough."""
        while self._frozen and not self.stop_event.is_set():
            self._check_for_update_if_due()
            self.stop_event.wait(timeout=3600)

    def _check_for_update_if_due(self) -> None:
        if not app_update.should_check_now(read_config_safe(self.config_path)):
            return
        try:
            record_update_check(self.config_path)
            found = app_update.check_for_update()
            if found:
                self.log.write(f"Update available: {found.tag} ({found.html_url})")
                self._post("update_available", found)
        except Exception as exc:  # noqa: BLE001
            self.log.write(f"Update check failed: {exc}")

    def _start_update_install(self) -> None:
        if not self._frozen or not self._available_update or self._update_installing:
            return
        update = self._available_update
        self._update_installing = True
        self._update_tray("waiting", f"Installing {update.tag}...")

        def worker() -> None:
            try:
                self.log.write(f"Downloading update {update.tag}...")
                app_update.install_update_and_restart(
                    update,
                    frozen=self._frozen,
                    before_spawn=lambda: self._mutex.release() if self._mutex else None,
                )
                self.log.write(f"Installed {update.tag}; restarting.")
                self._post("quit")
            except Exception as exc:  # noqa: BLE001
                self.log.write(f"Update install failed: {exc}")
                self._post("update_failed", str(exc))

        threading.Thread(target=worker, daemon=True).start()

    def run(self) -> None:
        def setup_tray(icon) -> None:
            icon.visible = True
            self._post("tray_ready")

        self.icon.run_detached(setup=setup_tray)
        threading.Thread(target=self._sync_worker, daemon=True).start()
        if self._frozen:
            threading.Thread(target=self._update_check_worker, daemon=True).start()

        cfg = read_config_safe(self.config_path)
        if missing_settings(cfg):
            self._update_tray("waiting", "Setup needed")
            self.root.after(200, self._open_settings)
        elif not is_approved(cfg):
            self._update_tray("waiting", "Waiting for totals check")
            self.root.after(200, self._open_check)

        self.root.after(100, self._poll_queue)
        self.root.mainloop()


def _show_already_running() -> None:
    msg = f"{APP_NAME} is already running in the system tray."
    if sys.platform == "win32":
        ctypes.windll.user32.MessageBoxW(0, msg, APP_NAME, 0x40)
    else:
        print(msg, file=sys.stderr)


def main() -> None:
    mutex = SingleInstanceMutex()
    if not mutex.acquire():
        _show_already_running()
        return
    try:
        app = KhataTrayApp(mutex=mutex)
        app.run()
    finally:
        mutex.release()


if __name__ == "__main__":
    main()
