import base64
import contextlib
import io
import json
import time
import types
import unittest

import bridge
from now_playing import Covers, NowPlaying, clean, fetch_cover, read_mac, read_players


def wait(check, seconds=3):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.01)
    return False


class FakeProcess:
    def __init__(self, lines):
        self.stdout = io.BytesIO(b"".join(lines))
        self.killed = False

    def poll(self):
        return 0 if self.killed else None

    def kill(self):
        self.killed = True

    def wait(self):
        return 0


def players(**about):
    """Stands in for the desktop session, with these media players."""
    def call(name, _path, _interface, member, *_args):
        if member == "ListNames":
            return [["org.freedesktop.DBus", *("org.mpris.MediaPlayer2." + n for n in about)]]
        if about[name.split(".")[3]] is None:
            raise OSError("gone")
        return [about[name.split(".")[3]]]
    return lambda: contextlib.nullcontext(types.SimpleNamespace(call=call))


class NowPlayingTest(unittest.TestCase):
    def test_linux_prefers_the_player_that_plays(self):
        old = {"PlaybackStatus": "Paused", "Metadata": {"xesam:title": "Old", "xesam:artist": ["A"]}}
        new = {"PlaybackStatus": "Playing", "Position": 61500000,
               "Metadata": {"xesam:title": "New", "xesam:artist": ["B", "C"], "xesam:album": "Album", "mpris:length": 240000000}}
        got = clean(read_players(players(broken=None, chromium=old, spotify=new)))
        self.assertEqual((got["title"], got["artist"], got["app"], got["playing"]), ("New", "B, C", "spotify", True))
        self.assertEqual((got["position"], got["duration"]), (61.5, 240.0))
        self.assertEqual(read_players(players(chromium=old))["title"], "Old")
        self.assertEqual(read_players(players()), {"playing": False})
        odd = {"PlaybackStatus": 3, "Metadata": {"xesam:title": 4, "xesam:artist": "One"}}
        self.assertEqual(clean(read_players(players(vlc=odd)))["playing"], False)

    def test_mac(self):
        run = lambda *a, **k: types.SimpleNamespace(stdout="Song\nBand\nAlbum\nSpotify\n", stderr="", returncode=0)
        self.assertEqual(read_mac(run)["artist"], "Band")
        run = lambda *a, **k: types.SimpleNamespace(stdout="\n", stderr="", returncode=0)
        self.assertFalse(read_mac(run)["playing"])

    def test_place_in_the_song(self):
        run = lambda *a, **k: types.SimpleNamespace(stdout="Song\nBand\nAlbum\nSpotify\n12,5\n200000\n", stderr="", returncode=0)
        got = clean(read_mac(run))
        self.assertEqual((got["position"], got["duration"]), (12.5, 200.0))
        self.assertNotIn("position", clean({"playing": True, "title": "A", "position": float("nan"), "duration": True}))
        now = NowPlaying(reader=lambda: {"playing": True, "title": "A", "position": 5}, idle=5, poll=5)
        now.get()
        self.assertTrue(wait(lambda: "position" in now.get()))
        time.sleep(0.1)
        self.assertGreaterEqual(now.get()["age"], 0.1)
        now.close()

    def test_clean(self):
        got = clean({"playing": True, "title": " A\nB ", "artist": 5, "album": "x" * 900})
        self.assertEqual(got["title"], "A B")
        self.assertNotIn("artist", got)
        self.assertEqual(len(got["album"]), 300)
        self.assertEqual(clean([]), {"playing": False})

    def test_reads_while_asked_and_then_stops(self):
        calls = []
        def reader():
            calls.append(1)
            return {"playing": True, "title": "T%d" % len(calls)}
        now = NowPlaying(reader=reader, idle=0.15, poll=0.01)
        now.get()
        self.assertTrue(wait(lambda: now.get().get("title")))
        time.sleep(0.4)
        count = len(calls)
        time.sleep(0.1)
        self.assertEqual(len(calls), count, "stops when nobody asks")
        now.get()
        self.assertTrue(wait(lambda: len(calls) > count), "starts again")
        now.close()

    def test_windows_lines_and_app_name(self):
        seen = {}
        lines = [b"noise\n", json.dumps({"window": "A - B", "app": "vlc", "playing": True}).encode() + b"\n"]
        process = FakeProcess(lines)
        def popen(command, **kwargs):
            seen["command"], seen["env"] = command, kwargs["env"]
            return process
        now = NowPlaying(platform="win32", popen=popen)
        now.get("vlc.exe; $(calc)")
        self.assertTrue(wait(lambda: process.killed))
        self.assertEqual(seen["env"]["EIDOLARIUM_NOW_PLAYING_APP"], "vlc.exe calc")
        self.assertNotIn("calc", " ".join(seen["command"]))
        process = FakeProcess(lines)
        now.get("VLC.exe")
        self.assertTrue(wait(lambda: seen["env"]["EIDOLARIUM_NOW_PLAYING_APP"] == "VLC"))

    def test_covers(self):
        covers = Covers(keep=2)
        jpeg = b"\xff\xd8\xff" + b"x" * 20
        name = covers.put(jpeg)
        self.assertEqual(covers.get(name), ("image/jpeg", jpeg))
        self.assertEqual(covers.put(b"<svg onload=alert(1)>"), "", "only plain pictures are passed on")
        self.assertEqual(covers.put(b"\xff\xd8\xff" + bytes(5 << 20)), "")
        covers.put(b"GIF89a")
        covers.put(b"\x89PNG\r\n\x1a\n")
        self.assertIsNone(covers.get(name), "old covers are let go")
        self.assertEqual(fetch_cover("https://example.com/image/a"), b"")
        self.assertEqual(fetch_cover("file://elsewhere/etc/hosts"), b"")

    def test_a_player_on_linux_names_its_cover(self):
        asked = []
        def fetch(address):
            asked.append(address)
            return b"\xff\xd8\xff1"
        connect = players(spotify={"PlaybackStatus": "Playing", "Metadata": {"xesam:title": "New", "mpris:artUrl": "file:///tmp/a.jpg"}})
        now = NowPlaying(reader=lambda: read_players(connect), poll=0.01, fetch=fetch)
        self.addCleanup(now.close)
        now.get()
        self.assertTrue(wait(lambda: now.get().get("cover")))
        self.assertEqual(now.covers.get(now.get()["cover"])[0], "image/jpeg")
        time.sleep(0.05)
        self.assertEqual(asked, ["file:///tmp/a.jpg"], "each cover is read once")

    def test_windows_sends_the_cover_before_the_title(self):
        say = lambda **o: json.dumps(o).encode() + b"\n"
        picture = base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()
        lines = [say(cover=picture, coverTitle="A"), say(title="A", playing=True), say(cover="!", coverTitle="B"), say(title="B", playing=True)]
        seen = []
        now = NowPlaying(platform="win32", popen=lambda *a, **k: FakeProcess(lines))
        self.addCleanup(now.close)
        put = now.set
        def keep(app, raw):
            put(app, raw)
            seen.append(dict(now.latest))
        now.set = keep
        now.get()
        self.assertTrue(wait(lambda: len(seen) >= 4))
        self.assertEqual(now.covers.get(seen[1]["cover"])[0], "image/png")
        self.assertEqual(seen[1]["title"], "A")
        self.assertNotIn("cover", seen[3], "a track does not keep the cover of the one before")

    def test_unsupported(self):
        now = NowPlaying(platform="linux", buses=lambda: [])
        self.assertIn("desktop session", now.get()["error"])
        self.assertIn("Windows only", now.get("vlc")["error"])

    def test_commands_and_feedback(self):
        got = bridge.osc_to_command("/eidolarium/track", ["Roygbiv", "BoC"])
        self.assertEqual(got, {"type": "track", "title": "Roygbiv", "artist": "BoC", "album": ""})
        self.assertIsNone(bridge.osc_to_command("/eidolarium/track", [3.0]))
        self.assertIsNone(bridge.clean_command({"type": "track", "title": " "}))
        self.assertIsNone(bridge.clean_command({"type": "track", "title": "x" * 301}))
        track = {"title": "T", "artist": "A", "album": ""}
        out = bridge.state_messages({"track": track}, {})
        self.assertEqual(list(bridge.osc_parse(out[0]))[0][0], "/eidolarium/track")
        self.assertEqual(bridge.state_messages({"track": dict(track)}, {"track": track}), [])


if __name__ == "__main__":
    unittest.main()
