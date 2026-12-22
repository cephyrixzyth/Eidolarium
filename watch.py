"""Keeps an eye on a running installation: figures about this computer, a page
for Prometheus, and a message to a phone or chat when something goes wrong.
Standard library only."""
import ctypes
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

KINDS = ("json", "discord", "slack", "ntfy", "telegram")


# ── This computer ──
class _Memory(ctypes.Structure):
    _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in (
        "total", "free", "page_total", "page_free", "virtual_total", "virtual_free", "extended")]


def _cpu_times():
    """(busy, all) counters of the processor, or None."""
    try:
        if sys.platform.startswith("linux"):
            with open("/proc/stat", encoding="ascii") as f:
                n = [int(v) for v in f.readline().split()[1:9]]
            return sum(n) - n[3] - n[4], sum(n)
        if sys.platform == "win32":
            idle, kernel, user = (ctypes.c_ulonglong() for _ in range(3))
            if ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
                total = kernel.value + user.value  # Kernel time includes idle time.
                return total - idle.value, total
    except (OSError, ValueError, IndexError, AttributeError):
        pass
    return None


def _memory():
    """(used, total) bytes, or None."""
    try:
        if sys.platform.startswith("linux"):
            with open("/proc/meminfo", encoding="ascii") as f:
                rows = dict(line.split(":", 1) for line in f)
            total, free = (int(rows[k].split()[0]) * 1024 for k in ("MemTotal", "MemAvailable"))
            return total - free, total
        if sys.platform == "win32":
            m = _Memory(length=ctypes.sizeof(_Memory))
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
                return m.total - m.free, m.total
        if sys.platform == "darwin":
            total = int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, timeout=2).stdout)
            out = subprocess.run(["vm_stat"], capture_output=True, text=True, timeout=2).stdout
            page = int(out.split("page size of ")[1].split()[0])
            pages = {k.strip(): int(v.strip(" .")) for k, v in (line.split(":") for line in out.splitlines()[1:] if ":" in line)}
            free = sum(pages.get(k, 0) for k in ("Pages free", "Pages inactive", "Pages speculative"))
            return total - free * page, total
    except (OSError, ValueError, KeyError, IndexError, AttributeError, subprocess.SubprocessError):
        pass
    return None


