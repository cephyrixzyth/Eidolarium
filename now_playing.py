"""What this computer is playing, for the studio's Now playing panel.

The launcher asks the operating system, never the music service: on Windows the
system media controls (the same place the volume flyout and media keys read),
or the window title of one named app; on Linux the MPRIS players through
playerctl; on macOS the Music and Spotify apps. Nothing is sent anywhere.

A reader starts when the studio asks and stops by itself a few seconds after
the studio stops asking.
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import time

IDLE_SECONDS = 10.0
POLL_SECONDS = 1.5
FIELDS = ("title", "artist", "album", "app")
MAX_TEXT = 300

# Windows PowerShell 5.1, part of Windows, can call the media controls without
# any extra module. It prints one JSON line per poll. The app name arrives in
# an environment variable, so it is never read as code.
WINDOWS_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$app = $env:EIDOLARIUM_NOW_PLAYING_APP
function Say($o) { [Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject $o)); [Console]::Out.Flush() }
if (-not $app) {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(5000); $t.Result }
    $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $mediaType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
    $manager = Await ($managerType::RequestAsync()) $managerType
  } catch { Say @{ error = 'The Windows media controls did not answer: ' + $_.Exception.Message }; exit }
}
while ($true) {
  try {
    if ($app) {
      $p = Get-Process -Name $app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | Select-Object -First 1
      if ($p) { Say @{ window = $p.MainWindowTitle; app = $p.ProcessName; playing = $true } } else { Say @{ playing = $false } }
    } else {
      $s = $manager.GetCurrentSession()
      if ($s) {
        $m = Await ($s.TryGetMediaPropertiesAsync()) $mediaType
        $t = $s.GetTimelineProperties()
        $on = $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
        $length = ($t.EndTime - $t.StartTime).TotalSeconds
        # Players report their place now and then; it has moved on since.
        $at = if ($length -gt 0) { ($t.Position - $t.StartTime).TotalSeconds + $(if ($on) { ([DateTimeOffset]::Now - $t.LastUpdatedTime).TotalSeconds } else { 0 }) } else { $null }
        Say @{ position = $at; duration = $length; title = $m.Title; artist = $m.Artist; album = $m.AlbumTitle; app = $s.SourceAppUserModelId; playing = $on }
      } else { Say @{ playing = $false } }
    }
  } catch { Say @{ error = $_.Exception.Message } }
  Start-Sleep -Milliseconds 1500
}
"""

MAC_SCRIPT = """
on ask(appName)
  if application appName is running then
    using terms from application "Music"
      tell application appName
        if player state is playing then return (name of current track) & linefeed & (artist of current track) & linefeed & (album of current track) & linefeed & appName & linefeed & (player position as text) & linefeed & (duration of current track as text)
      end tell
    end using terms from
  end if
  return ""
end ask
set found to ask("Music")
if found is "" then set found to ask("Spotify")
return found
"""


def clean(raw):
    """One reader line → the fields the studio needs, or an error."""
    if not isinstance(raw, dict):
        return {"playing": False}
    if raw.get("error"):
        return {"playing": False, "error": str(raw["error"])[:MAX_TEXT]}
    out = {"playing": bool(raw.get("playing"))}
    for key in FIELDS + ("window",):
        value = raw.get(key)
        if isinstance(value, str) and value.strip():
            out[key] = "".join(ch if ch.isprintable() else " " for ch in value).strip()[:MAX_TEXT]
    for key in ("position", "duration"):
        value = raw.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value < 360000:
            out[key] = round(float(value), 3)
    return out


def number(text, scale=1.0):
    """Seconds from a player's text (macOS may write a decimal comma), or None."""
    try:
        return float(text.replace(",", ".")) * scale
    except ValueError:
        return None


def read_playerctl(run=subprocess.run):
    """The first MPRIS player that is playing, or else one that is paused."""
    command = ["playerctl", "--all-players", "metadata", "--format",
               "{{status}}\t{{title}}\t{{artist}}\t{{album}}\t{{playerName}}\t{{position}}\t{{mpris:length}}"]
    done = run(command, capture_output=True, text=True, timeout=5)
    best = {"playing": False}
    for line in done.stdout.splitlines():
        parts = (line.split("\t") + [""] * 7)[:7]
        item = {"playing": parts[0] == "Playing", "title": parts[1], "artist": parts[2], "album": parts[3], "app": parts[4],
                "position": number(parts[5], 1e-6), "duration": number(parts[6], 1e-6)}
        if item["playing"]:
            return item
        if item["title"] and "title" not in best:
            best = item
    return best


