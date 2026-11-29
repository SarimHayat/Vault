"""ReelVault on-device download engine.

Runs yt-dlp inside Chaquopy (Python 3.13) on Android. The Java plugin calls
`dispatch(fn, args_json)`; every call returns a JSON string:
    {"ok": true, "data": ...}   or   {"ok": false, "error": "message"}
"""
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from datetime import datetime, timezone

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
GITHUB_RELEASE_API = "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest"
MAX_ACTIVE_JOBS = 3
FINISHED_JOB_TTL = 30 * 60
ABSOLUTE_JOB_TTL = 2 * 60 * 60

STATE = {
    "files": None,
    "cache": None,
    "native": None,
    "ffmpeg": None,
    "ffmpeg_version": None,
    "initialized": False,
    "updating": False,
    "last_checked": None,
    "last_updated": None,
    "latest": None,
    "latest_at": 0.0,
    "latest_error": None,
}
JOBS = {}
LOCK = threading.RLock()
UPDATE_LOCK = threading.Lock()


class BridgeError(Exception):
    """An error whose message is safe to show to the user."""


# ---------------------------------------------------------------- setup

def _now_iso():
    return datetime.now(timezone.utc).isoformat()


def _engine_dir():
    d = os.path.join(STATE["files"], "engine")
    os.makedirs(d, exist_ok=True)
    return d


def _cookies_path():
    return os.path.join(_engine_dir(), "cookies.txt")


def _override_path():
    return os.path.join(_engine_dir(), "yt-dlp")


