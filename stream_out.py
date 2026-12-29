"""Streaming the program to a service or a server on the network.

The studio encodes the picture and sound in the browser and posts the pieces
here. H.264 and AAC go on to an RTMP or RTMPS server as they are (rtmp.py). For
SRT, and from a browser that cannot make those two, ffmpeg turns them into H.264
and AAC and sends them on. WHIP needs no ffmpeg: the browser streams by itself and only its
offer and answer pass through here, because most servers refuse a browser that
asks them directly.
"""
import os
import queue
import shutil
import struct
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import legacy
from rtmp import RtmpError, RtmpPush

SCHEMES = ("rtmp", "rtmps", "srt")
CHUNK_LIMIT = 16 * 1048576
# How much may wait for ffmpeg before the stream counts as stuck.
BACKLOG_LIMIT = 32 * 1048576
# A studio page that closed or froze ends the stream.
SILENCE_SECONDS = 15
SDP_LIMIT = 256 * 1024


def clean_text(value, limit):
    """Printable text without spaces, or None."""
    if not isinstance(value, str) or len(value) > limit:
        return None
    value = value.strip()
    return value if all(33 <= ord(c) < 127 for c in value) else None


def stream_address(url, key):
    """The full address for ffmpeg, or (None, why not)."""
    url, key = clean_text(url, 1000), clean_text(key or "", 500)
    if not url or key is None:
        return None, "Enter the server address from your streaming service, without spaces."
    parts = urllib.parse.urlsplit(url)
    scheme = parts.scheme.lower()
    if scheme not in SCHEMES or not parts.netloc:
        return None, "The server address must start with rtmp://, rtmps:// or srt://."
    if not key:
        return url, ""
    if scheme == "srt":
        if "streamid=" in parts.query:
            return url, ""
        return url + ("&" if parts.query else "?") + "streamid=" + urllib.parse.quote(key, safe=""), ""
    return url.rstrip("/") + "/" + key, ""


def whole(value, low, high, default):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return default
    return int(min(high, max(low, value)))


def ffmpeg_command(program, address, kbps=4500, fps=30, audio=True):
    command = [program, "-hide_banner", "-loglevel", "warning", "-nostats", "-fflags", "+genpts", "-i", "pipe:0"]
    if not audio:
        # Services such as YouTube refuse a stream without a sound track.
        command += ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000", "-map", "0:v", "-map", "1:a", "-shortest"]
    command += ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p",
                "-r", str(fps), "-g", str(fps * 2), "-b:v", "%dk" % kbps, "-maxrate", "%dk" % kbps, "-bufsize", "%dk" % (kbps * 2),
                "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
                "-f", "mpegts" if address.lower().startswith("srt:") else "flv", address]
    return command


def find_ffmpeg():
    """EIDOLARIUM_FFMPEG, or ffmpeg on the PATH."""
    chosen = legacy.env("FFMPEG", "")
    if chosen:
        return chosen if os.path.isfile(chosen) else None
    return shutil.which("ffmpeg")


