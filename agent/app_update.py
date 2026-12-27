"""Self-update helper for the packaged Khata Sync Windows executable.

Checks GitHub releases (including pre-releases) at most once a day over HTTPS,
follows redirects only over HTTPS to GitHub's own hosts, verifies the SHA-256
digest GitHub publishes for KhataSync.exe, and replaces the running executable
safely on user click (rolling back if anything fails).

Standard library only so it can be tested without GUI dependencies.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass

# Single source of truth for the GitHub repository hosting releases.
GITHUB_REPO = "Aditya190803/khata"
APP_VERSION = "v0.2.0-beta.3"
ASSET_NAME = "KhataSync.exe"
CHECK_INTERVAL_SECONDS = 86400
MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
MAX_REDIRECTS = 5

GITHUB_ALLOWED_DOMAINS = ("github.com", "githubusercontent.com")

_SHA256_RE = re.compile(r"^sha256:([0-9a-fA-F]{64})$")
_SEMVER_RE = re.compile(r"^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$")


@dataclass(frozen=True)
class ReleaseUpdate:
    tag: str
    asset_name: str
    download_url: str
    sha256: str
    html_url: str


def releases_api_url(repo: str = GITHUB_REPO) -> str:
    return f"https://api.github.com/repos/{repo}/releases?per_page=10"


def is_allowed_host(hostname: str, allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS) -> bool:
    host = (hostname or "").strip().lower().rstrip(".")
    if not host:
        return False
    for domain in allowed_domains:
        d = domain.lower().lstrip(".")
        if host == d or host.endswith("." + d):
            return True
    return False


def validate_url(
    url: str,
    *,
    allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS,
    require_https: bool = True,
) -> str:
    parts = urllib.parse.urlsplit((url or "").strip())
    scheme = parts.scheme.lower()
    if require_https:
        if scheme != "https":
            raise RuntimeError(f"Refusing non-HTTPS URL: {url}")
    elif scheme not in ("http", "https"):
        raise RuntimeError(f"Refusing unsupported URL scheme: {url}")
    if not parts.hostname or not is_allowed_host(parts.hostname, allowed_domains):
        raise RuntimeError(f"Refusing host outside GitHub: {parts.hostname or url}")
    return url


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, allowed_domains: tuple[str, ...], require_https: bool) -> None:
        self.allowed_domains = allowed_domains
        self.require_https = require_https
        self.redirects = 0

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self.redirects += 1
        if self.redirects > MAX_REDIRECTS:
            raise RuntimeError("Too many redirects while checking for updates")
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        validate_url(resolved, allowed_domains=self.allowed_domains, require_https=self.require_https)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _open_safe(
    url: str,
    headers: dict[str, str] | None = None,
    *,
    timeout: int = 30,
    allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS,
    require_https: bool = True,
):
    validate_url(url, allowed_domains=allowed_domains, require_https=require_https)
    handler = _SafeRedirectHandler(allowed_domains=allowed_domains, require_https=require_https)
    opener = urllib.request.build_opener(handler)
    req = urllib.request.Request(url, headers=headers or {}, method="GET")
    return opener.open(req, timeout=timeout)


def _prerelease_key(pre: str) -> tuple:
    parts = []
    for token in pre.split("."):
        if token.isdigit():
            parts.append((0, int(token), ""))
        else:
            parts.append((1, 0, token.lower()))
    return tuple(parts)


def parse_version(tag: str) -> tuple[int, int, int, int, tuple] | None:
    m = _SEMVER_RE.match((tag or "").strip())
    if not m:
        return None
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
    pre = m.group(4)
    # Final release (1) sorts higher than pre-release (0) of the same major.minor.patch.
    if pre is None:
        return (major, minor, patch, 1, ())
    return (major, minor, patch, 0, _prerelease_key(pre))


def is_newer_version(candidate_tag: str, current_tag: str = APP_VERSION) -> bool:
    cand = parse_version(candidate_tag)
    curr = parse_version(current_tag)
    if cand is None or curr is None:
        return False
    return cand > curr


def extract_sha256(asset: dict) -> str | None:
    digest = asset.get("digest")
    if not isinstance(digest, str):
        return None
    m = _SHA256_RE.match(digest.strip())
    return m.group(1).lower() if m else None


def is_update_check_enabled(cfg: dict, env: dict | None = None) -> bool:
    env_map = os.environ if env is None else env
    raw = (env_map.get("UPDATE_CHECK") or cfg.get("check_updates", "")).strip().lower()
    if not raw:
        return True
    return raw not in ("0", "no", "false", "off")


def should_check_now(
    cfg: dict,
    *,
    now: float | None = None,
    interval: float = CHECK_INTERVAL_SECONDS,
    env: dict | None = None,
) -> bool:
    if not is_update_check_enabled(cfg, env=env):
        return False
    current = time.time() if now is None else now
    raw = (cfg.get("last_update_check") or "").strip()
    if not raw:
        return True
    try:
        last = float(raw)
    except ValueError:
        return True
    return current - last >= interval


def select_update(
    releases: list[dict],
    current_version: str = APP_VERSION,
    asset_name: str = ASSET_NAME,
    *,
    allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS,
    require_https: bool = True,
) -> ReleaseUpdate | None:
    """Pick the newest non-draft release (including pre-releases) with a verified digest."""
    best: tuple[tuple, ReleaseUpdate] | None = None
    for rel in releases:
        if not isinstance(rel, dict) or rel.get("draft"):
            continue
        tag = str(rel.get("tag_name") or "").strip()
        if not is_newer_version(tag, current_version):
            continue
        parsed = parse_version(tag)
        if parsed is None:
            continue
        assets = rel.get("assets") or []
        chosen = None
        for asset in assets:
            if not isinstance(asset, dict):
                continue
            if str(asset.get("name") or "") != asset_name:
                continue
            sha = extract_sha256(asset)
            dl_url = str(asset.get("browser_download_url") or "").strip()
            if not sha or not dl_url:
                continue
            try:
                validate_url(dl_url, allowed_domains=allowed_domains, require_https=require_https)
            except RuntimeError:
                continue
            chosen = ReleaseUpdate(
                tag=tag,
                asset_name=asset_name,
                download_url=dl_url,
                sha256=sha,
                html_url=str(rel.get("html_url") or "").strip(),
            )
            break
        if chosen and (best is None or parsed > best[0]):
            best = (parsed, chosen)
    return best[1] if best else None


def check_for_update(
    *,
    current_version: str = APP_VERSION,
    api_url: str | None = None,
    allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS,
    require_https: bool = True,
    timeout: int = 20,
) -> ReleaseUpdate | None:
    """Fetch GitHub releases (including pre-releases) and return a newer verified update, if any."""
    url = api_url or releases_api_url()
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": f"KhataSync/{current_version}",
    }
    with _open_safe(
        url,
        headers=headers,
        timeout=timeout,
        allowed_domains=allowed_domains,
        require_https=require_https,
    ) as resp:
        data = resp.read(2 * 1024 * 1024)
    releases = json.loads(data.decode("utf-8"))
    if not isinstance(releases, list):
        raise RuntimeError("Unexpected response from GitHub releases API")
    return select_update(
        releases,
        current_version=current_version,
        allowed_domains=allowed_domains,
        require_https=require_https,
    )


def download_and_verify(
    update: ReleaseUpdate,
    dest_dir: str,
    *,
    allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS,
    require_https: bool = True,
    timeout: int = 120,
) -> str:
    """Download the release asset over HTTPS into dest_dir and verify its SHA-256 digest."""
    os.makedirs(dest_dir, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=".KhataSync-update-", suffix=".tmp", dir=dest_dir)
    hasher = hashlib.sha256()
    total = 0
    try:
        with os.fdopen(fd, "wb") as out:
            with _open_safe(
                update.download_url,
                headers={"User-Agent": f"KhataSync/{APP_VERSION}"},
                timeout=timeout,
                allowed_domains=allowed_domains,
                require_https=require_https,
            ) as resp:
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > MAX_DOWNLOAD_BYTES:
                        raise RuntimeError("Update download exceeded maximum size")
                    hasher.update(chunk)
                    out.write(chunk)
        actual = hasher.hexdigest().lower()
        if not hmac.compare_digest(actual, update.sha256.lower()):
            raise RuntimeError("Downloaded update failed SHA-256 verification")
        return tmp_path
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def replace_executable(current_exe: str, downloaded_path: str) -> str:
    """Safely swap `downloaded_path` into `current_exe`, keeping a backup and rolling back on error."""
    exe_abs = os.path.abspath(current_exe)
    backup = exe_abs + ".old"
    if not os.path.exists(exe_abs):
        raise RuntimeError(f"Current executable not found: {exe_abs}")
    if not os.path.exists(downloaded_path):
        raise RuntimeError("Downloaded update file is missing")

    # Best-effort removal of a previous .old backup.
    if os.path.exists(backup):
        try:
            os.unlink(backup)
        except OSError:
            backup = f"{exe_abs}.{os.getpid()}.old"

    moved_old = False
    try:
        os.replace(exe_abs, backup)
        moved_old = True
        os.replace(downloaded_path, exe_abs)
        return backup
    except Exception:
        if moved_old and os.path.exists(backup) and not os.path.exists(exe_abs):
            try:
                os.replace(backup, exe_abs)
            except OSError:
                pass
        try:
            if os.path.exists(downloaded_path):
                os.unlink(downloaded_path)
        except OSError:
            pass
        raise


def cleanup_old_backup(current_exe: str) -> None:
    """Best-effort removal of a leftover .old executable after an earlier update."""
    backup = os.path.abspath(current_exe) + ".old"
    if os.path.exists(backup):
        try:
            os.unlink(backup)
        except OSError:
            pass


def _start_fresh(cmd: list[str]) -> None:
    # Without this PyInstaller takes the new exe for a helper of the old one, and it runs from the
    # old one's temporary folder, which is deleted a moment later.
    subprocess.Popen(cmd, close_fds=True, env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"})


def install_update_and_restart(
    update: ReleaseUpdate,
    *,
    exe_path: str | None = None,
    frozen: bool | None = None,
    before_spawn=None,
    spawn_fn=None,
    allowed_domains: tuple[str, ...] = GITHUB_ALLOWED_DOMAINS,
    require_https: bool = True,
) -> str:
    """Download, verify, atomically replace the packaged exe, and spawn the updated exe.

    Refuses to run when not running as a frozen executable. If spawning fails,
    restores the previous exe before re-raising.
    """
    is_pkg = bool(getattr(sys, "frozen", False)) if frozen is None else frozen
    if not is_pkg:
        raise RuntimeError("Self-update is only available in the packaged KhataSync.exe")

    target_exe = os.path.abspath(exe_path or sys.executable)
    dest_dir = os.path.dirname(target_exe)
    downloaded = download_and_verify(
        update,
        dest_dir,
        allowed_domains=allowed_domains,
        require_https=require_https,
    )
    backup = replace_executable(target_exe, downloaded)
    try:
        if before_spawn is not None:
            before_spawn()
        launcher = spawn_fn or _start_fresh
        launcher([target_exe])
        return backup
    except Exception:
        # Roll back to the original exe if launching the new one fails.
        try:
            if os.path.exists(backup):
                os.replace(backup, target_exe)
        except OSError:
            pass
        raise