def _setup_ffmpeg():
    native = STATE["native"]
    exe = os.path.join(native, "libffmpeg.so")
    archive = os.path.join(native, "libffmpeg.zip.so")
    if not (os.path.isfile(exe) and os.path.isfile(archive)):
        return
    target = os.path.join(STATE["files"], "ffmpeg")
    marker = os.path.join(target, ".extracted")
    size = str(os.path.getsize(archive))
    current = ""
    if os.path.isfile(marker):
        with open(marker) as fh:
            current = fh.read().strip()
    if current != size:
        shutil.rmtree(target, ignore_errors=True)
        os.makedirs(target, exist_ok=True)
        root = os.path.realpath(target)
        with zipfile.ZipFile(archive) as zf:
            for info in zf.infolist():
                name = info.filename
                if name.startswith("__MACOSX") or name.endswith(".DS_Store"):
                    continue
                dest = os.path.realpath(os.path.join(target, name))
                if not dest.startswith(root + os.sep):
                    continue  # zip-slip protection
                if info.is_dir():
                    os.makedirs(dest, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                if stat.S_ISLNK(info.external_attr >> 16):
                    if os.path.lexists(dest):
                        os.remove(dest)
                    os.symlink(zf.read(info).decode("utf-8"), dest)
                else:
                    with zf.open(info) as src, open(dest, "wb") as out:
                        shutil.copyfileobj(src, out)
        with open(marker, "w") as fh:
            fh.write(size)
    libdir = os.path.join(target, "usr", "lib")
    old = os.environ.get("LD_LIBRARY_PATH", "")
    os.environ["LD_LIBRARY_PATH"] = libdir + (":" + old if old else "")
    STATE["ffmpeg"] = exe


def _check_ffmpeg():
    exe = STATE["ffmpeg"]
    if not exe:
        return
    try:
        out = subprocess.run(
            [exe, "-version"], capture_output=True, text=True, timeout=10
        ).stdout
        m = re.search(r"ffmpeg version\s+(\S+)", out or "")
        STATE["ffmpeg_version"] = m.group(1) if m else None
    except Exception:
        STATE["ffmpeg_version"] = None


def _purge_ytdlp_modules():
    for name in list(sys.modules):
        if name == "yt_dlp" or name.startswith("yt_dlp.") or name.startswith("yt_dlp_"):
            del sys.modules[name]


def _load_ytdlp():
    """Prefer a self-updated yt-dlp (stored in app files) over the bundled one."""
    override = _override_path()
    if os.path.isfile(override) and override not in sys.path:
        sys.path.insert(0, override)
    try:
        import yt_dlp  # noqa: F401
        return sys.modules["yt_dlp"]
    except Exception:
        # Broken override: fall back to the bundled copy.
        if override in sys.path:
            sys.path.remove(override)
        _purge_ytdlp_modules()
        import yt_dlp  # noqa: F401
        return sys.modules["yt_dlp"]


def init(files_dir, cache_dir, native_dir):
    with LOCK:
        if STATE["initialized"]:
            return
        STATE["files"] = files_dir
        STATE["cache"] = cache_dir
        STATE["native"] = native_dir
        os.makedirs(os.path.join(cache_dir, "jobs"), exist_ok=True)
        os.makedirs(os.path.join(cache_dir, "thumbs"), exist_ok=True)
        os.environ.setdefault("TMPDIR", cache_dir)
        try:
            _setup_ffmpeg()
            _check_ffmpeg()
        except Exception:
            traceback.print_exc()
            STATE["ffmpeg"] = None
        _load_ytdlp()
        STATE["initialized"] = True


def _ytdlp():
    return sys.modules.get("yt_dlp") or _load_ytdlp()


def _current_version():
    try:
        return _ytdlp().version.__version__
    except Exception:
        return None


# ---------------------------------------------------------------- helpers

def sanitize_filename(name, fallback="reel_clip"):
    cleaned = re.sub(r'[\x00-\x1F\x7F<>:"/\\|?*]+', " ", name or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()[:90]
    if not cleaned or cleaned in (".", ".."):
        return fallback
    return cleaned


def detect_platform(raw_url):
    try:
        host = (urllib.parse.urlparse(raw_url).hostname or "").lower()
    except Exception:
        return "web"
    if "instagram.com" in host or "instagr.am" in host:
        return "instagram"
    if "tiktok.com" in host:
        return "tiktok"
    if "youtube.com" in host or "youtu.be" in host:
        return "youtube"
    if host == "x.com" or host.endswith(".x.com") or "twitter.com" in host or host == "t.co":
        return "x"
    return "web"


def _validate_url(raw):
    raw = (raw or "").strip()
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise BridgeError("Enter a valid http(s) video link.")
    return raw


def _version_tuple(v):
    if not v:
        return ()
    return tuple(int(p) for p in re.findall(r"\d+", v))


def _fmt_speed(bps):
    if not bps:
        return None
    for unit in ("B/s", "KiB/s", "MiB/s", "GiB/s"):
        if bps < 1024 or unit == "GiB/s":
            return f"{bps:.1f}{unit}" if unit != "B/s" else f"{bps:.0f}{unit}"
        bps /= 1024.0


def _fmt_eta(sec):
    if sec is None:
        return None
    sec = int(sec)
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


MIME = {
    "mp4": "video/mp4",
    "webm": "video/webm",
    "mov": "video/quicktime",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "mkv": "video/x-matroska",
}


class _Logger:
    """Collects yt-dlp output so failures can be mapped to friendly messages."""

    def __init__(self):
        self.lines = []

    def debug(self, msg):
        pass

    def info(self, msg):
        pass

    def warning(self, msg):
        self.lines.append(str(msg))

    def error(self, msg):
        self.lines.append(str(msg))

    def text(self):
        return "\n".join(self.lines)


def _friendly_error(text, default):
    t = text or ""
    if "not a bot" in t:
        return "YouTube asked for a bot check. Add YouTube cookies in the Engine tab and try again."
    if "Sign in" in t or "login" in t or "Private" in t or "private" in t:
        return "This clip requires login cookies or is set to private."
    if "Unsupported URL" in t:
        return "This URL does not contain a supported downloadable video."
    if "ffmpeg" in t.lower() and ("not found" in t.lower() or "not installed" in t.lower()):
        return "FFmpeg is not available in this build, so the streams can't be merged."
    if "429" in t or "Too Many Requests" in t:
        return "The site is rate-limiting this phone right now. Wait a bit and try again."
    return default


# ---------------------------------------------------------------- engine status / update

def _http_get(url, timeout=15, max_bytes=None):
    req = urllib.request.Request(
        url, headers={"User-Agent": UA, "Accept": "application/vnd.github+json, */*"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read(max_bytes + 1) if max_bytes else resp.read()
        if max_bytes and len(data) > max_bytes:
            raise BridgeError("Download is larger than expected.")
        return data


def _latest_release(force=False):
    with LOCK:
        fresh = STATE["latest"] is not None and (time.time() - STATE["latest_at"]) < 600
        if fresh and not force:
            return STATE["latest"]
    try:
        raw = _http_get(GITHUB_RELEASE_API, timeout=15, max_bytes=5 * 1024 * 1024)
        data = json.loads(raw.decode("utf-8"))
        release = {
            "tag": data.get("tag_name"),
            "published": data.get("published_at"),
            "url": data.get("html_url"),
            "notes": (data.get("body") or "")[:1500],
            "assets": {a["name"]: a["browser_download_url"] for a in data.get("assets", [])},
        }
        with LOCK:
            STATE["latest"] = release
            STATE["latest_at"] = time.time()
            STATE["latest_error"] = None
            STATE["last_checked"] = _now_iso()
        return release
    except urllib.error.HTTPError as e:
        STATE["latest_error"] = f"Upstream release check returned HTTP {e.code}"
    except Exception as e:  # network down, DNS, JSON...
        STATE["latest_error"] = f"Could not check for updates: {e}"
    return STATE["latest"]


def engine_status(args):
    force = bool(args.get("force"))
    current = _current_version()
    release = _latest_release(force)
    latest = release["tag"] if release else None
    cookies = _cookies_status()
    update_available = bool(
        current and latest and _version_tuple(latest) > _version_tuple(current)
    )
    return {
        "installed": current is not None,
        "currentVersion": current,
        "latestVersion": latest,
        "updateAvailable": update_available,
        "releaseNotes": release["notes"] if release else "",
        "releaseDate": release["published"] if release else None,
        "releaseUrl": release["url"] if release else None,
        "ffmpegAvailable": bool(STATE["ffmpeg"] and STATE["ffmpeg_version"]),
        "ffmpegVersion": STATE["ffmpeg_version"],
        "lastCheckedAt": STATE["last_checked"],
        "lastUpdatedAt": STATE["last_updated"],
        "updating": STATE["updating"],
        "error": STATE["latest_error"] if not release else None,
        "hasCookies": cookies["hasCookies"],
        "cookieCount": cookies["cookieCount"],
    }


def _github_host_ok(url):
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    return (
        host == "github.com"
        or host.endswith(".github.com")
        or host.endswith(".githubusercontent.com")
    )


def engine_update(args):
    if not UPDATE_LOCK.acquire(blocking=False):
        raise BridgeError("An update is already running.")
    STATE["updating"] = True
    try:
        release = _latest_release(True)
        if not release:
            raise BridgeError(STATE["latest_error"] or "Could not reach GitHub to check for updates.")
        url = release["assets"].get("yt-dlp")
        sums_url = release["assets"].get("SHA2-256SUMS")
        if not url or not _github_host_ok(url):
            raise BridgeError("The latest release has no downloadable yt-dlp file.")

        data = _http_get(url, timeout=60, max_bytes=60 * 1024 * 1024)
        if sums_url and _github_host_ok(sums_url):
            sums = _http_get(sums_url, timeout=20, max_bytes=1024 * 1024).decode("utf-8", "replace")
            expected = None
            for line in sums.splitlines():
                parts = line.split()
                if len(parts) == 2 and parts[1].lstrip("*") == "yt-dlp":
                    expected = parts[0].lower()
                    break
            if expected and hashlib.sha256(data).hexdigest() != expected:
                raise BridgeError("Downloaded yt-dlp failed its checksum. Update cancelled.")
        staging = _override_path() + ".staging"
        with open(staging, "wb") as fh:
            fh.write(data)
        if not zipfile.is_zipfile(staging):
            os.remove(staging)
            raise BridgeError("Downloaded file is not a valid yt-dlp package.")

        override = _override_path()
        backup = override + ".bak"
        if os.path.isfile(override):
            shutil.copyfile(override, backup)
        os.replace(staging, override)
        try:
            _purge_ytdlp_modules()
            if override in sys.path:
                sys.path.remove(override)
            _load_ytdlp()
            if _current_version() is None:
                raise BridgeError("Updated yt-dlp could not be loaded.")
        except Exception:
            # Roll back so the app keeps working.
            if os.path.isfile(backup):
                os.replace(backup, override)
            else:
                os.remove(override)
            _purge_ytdlp_modules()
            if override in sys.path:
                sys.path.remove(override)
            _load_ytdlp()
            raise BridgeError("The new yt-dlp did not start on this device. Kept the previous version.")
        STATE["last_updated"] = _now_iso()
    finally:
        STATE["updating"] = False
        UPDATE_LOCK.release()
    return engine_status({"force": False})


# ---------------------------------------------------------------- cookies

def _cookies_status():
    try:
        with open(_cookies_path(), "r", encoding="utf-8") as fh:
            lines = [l.strip() for l in fh.read().splitlines()]
        data = [l for l in lines if l and not l.startswith("#")]
        return {"hasCookies": len(data) > 0, "cookieCount": len(data)}
    except OSError:
        return {"hasCookies": False, "cookieCount": 0}


def cookies_save(args):
    cleaned = (args.get("content") or "").replace("\0", "").strip()
    if not cleaned:
        raise BridgeError("Cookie file content is empty.")
    if len(cleaned.encode("utf-8")) > 512 * 1024:
        raise BridgeError("Cookie file exceeds 512 KB limit.")
    data = [l.strip() for l in cleaned.splitlines() if l.strip() and not l.strip().startswith("#")]
    if not data or not any("\t" in l for l in data):
        raise BridgeError("Invalid Netscape cookies.txt format. Export cookies in Netscape format.")
    path = _cookies_path()
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(cleaned + "\n")
    os.chmod(path, 0o600)
    return {"hasCookies": True, "cookieCount": len(data)}


def cookies_clear(args):
    try:
        os.remove(_cookies_path())
    except FileNotFoundError:
        pass
    return {"hasCookies": False, "cookieCount": 0}


# ---------------------------------------------------------------- inspect

def _build_quality_options(info):
    formats = info.get("formats") or []
    duration = info.get("duration") if isinstance(info.get("duration"), (int, float)) and info.get("duration") > 0 else 30

    video = [f for f in formats if f.get("vcodec") not in (None, "none") and isinstance(f.get("height"), (int, float))]
    max_height = max([f.get("height") or 0 for f in video] + [info.get("height") or 0])

    def estimate(target):
        cands = sorted(
            [f for f in video if (f.get("height") or 0) <= target],
            key=lambda f: f.get("height") or 0,
            reverse=True,
        )
        if not cands:
            return None
        pick = cands[0]
        if (pick.get("filesize") or 0) > 0:
            return int(pick["filesize"])
        if (pick.get("filesize_approx") or 0) > 0:
            return int(pick["filesize_approx"])
        if (pick.get("tbr") or 0) > 0:
            return round(pick["tbr"] * 1000 / 8 * duration)
        return None

    audio_only = sorted(
        [f for f in formats if f.get("vcodec") in (None, "none") and f.get("acodec") not in (None, "none")],
        key=lambda f: f.get("tbr") or 0,
        reverse=True,
    )
    audio_approx = round(192_000 / 8 * duration)
    if audio_only:
        a = audio_only[0]
        audio_approx = (
            a.get("filesize")
            or a.get("filesize_approx")
            or (round(a["tbr"] * 1000 / 8 * duration) if a.get("tbr") else audio_approx)
        )

    presets = [
        ("2160p", "2160p 4K", 2160),
        ("1080p", "1080p Full HD", 1080),
        ("720p", "720p HD", 720),
        ("480p", "480p SD", 480),
    ]
    options = []
    for quality, label, height in presets:
        if max_height == 0 or max_height >= height or height <= 1080:
            if max_height == 0 or height <= max(max_height, 720):
                options.append(
                    {"quality": quality, "label": label, "height": height, "approxBytes": estimate(height)}
                )
    if not options:
        options.append({"quality": "1080p", "label": "1080p Full HD", "height": 1080, "approxBytes": estimate(1080)})
    options.append({"quality": "audio", "label": "Audio Only", "height": None, "approxBytes": int(audio_approx)})
    return options


def _download_thumbnail(url):
    if not url or not url.startswith(("http://", "https://")):
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "image/*,*/*;q=0.8"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            if not ctype.startswith("image/"):
                return None
            body = resp.read(8 * 1024 * 1024 + 1)
            if len(body) > 8 * 1024 * 1024:
                return None
        ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}.get(ctype, "jpg")
        path = os.path.join(STATE["cache"], "thumbs", f"{uuid.uuid4().hex}.{ext}")
        with open(path, "wb") as fh:
            fh.write(body)
        return path
    except Exception:
        return None


def _sweep_thumbs():
    folder = os.path.join(STATE["cache"], "thumbs")
    cutoff = time.time() - 6 * 3600
    try:
        for name in os.listdir(folder):
            p = os.path.join(folder, name)
            if os.path.getmtime(p) < cutoff:
                os.remove(p)
    except OSError:
        pass


def _base_opts(timeout):
    opts = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": timeout,
        "http_headers": {"User-Agent": UA},
    }
    if _cookies_status()["hasCookies"]:
        opts["cookiefile"] = _cookies_path()
    if STATE["ffmpeg"]:
        opts["ffmpeg_location"] = STATE["ffmpeg"]
    return opts


def _mvhd_seconds(buf):
    """Read the movie duration from an MP4 'mvhd' box inside buf (0 if absent/fragmented)."""
    i = buf.find(b"mvhd")
    if i < 0 or i + 36 > len(buf):
        return 0.0
    start = i + 4
    version = buf[start]
    if version == 1:
        timescale = int.from_bytes(buf[start + 20:start + 24], "big")
        duration = int.from_bytes(buf[start + 24:start + 32], "big")
    else:
        timescale = int.from_bytes(buf[start + 12:start + 16], "big")
        duration = int.from_bytes(buf[start + 16:start + 20], "big")
    if timescale <= 0 or duration <= 0:
        return 0.0
    return duration / timescale


def _ranged_read(url, start, end, extra_headers=None):
    headers = {"User-Agent": UA, "Range": f"bytes={start}-{end}"}
    headers.update(extra_headers or {})
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=10) as resp:
        partial = resp.status == 206
        content_range = resp.headers.get("Content-Range") or ""
        limit = (end - start + 1) if partial else 8 * 1024 * 1024
        return resp.read(limit), partial, content_range


def _probe_mp4_duration(url, extra_headers=None):
    """Find an MP4's length from its header (or trailer) with at most two small requests."""
    try:
        head, partial, content_range = _ranged_read(url, 0, 1024 * 1024 - 1, extra_headers)
        seconds = _mvhd_seconds(head)
        if seconds > 0 or not partial:
            return seconds
        m = re.search(r"/(\d+)$", content_range)
        total = int(m.group(1)) if m else 0
        if total > 1024 * 1024:
            tail_start = max(0, total - 2 * 1024 * 1024)
            tail, _, _ = _ranged_read(url, tail_start, total - 1, extra_headers)
            return _mvhd_seconds(tail)
    except Exception:
        pass
    return 0.0


def _parse_duration_string(text):
    if not isinstance(text, str):
        return 0.0
    parts = text.strip().split(":")
    try:
        nums = [float(p) for p in parts]
    except ValueError:
        return 0.0
    total = 0.0
    for n in nums:
        total = total * 60 + n
    return total


def _find_duration(info):
    """yt-dlp sometimes returns no duration (e.g. some Instagram reels): work it out ourselves."""
    d = info.get("duration")
    if isinstance(d, (int, float)) and d > 0:
        return float(d)
    d = _parse_duration_string(info.get("duration_string"))
    if d > 0:
        return d
    candidates = []
    for f in info.get("formats") or []:
        url = f.get("url")
        if not isinstance(url, str) or not url.startswith(("http://", "https://")):
            continue
        if f.get("protocol") not in (None, "http", "https"):
            continue
        has_video = f.get("vcodec") not in (None, "none")
        candidates.append((0 if has_video else 1, url, f.get("http_headers")))
    if isinstance(info.get("url"), str) and info["url"].startswith(("http://", "https://")):
        candidates.append((0, info["url"], info.get("http_headers")))
    candidates.sort(key=lambda c: c[0])
    for _, url, headers in candidates[:2]:
        d = _probe_mp4_duration(url, headers if isinstance(headers, dict) else None)
        if d > 0:
            return d
    return 0.0


def inspect(args):
    url = _validate_url(args.get("url"))
    _sweep_thumbs()
    yt = _ytdlp()
    logger = _Logger()
    opts = _base_opts(20)
    opts["skip_download"] = True
    opts["logger"] = logger
    try:
        with yt.YoutubeDL(opts) as ydl:
            info = ydl.sanitize_info(ydl.extract_info(url, download=False))
    except Exception as e:
        text = logger.text() + "\n" + str(e)
        raise BridgeError(
            _friendly_error(text, "Failed to inspect media URL. Check that the post is public and try again.")
        )
    if not isinstance(info, dict):
        raise BridgeError("This URL does not contain a supported downloadable video.")

    duration = _find_duration(info)
    if duration > 0:
        info["duration"] = duration  # also improves the size estimates below
    platform = detect_platform(info.get("webpage_url") or url)
    raw_thumb = info.get("thumbnail") if isinstance(info.get("thumbnail"), str) else None
    return {
        "id": str(uuid.uuid4()),
        "sourceUrl": url,
        "title": sanitize_filename(info.get("title") or f"{platform} reel", f"{platform}_reel"),
        "author": str(info.get("uploader") or info.get("channel") or info.get("creator") or info.get("uploader_id") or "Creator")[:64],
        "platform": platform,
        "durationSec": max(0, round(duration)),
        "width": info.get("width") if isinstance(info.get("width"), int) else None,
        "height": info.get("height") if isinstance(info.get("height"), int) else None,
        "thumbnailPath": _download_thumbnail(raw_thumb),
        "availableQualities": _build_quality_options(info),
        "inspectedAt": _now_iso(),
    }


# ---------------------------------------------------------------- downloads

def _active_count():
    return sum(1 for j in JOBS.values() if j["status"] not in ("ready", "error"))


def _sweep_jobs():
    now = time.time()
    for job_id, job in list(JOBS.items()):
        age = now - job["created"]
        finished = job["status"] in ("ready", "error")
        if (finished and age > FINISHED_JOB_TTL) or age > ABSOLUTE_JOB_TTL:
            _drop_job(job_id)


def _drop_job(job_id):
    job = JOBS.pop(job_id, None)
    if job:
        job["cancel"] = True
        shutil.rmtree(job["dir"], ignore_errors=True)


def start_job(args):
    url = _validate_url(args.get("url"))
    quality = args.get("quality") if args.get("quality") in ("2160p", "1080p", "720p", "480p", "audio") else "1080p"
    fmt = args.get("format") if args.get("format") in ("mp4", "webm", "mov", "mp3", "m4a") else "mp4"
    title = sanitize_filename(args.get("title") or "reel_clip")

    with LOCK:
        _sweep_jobs()
        if _active_count() >= MAX_ACTIVE_JOBS:
            raise BridgeError(f"Too many downloads running (max {MAX_ACTIVE_JOBS}). Try again in a few seconds.")
        job_id = str(uuid.uuid4())
        job_dir = os.path.join(STATE["cache"], "jobs", job_id)
        os.makedirs(job_dir, exist_ok=True)
        job = {
            "id": job_id,
            "dir": job_dir,
            "status": "queued",
            "progress": 5,
            "stage": "Preparing stream",
            "speed": None,
            "eta": None,
            "file": None,
            "error": None,
            "created": time.time(),
            "cancel": False,
        }
        JOBS[job_id] = job

    thread = threading.Thread(
        target=_run_job, args=(job, url, quality, fmt, title), name=f"job-{job_id[:8]}", daemon=True
    )
    thread.start()
    return {"jobId": job_id}


def _run_job(job, url, quality, fmt, title):
    yt = _ytdlp()
    is_audio = quality == "audio" or fmt in ("mp3", "m4a")
    audio_fmt = "m4a" if fmt == "m4a" else "mp3"
    video_fmt = fmt if fmt in ("webm", "mov") else "mp4"
    logger = _Logger()

    opts = _base_opts(25)
    opts["logger"] = logger
    opts["outtmpl"] = os.path.join(job["dir"], f"{title}.%(ext)s")

    if is_audio:
        opts["format"] = "ba/b"
        opts["postprocessors"] = [
            {"key": "FFmpegExtractAudio", "preferredcodec": audio_fmt, "preferredquality": "0"}
        ]
    else:
        max_h = {"2160p": 2160, "1080p": 1080, "720p": 720, "480p": 480}.get(quality, 1080)
        opts["format"] = f"bv*[height<={max_h}]+ba/b[height<={max_h}]/bv*+ba/b"
        opts["merge_output_format"] = video_fmt
        if video_fmt == "mp4":
            opts["format_sort"] = ["ext:mp4:m4a", "vcodec:h264"]

    def progress_hook(d):
        if job["cancel"]:
            raise yt.utils.DownloadCancelled()
        if d.get("status") != "downloading":
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        done = d.get("downloaded_bytes") or 0
        raw = None
        if total:
            raw = min(100.0, done * 100.0 / total)
        elif d.get("fragment_count"):
            raw = min(100.0, (d.get("fragment_index") or 0) * 100.0 / d["fragment_count"])
        if raw is None:
            return
        job["status"] = "downloading"
        job["progress"] = min(88, max(10, round(10 + raw * 0.78)))
        job["stage"] = f"Downloading stream ({round(raw)}%)"
        job["speed"] = _fmt_speed(d.get("speed"))
        job["eta"] = _fmt_eta(d.get("eta"))

    def pp_hook(d):
        if job["cancel"]:
            raise yt.utils.DownloadCancelled()
        name = str(d.get("postprocessor") or "")
        if d.get("status") == "started" and any(
            k in name for k in ("Merger", "ExtractAudio", "Convertor", "Remuxer")
        ):
            job["status"] = "merging"
            job["progress"] = 92
            job["stage"] = "Converting audio track" if is_audio else "Merging video & audio"
            job["speed"] = None
            job["eta"] = None

    opts["progress_hooks"] = [progress_hook]
    opts["postprocessor_hooks"] = [pp_hook]

    job["status"] = "downloading"
    job["progress"] = 10
    job["stage"] = "Fetching video stream"
    try:
        with yt.YoutubeDL(opts) as ydl:
            ydl.download([url])
    except Exception as e:
        if job["cancel"]:
            job.update(status="error", stage="Cancelled", error="Download cancelled.")
        else:
            text = logger.text() + "\n" + str(e)
            job.update(
                status="error",
                stage="Extraction failed",
                error=_friendly_error(text, "Unable to extract media stream at the selected quality."),
            )
        shutil.rmtree(job["dir"], ignore_errors=True)
        return

    try:
        names = [
            n for n in os.listdir(job["dir"])
            if not n.endswith((".part", ".ytdl", ".temp")) and os.path.isfile(os.path.join(job["dir"], n))
        ]
        if not names:
            raise BridgeError("No output file produced by download engine.")
        picked = max(names, key=lambda n: os.path.getsize(os.path.join(job["dir"], n)))
        path = os.path.join(job["dir"], picked)
        ext = os.path.splitext(picked)[1].lstrip(".").lower()
        job["file"] = {
            "path": path,
            "name": picked,
            "size": os.path.getsize(path),
            "mime": MIME.get(ext) or MIME.get(audio_fmt if is_audio else video_fmt) or "application/octet-stream",
        }
        job.update(status="ready", progress=100, stage="Ready to save locally", speed=None, eta=None)
    except Exception as e:
        job.update(status="error", stage="Output file error", error=str(e) or "Failed to finalize downloaded file.")
        shutil.rmtree(job["dir"], ignore_errors=True)


def job_status(args):
    job = JOBS.get(args.get("jobId"))
    if not job:
        raise BridgeError("Download job not found.")
    out = {
        "jobId": job["id"],
        "status": job["status"],
        "progressPct": job["progress"],
        "stageLabel": job["stage"],
    }
    if job["speed"]:
        out["speedLabel"] = job["speed"]
    if job["eta"]:
        out["etaLabel"] = job["eta"]
    if job["error"]:
        out["errorMessage"] = job["error"]
    if job["file"]:
        out["fileName"] = job["file"]["name"]
        out["fileSizeBytes"] = job["file"]["size"]
        out["mimeType"] = job["file"]["mime"]
        out["filePath"] = job["file"]["path"]
    return out


def cancel_job(args):
    job = JOBS.get(args.get("jobId"))
    if job:
        job["cancel"] = True
    return {}


def cleanup_job(args):
    _drop_job(args.get("jobId"))
    return {}


# ---------------------------------------------------------------- entry point

HANDLERS = {
    "engine_status": engine_status,
    "engine_update": engine_update,
    "cookies_save": cookies_save,
    "cookies_clear": cookies_clear,
    "inspect": inspect,
    "start_job": start_job,
    "job_status": job_status,
    "cancel_job": cancel_job,
    "cleanup_job": cleanup_job,
}


def dispatch(fn, args_json):
    try:
        handler = HANDLERS.get(fn)
        if handler is None:
            raise BridgeError(f"Unknown engine call: {fn}")
        args = json.loads(args_json or "{}")
        return json.dumps({"ok": True, "data": handler(args)})
    except BridgeError as e:
        return json.dumps({"ok": False, "error": str(e)})
    except Exception as e:
        traceback.print_exc()
        return json.dumps({"ok": False, "error": f"Engine error: {e}"})
