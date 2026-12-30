"""Network cameras and streams as live video: RTSP, SRT, RTMP, HLS, MJPEG and MPEG-TS.

RTSP cameras and motion JPEG are read by camera_in.py, and their pictures go to the page as
the camera encoded them. For everything else, and for pages that cannot decode them, ffmpeg
opens the address and writes plain pictures to a pipe; the studio page pulls the newest one,
exactly like NDI video. The page gives the address once and gets a name for
it back, so that an address with a password in it never stands in a link. A stream that
breaks off is opened again for as long as somebody watches."""

import hashlib
import re
import struct
import subprocess
import threading
import time
from urllib.parse import urlsplit

from camera_in import Broken, Camera, CameraError, NotOurs
from stream_out import find_ffmpeg

SCHEMES = ("rtsp", "rtsps", "srt", "rtmp", "rtmps", "http", "https", "udp", "rtp")
# What an address, or a playlist behind it, may open. No files of this computer.
PROTOCOLS = "http,https,httpproxy,tcp,tls,crypto,udp,rtp,rtsp,srt,rtmp,rtmps,rtmpt"
IDLE_SECONDS = 5.0
SILENT_SECONDS = 15.0
MOST = 4  # streams open at a time
WIDEST = 1920
OURS = ("rtsp", "rtsps", "http", "https")  # What camera_in.py may read
CODED = ("JPEG", "H264", "H265")
KEPT_BYTES = 64 << 20  # From the last key picture on
SENT_BYTES = 8 << 20  # In one answer
NO_FFMPEG = "This camera or stream needs ffmpeg. Install it (Windows: winget install ffmpeg) and restart Eidolarium."


def clean_address(address):
    """The address ready for ffmpeg, or (None, why not)."""
    text = address.strip() if isinstance(address, str) else ""
    if not text or len(text) > 1000 or any(c.isspace() or ord(c) < 32 for c in text):
        return None, "Enter the address of the camera or stream, such as rtsp://192.168.1.20/stream1."
    try:
        parts = urlsplit(text)
        host = parts.hostname
    except ValueError:
        return None, "That address cannot be read."
    if parts.scheme.lower() not in SCHEMES or not (host or parts.scheme.lower() in ("udp", "srt", "rtp")):
        return None, "The address begins with rtsp://, srt://, rtmp://, http://, https://, udp:// or rtp://."
    return text, ""


def ffmpeg_command(program, address, yuv, rate_option="-fps_mode"):
    scheme = address.split(":", 1)[0].lower()
    command = [program, "-hide_banner", "-loglevel", "error", "-nostdin", "-nostats", "-protocol_whitelist", PROTOCOLS,
               "-fflags", "nobuffer", "-flags", "low_delay", "-analyzeduration", "2000000"]
    if scheme in ("rtsp", "rtsps"):
        command += ["-rtsp_transport", "tcp"]
    if scheme in ("http", "https"):
        command += ["-rw_timeout", "10000000"]
    command += ["-i", address, "-map", "0:v:0", "-an", "-sn", "-dn", rate_option, "passthrough" if rate_option == "-fps_mode" else "0"]
    size = "scale=w='min(%d,iw)':h=-2:out_color_matrix=bt709:out_range=tv" % WIDEST
    if yuv:
        return command + ["-vf", size + ",crop=trunc(iw/2)*2:ih", "-pix_fmt", "yuv422p", "-strict", "-1", "-f", "yuv4mpegpipe", "pipe:1"]
    return command + ["-vf", "scale=w='min(%d,iw)':h=-2" % WIDEST, "-pix_fmt", "rgba", "-c:v", "pam", "-f", "image2pipe", "pipe:1"]


def read_exactly(pipe, size):
    parts = []
    while size:
        part = pipe.read(size)
        if not part:
            return None
        parts.append(part)
        size -= len(part)
    return parts[0] if len(parts) == 1 else b"".join(parts)


def pictures(pipe):
    """(width, height, bytes) for each picture ffmpeg writes: Y4M (4:2:2) or PAM (RGBA)."""
    first = pipe.readline(4096)
    if first.startswith(b"YUV4MPEG2"):
        found = {part[:1]: part[1:] for part in first.split()[1:]}
        width, height = int(found[b"W"]), int(found[b"H"])
        while pipe.readline(4096).startswith(b"FRAME"):
            data = read_exactly(pipe, width * height * 2)
            if data is None:
                return
            yield width, height, data
    while first.startswith(b"P7"):
        width = height = 0
        while True:
            line = pipe.readline(4096)
            if not line:
                return
            if line.startswith(b"ENDHDR"):
                break
            m = re.match(rb"(WIDTH|HEIGHT) (\d+)", line)
            if m:
                width, height = (int(m[2]), height) if m[1] == b"WIDTH" else (width, int(m[2]))
        data = read_exactly(pipe, width * height * 4)
        if data is None:
            return
        yield width, height, data
        first = pipe.readline(4096)


