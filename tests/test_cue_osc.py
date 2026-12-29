"""Cue OSC sends through the launcher (Hub.send_cue_osc). Run with  python3 -m unittest tests/test_cue_osc.py"""
import pathlib
import socket
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import bridge  # noqa: E402


class CueOscTest(unittest.TestCase):
    def test_sends_typed_arguments_to_the_cue_target(self):
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        rx.bind(("127.0.0.1", 0))
        rx.settimeout(2)
        self.addCleanup(rx.close)
        port = rx.getsockname()[1]
        result = hub.send_cue_osc({"address": "/qlab/go", "args": [1, {"float": 0.5}, "intro", True, {"x": 1}], "host": "127.0.0.1", "port": port})
        self.assertEqual(result, {"ok": True, "error": ""})
        data, _ = rx.recvfrom(1024)
        self.assertEqual(data, bridge.osc_message("/qlab/go", 1, 0.5, "intro", 1))
        # The monitor in the studio is told once.
        told = hub.sent(0)
        self.assertEqual([(m["address"], m["args"], m["to"]) for m in told["sent"]], [("/qlab/go", ["1", "0.5", "intro", "1"], "127.0.0.1:%d" % port)])
        self.assertEqual(hub.sent(told["last"]), {"last": 1, "sent": []})

    def test_refuses_bad_addresses_and_missing_targets(self):
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        self.assertFalse(hub.send_cue_osc({"address": "/a b", "host": "127.0.0.1", "port": 9})["ok"])
        self.assertFalse(hub.send_cue_osc({"address": "no-slash", "host": "127.0.0.1", "port": 9})["ok"])
        missing = hub.send_cue_osc({"address": "/go"})
        self.assertFalse(missing["ok"])
        self.assertIn("Send OSC feedback to", missing["error"])
        self.assertFalse(hub.send_cue_osc("nope")["ok"])

    def test_songs_and_stage_messages_arrive_as_commands(self):
        def command(address, *args):
            return bridge.osc_to_command(address, list(args))
        self.assertEqual(command("/eidolarium/song/2", 1), {"type": "song", "index": 1})
        self.assertIsNone(command("/eidolarium/song/2", 0))
        self.assertIsNone(command("/eidolarium/song/0", 1))
        self.assertEqual(command("/eidolarium/song/next", 1), {"type": "action", "id": "nextSong"})
        self.assertIsNone(command("/eidolarium/song/sideways", 1))
        self.assertEqual(command("/eidolarium/stage", "Two minutes"), {"type": "stage", "text": "Two minutes"})
        self.assertEqual(command("/eidolarium/timer", "Talk +1:00"), {"type": "timer", "text": "Talk +1:00"})
        self.assertEqual(command("/eidolarium/timer/start", 1), {"type": "timer", "text": "start"})
        self.assertIsNone(command("/eidolarium/timer", " "))


if __name__ == "__main__":
    unittest.main()