def read_mac(run=subprocess.run):
    done = run(["osascript", "-e", MAC_SCRIPT], capture_output=True, text=True, timeout=5)
    if done.returncode:
        return {"error": "macOS did not allow reading the player: " + done.stderr.strip()}
    parts = (done.stdout.rstrip("\n").split("\n") + [""] * 6)[:6]
    # Music gives the length in seconds, Spotify in milliseconds.
    return {"playing": bool(parts[0]), "title": parts[0], "artist": parts[1], "album": parts[2], "app": parts[3],
            "position": number(parts[4]), "duration": number(parts[5], 0.001 if parts[3] == "Spotify" else 1.0)}


class NowPlaying:
    """The newest reading, kept fresh while somebody asks for it."""

    def __init__(self, platform=sys.platform, which=shutil.which, popen=subprocess.Popen,
                 reader=None, idle=IDLE_SECONDS, poll=POLL_SECONDS):
        self.platform = platform
        self.which = which
        self.popen = popen
        self.reader = reader
        self.idle = idle
        self.poll = poll
        self.lock = threading.Lock()
        self.key = None
        self.asked = 0.0
        self.latest = {"playing": False}
        self.read_at = 0.0
        self.process = None
        self.closed = False

    def unsupported(self, app):
        if self.reader:
            return ""
        if self.platform.startswith("win"):
            return ""
        if app:
            return "Window titles can be read on Windows only."
        if self.platform == "darwin":
            return ""
        if not self.which("playerctl"):
            return "Install playerctl on this computer to read its media players."
        return ""

    def get(self, app=""):
        """The latest reading for the system player, or for one app's window."""
        app = "".join(ch for ch in str(app) if ch.isalnum() or ch in " ._-")[:64].strip()
        if app.lower().endswith(".exe"):
            app = app[:-4]
        problem = self.unsupported(app)
        if problem:
            return {"playing": False, "error": problem}
        with self.lock:
            self.asked = time.monotonic()
            if self.key != app and not self.closed:
                self.stop_process()
                self.key = app
                self.latest = {"playing": False}
                threading.Thread(target=self.follow, args=(app,), daemon=True).start()
            out = dict(self.latest)
            if "position" in out:
                # How long ago the player was at that place.
                out["age"] = round(time.monotonic() - self.read_at, 3)
            return out

    def wanted(self, app):
        return not self.closed and self.key == app and time.monotonic() - self.asked < self.idle

    def set(self, app, raw):
        with self.lock:
            if self.key == app:
                self.latest = clean(raw)
                self.read_at = time.monotonic()

    def follow(self, app):
        try:
            if self.reader or not self.platform.startswith("win"):
                read = self.reader or (read_mac if self.platform == "darwin" else read_playerctl)
                while self.wanted(app):
                    try:
                        self.set(app, read())
                    except (OSError, subprocess.SubprocessError) as exc:
                        self.set(app, {"error": str(exc)})
                    time.sleep(self.poll)
            else:
                self.follow_windows(app)
        finally:
            with self.lock:
                if self.key == app:
                    self.key = None

    def follow_windows(self, app):
        try:
            process = self.popen(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                env=dict(os.environ, EIDOLARIUM_NOW_PLAYING_APP=app),
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except OSError as exc:
            self.set(app, {"error": "Could not start Windows PowerShell: " + str(exc)})
            # Hold the message for a while instead of trying again on every request.
            while self.wanted(app):
                time.sleep(self.poll)
            return
        with self.lock:
            if self.key != app:
                process.kill()
                return
            self.process = process
        try:
            for line in process.stdout:
                if not self.wanted(app):
                    break
                try:
                    self.set(app, json.loads(line.decode("utf-8", "replace")))
                except ValueError:
                    continue
        finally:
            process.kill()
            process.wait()

    def stop_process(self):
        if self.process and self.process.poll() is None:
            self.process.kill()
        self.process = None

    def close(self):
        with self.lock:
            self.closed = True
            self.stop_process()