class StreamInput:
    """One address. `latest` answers like the NDI receiver in video_in.py."""

    audio = False

    def __init__(self, address, finder=find_ffmpeg, popen=subprocess.Popen, idle=IDLE_SECONDS, camera=Camera):
        self.address, self.finder, self.popen, self.idle, self.camera = address, finder, popen, idle, camera
        self.lock = threading.Condition()
        self.error = ""
        self.frame = None
        self.seq = 0
        self.yuv = True
        self.wanted = 0.0
        self.thread = None
        self.process = None
        self.rate_option = "-fps_mode"
        self.closed = False
        # Pictures as the camera encoded them: (number, key picture, bytes), a key picture first.
        self.ours = address.split(":", 1)[0].lower() in OURS
        self.coded, self.units, self.held, self.kind, self.codec = None, [], 0, "", ""

    def _coded(self, after):
        """The encoded pictures after that number, or all from the key picture on for a page that missed some."""
        first = self.units[0][0]
        units = self.units if after < first or after > self.seq else [u for u in self.units if u[0] > after]
        if self.kind == "JPEG":
            return self.seq, "JPEG", "", units[-1][2]
        out, size, last = [], 0, 0
        for number, key, data in units:
            if out and size + len(data) > SENT_BYTES:
                break
            out += [struct.pack(">IBI", number, key, len(data)), data]
            size, last = size + len(data), number
        return last, self.kind, self.codec, b"".join(out)

    def latest(self, source="", after=0, preview=False, wait=0.0, yuv=False, coded=()):
        """(number, width, height, bytes), or (number, kind, codec, bytes) of encoded pictures."""
        with self.lock:
            if self.closed:
                return None
            self.wanted = time.monotonic()
            if self.yuv and not yuv:
                self.yuv, self.frame = False, None  # A page that needs RGBA: for everyone from now on.
                if self.coded == ():
                    self._stop()
            can = tuple(k for k in CODED if k in coded)
            if self.coded is None:
                self.coded = can
            elif not set(self.coded) <= set(can):  # The same with what a page can decode.
                self.coded = tuple(k for k in self.coded if k in can)
                self.units = []
                self._stop()
            if not self.thread:
                self.thread = threading.Thread(target=self._loop, daemon=True)
                self.thread.start()
            ready = lambda: self.closed or ((self.frame is not None or self.units) and (self.seq > after or self.units and after > self.seq))
            if wait > 0:
                self.lock.wait_for(ready, wait)
            if self.closed or not ready():
                return None
            return self._coded(after) if self.units else self.frame

    def busy(self):
        return self.thread is not None

    def _stop(self):
        if self.process and self.process.poll() is None:
            self.process.kill()

    def _watch(self, process):
        """Ends ffmpeg when nobody asks any more, also while no picture comes."""
        seen, since = self.seq, time.monotonic()
        while process.poll() is None:
            with self.lock:
                now = time.monotonic()
                if self.seq != seen:
                    seen, since = self.seq, now
                # A camera that went quiet is opened again.
                if self.closed or now - self.wanted > self.idle or now - since > SILENT_SECONDS:
                    process.kill()
                    return
            time.sleep(0.25)

    def _loop(self):
        pause = 0.5
        while True:
            with self.lock:
                if self.closed or time.monotonic() - self.wanted > self.idle:
                    self.thread, self.frame, self.coded, self.units = None, None, None, []
                    self.ours = self.address.split(":", 1)[0].lower() in OURS
                    return
                yuv, coded = self.yuv, self.coded
            came = self._run_ours(coded) if self.ours and coded else None
            if came is None:
                came = self._run(yuv)
            pause = 0.5 if came else min(5.0, pause * 2)
            with self.lock:
                self.lock.wait_for(lambda: self.closed, 0.05 if self.yuv != yuv or self.coded != coded else pause)

    def _run_ours(self, coded):
        """Whether pictures came, or None when it takes ffmpeg."""
        came, camera = False, None
        try:
            camera = self.camera(self.address, coded)
            with self.lock:
                self.process = camera
            threading.Thread(target=self._watch, args=(camera,), daemon=True).start()
            for kind, codec, key, data in camera.pictures():
                with self.lock:
                    if self.closed or self.coded != coded:
                        break
                    came, self.error = True, ""
                    if key or (kind, codec) != (self.kind, self.codec):
                        self.units, self.held = [], 0
                    self.held += len(data)
                    if self.held > KEPT_BYTES:
                        self.units = []  # Goes on at the next key picture.
                    self.kind, self.codec, self.frame = kind, codec, None
                    self.seq += 1
                    if key or self.units:
                        self.units.append((self.seq, key, data))
                        self.lock.notify_all()
        except NotOurs:
            self.ours = came = None
        except CameraError as exc:
            if str(exc) and not came:
                self.error = str(exc)
                if isinstance(exc, Broken) and self.finder():
                    came = None  # Perhaps it only dislikes the way we ask.
        except (ValueError, IndexError, KeyError, struct.error):
            # Something no camera should send. ffmpeg may still make sense of it.
            if not came:
                self.ours = came = None
        with self.lock:
            self.units = []
        if camera:
            camera.close()
        return came

    def _run(self, yuv):
        program = self.finder()
        if not program:
            self.error = NO_FFMPEG
            return False
        try:
            process = self.popen(ffmpeg_command(program, self.address, yuv, self.rate_option), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 bufsize=1 << 20, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except OSError as exc:
            self.error = "ffmpeg could not start (%s)." % (exc.strerror or exc)
            return False
        with self.lock:
            self.process = process
        said = []
        listener = threading.Thread(target=lambda: said.extend(process.stderr.read(20000).decode("utf-8", "replace").splitlines()), daemon=True)
        listener.start()
        threading.Thread(target=self._watch, args=(process,), daemon=True).start()
        came = False
        try:
            for width, height, data in pictures(process.stdout):
                with self.lock:
                    if self.closed or self.yuv != yuv:
                        break
                    came, self.error = True, ""
                    self.seq += 1
                    self.frame = (self.seq, width, height, data)
                    self.lock.notify_all()
        except (OSError, ValueError, KeyError):
            pass
        process.kill()
        process.wait()
        listener.join(1)
        process.stdout.close()
        process.stderr.close()
        if any("fps_mode" in line for line in said):
            self.rate_option = "-vsync"  # ffmpeg before 5.1
        elif not came:
            self.error = self._why(said)
        return came

    def _why(self, said):
        text = " ".join(said)
        for sign, why in (("401", "The camera wants a user name and password: rtsp://name:password@address."), ("403", "The camera refused that user name and password."),
                          ("404", "There is no stream at that address. Look up the path in the manual of the camera."), ("onnection refused", "Nothing answers at that address and port."),
                          ("rotocol not found", "This ffmpeg cannot open that kind of address."), ("not on whitelist", "That address leads to something that is not a stream."),
                          ("imed out", "The camera or stream does not answer."), ("matches no streams", "There is no picture in that stream.")):
            if sign in text:
                return why
        # The address may hold a password, so what ffmpeg says is shown without it.
        last = next((line for line in reversed(said) if line.strip()), "")
        last = re.sub(r"[a-z]+://\S+", "the address", last.replace(self.address, "the address"), flags=re.I)
        return "The stream could not be opened." + (" " + last.strip()[:160] if last else "")

    def close(self):
        with self.lock:
            self.closed = True
            self._stop()
            self.lock.notify_all()


class StreamInputs:
    def __init__(self, make=StreamInput, finder=find_ffmpeg):
        self.make, self.finder = make, finder
        self.lock = threading.Lock()
        self.open_ = {}
        self.key = hashlib.sha256(str(time.time_ns()).encode()).digest()

    def open(self, address):
        """{"id"} for an address, or {"error"}."""
        address, why = clean_address(address)
        if address is None:
            return {"error": why}
        if address.split(":", 1)[0].lower() not in OURS and not self.finder():
            return {"error": NO_FFMPEG}
        name = hashlib.blake2b(address.encode(), key=self.key, digest_size=12).hexdigest()
        with self.lock:
            if name not in self.open_:
                for old in [k for k, s in self.open_.items() if not s.busy()]:
                    self.open_.pop(old).close()
                if len(self.open_) >= MOST:
                    return {"error": "%d streams are open already. Stop one first." % MOST}
                self.open_[name] = self.make(address)
        return {"id": name}

    def get(self, name):
        with self.lock:
            return self.open_.get(name)

    def close(self):
        with self.lock:
            for stream in self.open_.values():
                stream.close()
            self.open_.clear()