def _graphics():
    """NVIDIA cards only: [{name, load, used, total, celsius}]."""
    tool = shutil.which("nvidia-smi")
    if not tool:
        return []
    try:
        out = subprocess.run([tool, "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=3, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    cards = []
    for line in out.splitlines():
        part = [p.strip() for p in line.split(",")]
        if len(part) != 5:
            continue
        n = [float(p) if p.replace(".", "", 1).isdigit() else None for p in part[1:]]
        cards.append({"name": part[0], "load": n[0], "used": n[1] and n[1] * 1048576, "total": n[2] and n[2] * 1048576, "celsius": n[3]})
    return cards


class Computer:
    """Read at most once a second, whoever asks."""

    def __init__(self):
        self.lock, self.last, self.at, self.times = threading.Lock(), None, 0.0, _cpu_times()

    def read(self):
        with self.lock:
            if self.last and time.monotonic() - self.at < 1:
                return self.last
            before, self.times = self.times, _cpu_times()
            cpu = None
            if before and self.times and self.times[1] > before[1]:
                cpu = round(100 * (self.times[0] - before[0]) / (self.times[1] - before[1]), 1)
            if cpu is None and self.last:
                cpu = self.last["cpu"]
            if cpu is None and hasattr(os, "getloadavg"):
                cpu = round(min(100, 100 * os.getloadavg()[0] / (os.cpu_count() or 1)), 1)
            memory = _memory()
            disk = shutil.disk_usage(os.path.expanduser("~"))
            self.last = {"cpu": cpu, "memory": {"used": memory[0], "total": memory[1]} if memory else None,
                         "disk": {"free": disk.free, "total": disk.total}, "graphics": _graphics()}
            self.at = time.monotonic()
            return self.last


# ── Prometheus ──
def metrics(state, info, computer):
    """The text page Prometheus reads."""
    lines = []

    def put(name, help_text, value, kind="gauge", labels=""):
        if isinstance(value, bool):
            value = int(value)
        if isinstance(value, (int, float)) and value == value:
            head = "# TYPE eidolarium_%s %s" % (name, kind)
            if head not in lines:
                lines.extend(("# HELP eidolarium_%s %s" % (name, help_text), head))
            lines.append("eidolarium_%s%s %s" % (name, labels, value))

    health = state.get("health") if isinstance(state.get("health"), dict) else {}
    audio = state.get("audio") if isinstance(state.get("audio"), dict) else {}
    put("studio_connected", "1 while a studio page is open.", bool(info.get("studioConnected")))
    put("playing", "1 while the program plays.", bool(state.get("playing")))
    put("blackout", "1 while the program is black.", bool(state.get("blackout")))
    put("cue", "Number of the running cue, 0 for none.", (state.get("cueIndex") if isinstance(state.get("cueIndex"), int) else -1) + 1)
    put("frames_per_second", "Program frames a second over the last ten seconds.", health.get("fps"))
    put("worst_frame_seconds", "Longest gap between frames in the last ten seconds.", health["worstMs"] / 1000 if isinstance(health.get("worstMs"), (int, float)) else None)
    put("stalls", "Gaps over 100 ms in the last ten seconds.", health.get("stalls"))
    put("outputs", "Open output windows.", health.get("outputs"))
    put("receivers", "Connected network receivers.", health.get("receivers"))
    put("remotes", "Connected phone remotes.", info.get("remoteClients"))
    put("audio_level", "Input level, 0 to 1.", audio.get("level"))
    put("tempo_bpm", "Tempo.", state.get("bpm"))
    put("cpu_percent", "Processor load of this computer.", computer.get("cpu"))
    if computer.get("memory"):
        put("memory_used_bytes", "Memory in use on this computer.", computer["memory"]["used"])
        put("memory_total_bytes", "Memory of this computer.", computer["memory"]["total"])
    put("disk_free_bytes", "Free space on the home folder's disk.", computer["disk"]["free"])
    for i, card in enumerate(computer.get("graphics") or []):
        labels = '{gpu="%d"}' % i
        put("gpu_percent", "Load of a graphics card.", card["load"], labels=labels)
        put("gpu_memory_used_bytes", "Memory in use on a graphics card.", card["used"], labels=labels)
        put("gpu_celsius", "Temperature of a graphics card.", card["celsius"], labels=labels)
    return "\n".join(lines) + "\n"


# ── Messages when something goes wrong ──
def alert_request(kind, url, text, chat=""):
    """(url, headers, body) that posts a text to a chat service or web hook."""
    if kind == "ntfy":
        return url, {"Title": "Eidolarium"}, text.encode("utf-8")
    body = {"discord": {"content": text}, "slack": {"text": text}, "telegram": {"chat_id": chat, "text": text}}.get(kind, {"source": "eidolarium", "text": text})
    return url, {"Content-Type": "application/json"}, json.dumps(body).encode("utf-8")


def send_alert(kind, url, text, chat="", timeout=10):
    """'' when it was sent, or why not. The address can hold a secret, so it is never repeated."""
    try:
        parts = urllib.parse.urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise ValueError
        target, headers, body = alert_request(kind, url, text[:1500], chat)
        request = urllib.request.Request(target, data=body, headers=dict(headers, **{"User-Agent": "EidolariumStudio/1.0"}), method="POST")
        with urllib.request.urlopen(request, timeout=timeout):
            return ""
    except urllib.error.HTTPError as e:
        return "The alert address answered %d." % e.code
    except (urllib.error.URLError, OSError) as e:
        return "The alert address did not answer (%s)." % getattr(e, "reason", "no connection")
    except ValueError:
        return "Enter the whole alert address, starting with http:// or https://."


class Watch:
    """Tells about a problem once when it has lasted, and once when it is over."""

    def __init__(self, send=send_alert, now=time.monotonic):
        self.send, self.now = send, now
        self.config = {"url": "", "kind": "json", "chat": "", "name": "", "fps": 0, "silence": 0}
        self.since, self.told = {}, set()
        self.studio_was, self.outputs_were, self.error = False, 0, ""

    def configure(self, cfg):
        if not isinstance(cfg, dict):
            return
        text = lambda key, most: cfg[key].strip()[:most] if isinstance(cfg.get(key), str) else ""  # noqa: E731
        number = lambda key: cfg[key] if isinstance(cfg.get(key), (int, float)) and not isinstance(cfg.get(key), bool) else 0  # noqa: E731
        fresh = {"url": text("url", 500), "kind": cfg.get("kind") if cfg.get("kind") in KINDS else "json", "chat": text("chat", 80),
                 "name": text("name", 80), "fps": number("fps"), "silence": number("silence")}
        if fresh["url"] != self.config["url"]:
            self.since, self.told, self.error = {}, set(), ""
        self.config = fresh

    def tell(self, text):
        name = self.config["name"]
        self.error = self.send(self.config["kind"], self.config["url"], (name + ": " if name else "") + text, self.config["chat"])
        return self.error

    def problems(self, state, connected, quiet_for):
        """{id: (is wrong now, seconds before telling, text, text when over)}"""
        health = state.get("health") if isinstance(state.get("health"), dict) else {}
        audio = state.get("audio") if isinstance(state.get("audio"), dict) else {}
        self.studio_was = self.studio_was or connected
        outputs = health.get("outputs") if isinstance(health.get("outputs"), int) else 0
        fps, level = health.get("fps"), audio.get("level")
        here = connected and quiet_for < 90
        out = {
            "studio": (self.studio_was and not here, 20, "The studio page " + ("has stopped responding." if connected else "was closed."), "The studio page is back."),
            "outputs": (here and outputs < self.outputs_were, 15, "An output window closed. %d of %d still open." % (outputs, self.outputs_were), "All output windows are open again."),
        }
        if self.config["fps"] > 0:
            slow = here and bool(state.get("playing")) and isinstance(fps, (int, float)) and fps < self.config["fps"]
            out["fps"] = (slow, 30, "The picture runs at only %d frames a second." % (fps or 0), "The picture runs smoothly again.")
        if self.config["silence"] > 0:
            silent = here and isinstance(level, (int, float)) and level < 0.01
            out["silence"] = (silent, self.config["silence"] * 60, "No sound has come in for %g minutes." % self.config["silence"], "Sound is coming in again.")
        if here:
            self.outputs_were = max(self.outputs_were, outputs)
        return out

    def tick(self, state, connected, quiet_for):
        if not self.config["url"]:
            self.studio_was, self.outputs_were = connected, 0
            return
        for key, (wrong, wait, text, over) in self.problems(state, connected, quiet_for).items():
            if wrong:
                began = self.since.setdefault(key, self.now())
                if key not in self.told and self.now() - began >= wait:
                    self.told.add(key)
                    self.tell(text)
            else:
                self.since.pop(key, None)
                if key in self.told:
                    self.told.discard(key)
                    self.tell(over)

    def expect_outputs(self, count):
        """The operator says the windows open now are the right ones."""
        self.outputs_were = count
