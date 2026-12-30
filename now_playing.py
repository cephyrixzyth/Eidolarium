"""What this computer is playing, for the studio's Now playing panel.

The launcher asks the operating system, never the music service: on Windows the
system media controls (the same place the volume flyout and media keys read),
or the window title of one named app; on Linux the players that show themselves
on the desktop session (MPRIS); on macOS the Music and Spotify apps. Nothing is sent anywhere.

A reader starts when the studio asks and stops by itself a few seconds after
the studio stops asking.

Cover art comes from the same place. Only Spotify on Linux and macOS names its
covers by web address; those are fetched from Spotify's picture server, as the
player itself does.
"""
import base64
import hashlib
import http.client
import json
import os
import subprocess
import sys
import threading
import time
import urllib.parse

from session_bus import SessionBus, bus_addresses

PLAYER = "org.mpris.MediaPlayer2."
IDLE_SECONDS = 10.0
POLL_SECONDS = 1.5
FIELDS = ("title", "artist", "album", "app")
MAX_TEXT = 300
MAX_COVER = 4 << 20
COVER_HOST = "i.scdn.co"
PICTURES = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", "image/png"), (b"GIF8", "image/gif"), (b"BM", "image/bmp"))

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
    $pictureType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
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
        # Browsers and some players hand over the cover a moment after the title.
        $song = $m.Title + "`n" + $m.Artist
        if ($song -ne $coverOf) { $coverOf = $song; $coverTries = 0 }
        if ($coverTries -lt 6) {
          $coverTries++
          try {
            if ($m.Thumbnail) {
              $picture = Await ($m.Thumbnail.OpenReadAsync()) $pictureType
              if ($picture.Size -gt 0 -and $picture.Size -le 4194304) {
                $from = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($picture)
                $to = New-Object System.IO.MemoryStream
                $from.CopyTo($to)
                Say @{ cover = [Convert]::ToBase64String($to.ToArray()); coverTitle = $m.Title }
              }
              $picture.Dispose()
            }
          } catch { }
        }
        Say @{ position = $at; duration = $length; title = $m.Title; artist = $m.Artist; album = $m.AlbumTitle; app = $s.SourceAppUserModelId; playing = $on }
      } else { Say @{ playing = $false } }
    }
  } catch { Say @{ error = $_.Exception.Message } }
  Start-Sleep -Milliseconds 1500
}
"""

MAC_SCRIPT = """
on coverOf(appName)
  try
    if appName is "Spotify" then
      using terms from application "Spotify"
        tell application appName to return artwork url of current track
      end using terms from
    end if
  end try
  return ""
end coverOf
on ask(appName)
  if application appName is running then
    using terms from application "Music"
      tell application appName
        if player state is playing then return (name of current track) & linefeed & (artist of current track) & linefeed & (album of current track) & linefeed & appName & linefeed & (player position as text) & linefeed & (duration of current track as text) & linefeed & my coverOf(appName)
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


class Covers:
    """The last few cover pictures, named by what is in them. Shared by every
    place a cover can come from: the media player and Pioneer players."""

    def __init__(self, keep=8):
        self.keep = keep
        self.lock = threading.Lock()
        self.pictures = {}

    def put(self, data):
        """The picture's name, or "" when it is not a picture."""
        kind = next((kind for start, kind in PICTURES if data.startswith(start)), "")
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            kind = "image/webp"
        if not kind or len(data) > MAX_COVER:
            return ""
        name = hashlib.sha256(data).hexdigest()[:16]
        with self.lock:
            self.pictures.pop(name, None)
            self.pictures[name] = (kind, data)
            while len(self.pictures) > self.keep:
                del self.pictures[next(iter(self.pictures))]
        return name

    def get(self, name):
        with self.lock:
            return self.pictures.get(name)


def fetch_cover(address):
    """The picture at a player's cover address, or b"": a file on this computer, or Spotify's own server."""
    parts = urllib.parse.urlsplit(address)
    if parts.scheme == "file" and parts.netloc in ("", "localhost"):
        with open(urllib.parse.unquote(parts.path), "rb") as f:
            return f.read(MAX_COVER + 1)
    if parts.scheme in ("http", "https") and parts.netloc == COVER_HOST and parts.path.startswith("/image/"):
        c = http.client.HTTPSConnection(COVER_HOST, timeout=5)
        try:
            c.request("GET", parts.path)
            answer = c.getresponse()
            return answer.read(MAX_COVER + 1) if answer.status == 200 else b""
        finally:
            c.close()
    return b""


