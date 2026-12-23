"""Shuts this computer down after an unattended show. Only when the launcher was started
with --allow-shutdown; a minute passes first, in which it can be called off."""
import subprocess
import sys
import threading

DELAY = 60


def command(platform=sys.platform):
    if platform == "win32":
        return ["shutdown", "/s", "/t", "0"]
    if platform == "darwin":
        return ["osascript", "-e", 'tell application "System Events" to shut down']
    return ["systemctl", "poweroff"]


class Power:
    def __init__(self, allowed=False, run=None, delay=DELAY):
        self.allowed, self.delay = allowed, delay
        self.run = run or (lambda args: subprocess.run(args, capture_output=True, text=True, timeout=30))
        self.timer = None
        self.error = ""

    def info(self):
        return {"allowed": self.allowed, "waiting": self.timer is not None, "error": self.error}

    def shut_down(self):
        if not self.allowed:
            return {"ok": False, "error": "Start the launcher with --allow-shutdown first."}
        if self.timer is None:
            self.error = ""
            self.timer = threading.Timer(self.delay, self._now)
            self.timer.daemon = True
            self.timer.start()
        return {"ok": True, "seconds": self.delay, "error": ""}

    def cancel(self):
        timer, self.timer = self.timer, None
        if timer:
            timer.cancel()
        return {"ok": True, "error": ""}

    def _now(self):
        if self.timer is None:
            return
        self.timer = None
        try:
            result = self.run(command())
            if result.returncode:
                self.error = (result.stderr or "").strip()[:200] or "The computer refused to shut down."
        except (OSError, subprocess.SubprocessError) as exc:
            self.error = str(exc)[:200]
