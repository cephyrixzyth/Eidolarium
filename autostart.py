"""Running an installation: the show opened at start, a kiosk browser that is
started again when it closes, and starting by itself when someone signs in to
this computer. Standard library only."""
import os
import pathlib
import plistlib
import shlex
import shutil
import subprocess
import sys
import threading
import time

NAME = "Eidolarium"
LABEL = "app.eidolarium.studio"
MAX_SHOW = 2 << 30
BROWSERS = {
    "win32": (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe", r"Chromium\Application\chrome.exe"),
    "darwin": ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium"),
}
COMMANDS = ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge")


def find_browser(platform=sys.platform, env=os.environ, which=shutil.which, exists=os.path.isfile):
    """A Chromium browser on this computer, or None."""
    if env.get("EIDOLARIUM_BROWSER"):
        return env["EIDOLARIUM_BROWSER"]
    if platform == "win32":
        roots = [env[v] for v in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData") if env.get(v)]
        for tail in BROWSERS["win32"]:
            for root in roots:
                if exists(root + "\\" + tail):
                    return root + "\\" + tail
        return None
    for path in BROWSERS.get(platform, ()):
        if exists(path):
            return path
    return next((found for found in map(which, COMMANDS) if found), None)


def kiosk_command(browser, url, profile):
    """Full screen, with sound and no first-run pages, in a profile of its own."""
    return [browser, "--kiosk", "--user-data-dir=" + str(profile), "--autoplay-policy=no-user-gesture-required", "--no-first-run",
            "--no-default-browser-check", "--disable-session-crashed-bubble", "--disable-features=Translate", "--noerrdialogs", url]


def start_url(base, show, kiosk):
    query = (["show=boot", "cue=1", "play=1"] if show else []) + (["exhibit=1"] if kiosk else [])
    return base + ("?" + "&".join(query) if query else "")


class Kiosk:
    """Keeps a full-screen browser open until stop()."""

    def __init__(self, command, log=print, run=subprocess.Popen, pause=3.0):
        self.command, self.log, self.run, self.pause = command, log, run, pause
        self.over, self.process = threading.Event(), None
        self.thread = threading.Thread(target=self._loop, daemon=True)

    def start(self):
        self.thread.start()

    def _loop(self):
        pause = self.pause
        while not self.over.is_set():
            began = time.monotonic()
            try:
                self.process = self.run(self.command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except OSError as e:
                return self.log("The kiosk browser could not be started (%s)." % e)
            self.process.wait()
            if self.over.is_set():
                return
            # A browser that keeps closing at once is tried less and less often.
            pause = self.pause if time.monotonic() - began > 30 else min(60, pause * 2)
            self.log("The kiosk browser closed. Opening it again in %d seconds." % pause)
            self.over.wait(pause)

    def stop(self):
        self.over.set()
        if self.process and self.process.poll() is None:
            self.process.terminate()


def app_command(browser, url, profile):
    """A window of its own without tabs, in a profile that keeps the shows."""
    return [browser, "--app=" + url, "--user-data-dir=" + str(profile), "--autoplay-policy=no-user-gesture-required", "--no-first-run",
            "--no-default-browser-check", "--disable-background-mode", "--window-size=1600,1000"]


class AppWindow:
    """Opens the studio's window and calls done() when it and its output windows are closed."""

    def __init__(self, command, pages, done, log=print, run=subprocess.Popen, opened=False, quick=8.0, grace=20.0, step=0.5):
        self.command, self.pages, self.done, self.log, self.run = command, pages, done, log, run
        self.opened, self.quick, self.grace, self.step = opened, quick, grace, step
        self.thread = threading.Thread(target=self._loop, daemon=True)

    def start(self):
        self.thread.start()

    def _loop(self):
        if not self.opened:
            began = time.monotonic()
            try:
                self.run(self.command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).wait()
            except OSError as e:
                self.log("The window could not be opened (%s)." % e)
                return self.done()
            if time.monotonic() - began > self.quick:
                return self.done()
        # The window went to a browser that was already running, or it was open
        # before a restart: stop once no studio page has been there for a while.
        last = time.monotonic()
        while time.monotonic() - last < self.grace:
            if self.pages() > 0:
                last = time.monotonic()
            time.sleep(self.step)
        self.done()


def entry_path(platform=sys.platform, home=None, env=os.environ):
    home = pathlib.Path(home or pathlib.Path.home())
    if platform == "win32":
        base = pathlib.Path(env["AppData"]) if env.get("AppData") else home / "AppData" / "Roaming"
        return base / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / (NAME + ".cmd")
    if platform == "darwin":
        return home / "Library" / "LaunchAgents" / (LABEL + ".plist")
    return pathlib.Path(env.get("XDG_CONFIG_HOME") or home / ".config") / "autostart" / "eidolarium.desktop"


def _desktop_word(word):
    # The desktop entry rules: quoted, with these escaped twice, and % doubled.
    for ch in "\\\"`$":
        word = word.replace(ch, "\\" + ch)
    return '"' + word.replace("\\", "\\\\").replace("%", "%%") + '"'


def entry_text(command, folder, platform=sys.platform):
    """The start-up entry for a command, as bytes."""
    if any("\n" in word or "\r" in word for word in command):
        raise ValueError("a path has a line break in it")
    if platform == "win32":
        line = subprocess.list2cmdline(command).replace("%", "%%")
        return ('@echo off\r\nchcp 65001 >nul\r\ncd /d "%s"\r\nstart "%s" /min %s\r\n' % (str(folder).replace("%", "%%"), NAME, line)).encode("utf-8")
    if platform == "darwin":
        return plistlib.dumps({"Label": LABEL, "ProgramArguments": command, "WorkingDirectory": str(folder), "RunAtLoad": True})
    return ("[Desktop Entry]\nType=Application\nName=%s\nPath=%s\nExec=%s\nX-GNOME-Autostart-enabled=true\n"
            % (NAME, str(folder).replace("\\", "\\\\"), " ".join(map(_desktop_word, command)))).encode("utf-8")


def install(command, folder, path=None):
    path = pathlib.Path(path or entry_path())
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(entry_text(command, folder))
    return path


def remove(path=None):
    """The removed entry's path, or None when there was none."""
    path = pathlib.Path(path or entry_path())
    try:
        path.unlink()
    except FileNotFoundError:
        return None
    return path


# The entry starts in the studio's own folder, not where these were typed.
PATH_OPTIONS = ("--show", "--accounts-db", "--tls-cert", "--tls-key", "--tls-dir", "--log", "--check-player")


def rerun_command(argv, script):
    """This launch, without the switches that only write or remove the entry."""
    whole = lambda value: str(pathlib.Path(value).expanduser().resolve()) if value else value
    keep, words = [], iter(argv)
    for word in words:
        if word in ("--start-at-login", "--no-start-at-login"):
            continue
        option, equals, value = word.partition("=")
        if word in PATH_OPTIONS:
            keep += [word, whole(next(words, ""))]
        elif equals and option in PATH_OPTIONS:
            keep.append(option + "=" + whole(value))
        else:
            keep.append(word)
    return [sys.executable, str(script), *keep]


def shown(command):
    return subprocess.list2cmdline(command) if sys.platform == "win32" else shlex.join(command)