def number(text, scale=1.0):
    """Seconds from a player's text (macOS may write a decimal comma), or None."""
    try:
        return float(text.replace(",", ".")) * scale
    except ValueError:
        return None


def read_players(connect=SessionBus):
    """The first Linux player that is playing, or else one that is paused."""
    best = {"playing": False}
    with connect() as bus:
        names = bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames")[0]
        for name in sorted(n for n in names if n.startswith(PLAYER)):
            try:
                about = bus.call(name, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties", "GetAll", "org.mpris.MediaPlayer2.Player")[0]
            except OSError:
                continue  # Closed meanwhile, stuck, or not a full player.
            item = player_item(name, about)
            if item["playing"]:
                return item
            if item["title"] and "title" not in best:
                best = item
    return best


def player_item(name, about):
    """One player's properties as a reading."""
    about = about if isinstance(about, dict) else {}
    song = about.get("Metadata")
    song = song if isinstance(song, dict) else {}
    text = lambda v: v if isinstance(v, str) else ""
    seconds = lambda v: v * 1e-6 if isinstance(v, (int, float)) else None
    artist = song.get("xesam:artist")
    return {"playing": about.get("PlaybackStatus") == "Playing", "title": text(song.get("xesam:title")),
            "artist": ", ".join(a for a in artist if isinstance(a, str)) if isinstance(artist, list) else text(artist),
            "album": text(song.get("xesam:album")), "app": name[len(PLAYER):].split(".")[0],
            "position": seconds(about.get("Position")), "duration": seconds(song.get("mpris:length")), "coverUrl": text(song.get("mpris:artUrl")).strip()}


def read_mac(run=subprocess.run):
    done = run(["osascript", "-e", MAC_SCRIPT], capture_output=True, text=True, timeout=5)
    if done.returncode:
        return {"error": "macOS did not allow reading the player: " + done.stderr.strip()}
    parts = (done.stdout.rstrip("\n").split("\n") + [""] * 7)[:7]
    # Music gives the length in seconds, Spotify in milliseconds.
    return {"playing": bool(parts[0]), "title": parts[0], "artist": parts[1], "album": parts[2], "app": parts[3],
            "position": number(parts[4]), "duration": number(parts[5], 0.001 if parts[3] == "Spotify" else 1.0), "coverUrl": parts[6].strip()}


class NowPlaying:
    """The newest reading, kept fresh while somebody asks for it."""

    def __init__(self, platform=sys.platform, buses=bus_addresses, popen=subprocess.Popen,
                 reader=None, idle=IDLE_SECONDS, poll=POLL_SECONDS, covers=None, fetch=fetch_cover):
        self.platform = platform
        self.buses = buses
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
        self.covers = covers or Covers()
        self.fetch = fetch
        self.cover_from = ("", "")  # A cover's address and its name in covers.
        self.cover_for = ("", "")   # A title and the name of its cover, from Windows.

    def unsupported(self, app):
        if self.reader:
            return ""
        if self.platform.startswith("win"):
            return ""
        if app:
            return "Window titles can be read on Windows only."
        if self.platform == "darwin":
            return ""
        if not self.buses():
            return "The launcher does not run in a desktop session, so it cannot ask this computer's media players."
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

    def take_cover(self, raw):
        """The name of the cover that belongs to a reading, or ""."""
        address = raw.get("coverUrl")
        if isinstance(address, str) and address:
            if address != self.cover_from[0]:
                try:
                    name = self.covers.put(self.fetch(address))
                except (OSError, ValueError, http.client.HTTPException):
                    name = ""
                self.cover_from = (address, name)
            return self.cover_from[1]
        title = raw.get("title")
        return self.cover_for[1] if title and title == self.cover_for[0] else ""

    def set(self, app, raw):
        if isinstance(raw, dict) and isinstance(raw.get("cover"), str):
            # Windows sends the picture on a line of its own, just before the title.
            try:
                self.cover_for = (raw.get("coverTitle"), self.covers.put(base64.b64decode(raw["cover"], validate=True)))
            except ValueError:
                pass
            return
        cover = self.take_cover(raw) if isinstance(raw, dict) else ""
        with self.lock:
            if self.key == app:
                self.latest = clean(raw)
                if cover:
                    self.latest["cover"] = cover
                self.read_at = time.monotonic()

    def follow(self, app):
        try:
            if self.reader or not self.platform.startswith("win"):
                read = self.reader or (read_mac if self.platform == "darwin" else read_players)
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