class StreamOut:
    """One outgoing stream: a queue of encoded pieces and the ffmpeg, or our own RTMP connection, that eats them."""

    def __init__(self, finder=find_ffmpeg, popen=subprocess.Popen, silence=SILENCE_SECONDS, push=RtmpPush):
        self.finder, self.popen, self.silence, self.push = finder, popen, silence, push
        self.backlog = BACKLOG_LIMIT
        self.lock = threading.Lock()
        self.process = None
        self.pieces = None
        self.waiting = 0
        self.session = 0
        self.started = 0.0
        self.sent = 0
        self.error = ""
        self.secrets = ()

    def hide(self, text):
        for secret in self.secrets:
            text = text.replace(secret, "…")
        return text

    def start(self, cfg):
        cfg = cfg if isinstance(cfg, dict) else {}
        address, why = stream_address(cfg.get("url"), cfg.get("key"))
        if address is None:
            return {"ok": False, "error": why}
        fps = whole(cfg.get("fps"), 10, 60, 30)
        if cfg.get("flv") is True and not address.lower().startswith("srt:"):
            return self._start_push(cfg, fps)
        program = self.finder()
        if not program:
            return {"ok": False, "error": "Streaming over SRT, or over RTMP from this browser, needs ffmpeg. For RTMP use Chrome or Edge on Windows or macOS. Or install ffmpeg (Windows: winget install ffmpeg) and restart Eidolarium."}
        self.stop()
        command = ffmpeg_command(program, address, whole(cfg.get("kbps"), 300, 50000, 4500), fps, cfg.get("audio") is not False)
        options = {"creationflags": subprocess.CREATE_NO_WINDOW} if hasattr(subprocess, "CREATE_NO_WINDOW") else {}
        try:
            process = self.popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, **options)
        except OSError as exc:
            return {"ok": False, "error": "ffmpeg could not start (%s)." % (exc.strerror or exc)}
        session, pieces = self._begin(process, cfg)
        threading.Thread(target=self._write, args=(session, process, pieces), daemon=True).start()
        threading.Thread(target=self._listen, args=(session, process), daemon=True).start()
        return {"ok": True, "session": session}

    def _begin(self, process, cfg):
        key = cfg.get("key")
        with self.lock:
            self.session += 1
            self.process, self.pieces = process, queue.Queue()
            self.waiting, self.sent, self.error, self.started = 0, 0, "", time.monotonic()
            self.backlog = BACKLOG_LIMIT
            self.secrets = tuple(s for s in (urllib.parse.quote(key.strip(), safe=""), key.strip()) if s) if isinstance(key, str) else ()
            return self.session, self.pieces

    def _start_push(self, cfg, fps):
        kbps = whole(cfg.get("kbps"), 300, 50000, 4500)
        about = {"width": whole(cfg.get("width"), 2, 16384, 1920), "height": whole(cfg.get("height"), 2, 16384, 1080),
                 "framerate": fps, "videodatarate": kbps, "audiodatarate": 160, "audiosamplerate": whole(cfg.get("rate"), 8000, 96000, 48000),
                 "audiosamplesize": 16, "stereo": cfg.get("channels") != 1}
        try:
            push = self.push(cfg["url"], cfg.get("key") or "", about)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        self.stop()
        session, pieces = self._begin(push, cfg)
        # More than ten seconds behind is no longer live.
        self.backlog = max(1 << 20, kbps * 125 * 10)
        threading.Thread(target=self._send, args=(session, push, pieces), daemon=True).start()
        return {"ok": True, "session": session}

    def _send(self, session, push, pieces):
        why, heard = "", time.monotonic()
        try:
            push.connect()
            while True:
                try:
                    data = pieces.get(timeout=min(1, self.silence))
                except queue.Empty:
                    push.listen()
                    if time.monotonic() - heard >= self.silence:
                        why = "The studio stopped sending the picture."
                        break
                    continue
                if data is None:
                    break
                heard = time.monotonic()
                push.send(data)
                with self.lock:
                    if self.session == session:
                        self.waiting -= len(data)
                        self.sent += len(data)
        except (OSError, ValueError, IndexError, struct.error) as exc:
            why = str(exc) if isinstance(exc, RtmpError) else "The stream ended: %s" % exc
        with self.lock:
            if self.session == session and self.process is push:
                self.process, self.error = None, self.error or self.hide(why)[:300]
        push.close()

    def _write(self, session, process, pieces):
        why = ""
        try:
            while True:
                try:
                    data = pieces.get(timeout=self.silence)
                except queue.Empty:
                    why = "The studio stopped sending the picture."
                    break
                if data is None:
                    break
                process.stdin.write(data)
                process.stdin.flush()
                with self.lock:
                    if self.session == session:
                        self.waiting -= len(data)
                        self.sent += len(data)
        except (OSError, ValueError):
            pass  # ffmpeg ended; _listen says why.
        self._end(session, process, why)

    def _listen(self, session, process):
        """Keeps ffmpeg's last complaint, and notices when it ends."""
        last = ""
        try:
            for line in process.stderr:
                text = line.decode("utf-8", "replace").strip()
                if text:
                    last = text
        except (OSError, ValueError):
            pass
        code = process.wait()
        process.stderr.close()
        with self.lock:
            if self.session == session and self.process is process:
                self.process = None
                self.error = self.error or self.hide("The stream ended: %s" % (last or "ffmpeg stopped (%s)." % code))[:300]
                self.pieces.put(None)

    def _end(self, session, process, why=""):
        with self.lock:
            if why and self.session == session:
                self.error = why
        try:
            process.stdin.close()
        except (OSError, ValueError):
            pass
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()

    def feed(self, session, data):
        """One encoded piece from the studio. The answer says whether the stream still runs."""
        with self.lock:
            if session != self.session or self.process is None:
                return {"ok": False, "error": self.error or "The stream is not running."}
            if self.waiting + len(data) > self.backlog:
                self.error = "The connection is too slow for this quality. Choose a lower one."
                process, self.process = self.process, None
                process.kill()
                self.pieces.put(None)
                return {"ok": False, "error": self.error}
            self.waiting += len(data)
            self.pieces.put(data)
            return {"ok": True, "waiting": self.waiting, "sent": self.sent}

    def stop(self):
        """Lets what was handed over be sent, then ends."""
        with self.lock:
            process, pieces = self.process, self.pieces
            self.process = None
            self.error = ""
            if process is not None:
                pieces.put(None)
        if getattr(process, "connecting", False):
            process.kill()  # Not on the air yet, and it must not go there any more.
        return {"ok": True}

    def close(self):
        with self.lock:
            process = self.process
            self.process = None
        if process is not None:
            process.kill()

    def info(self):
        with self.lock:
            live = self.process is not None
            return {"live": live, "seconds": int(time.monotonic() - self.started) if live else 0,
                    "sent": self.sent, "waiting": self.waiting, "error": self.error}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def whip(cfg, opener=None):
    """Hands the browser's offer to a WHIP server and brings its answer back."""
    cfg = cfg if isinstance(cfg, dict) else {}
    url, token, sdp = clean_text(cfg.get("url"), 1000), clean_text(cfg.get("token") or "", 2000), cfg.get("sdp")
    if not url or urllib.parse.urlsplit(url).scheme not in ("http", "https"):
        return {"ok": False, "error": "The WHIP address must start with https:// or http://."}
    if token is None:
        return {"ok": False, "error": "The stream key must not contain spaces."}
    ending = cfg.get("end") is True
    if not ending and (not isinstance(sdp, str) or not sdp.startswith("v=0") or len(sdp) > SDP_LIMIT):
        return {"ok": False, "error": "The studio sent no offer."}
    headers = {"Content-Type": "application/sdp", "User-Agent": "Eidolarium"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(url, data=None if ending else sdp.encode("utf-8"), headers=headers, method="DELETE" if ending else "POST")
    opener = opener or urllib.request.build_opener(_NoRedirect())
    try:
        with opener.open(request, timeout=15) as answer:
            body = answer.read(SDP_LIMIT + 1)
            place = answer.headers.get("Location") or ""
    except urllib.error.HTTPError as exc:
        why = {401: "The server did not accept the stream key.", 403: "The server did not accept the stream key.",
               404: "There is no WHIP server at that address."}.get(exc.code, "The server answered with error %d." % exc.code)
        return {"ok": False, "error": why}
    except (OSError, ValueError) as exc:
        return {"ok": False, "error": "The WHIP server could not be reached (%s)." % (getattr(exc, "reason", None) or exc)}
    if ending:
        return {"ok": True}
    text = body.decode("utf-8", "replace")
    if not text.startswith("v=0") or len(body) > SDP_LIMIT:
        return {"ok": False, "error": "That address did not answer like a WHIP server."}
    resource = urllib.parse.urljoin(url, place) if place else ""
    # The key goes back to this address when the stream ends: only to the same server.
    if resource and urllib.parse.urlsplit(resource)[:2] != urllib.parse.urlsplit(url)[:2]:
        resource = ""
    return {"ok": True, "sdp": text, "resource": resource}
