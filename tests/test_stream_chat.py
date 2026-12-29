"""The chat of a stream: what is read from Twitch and YouTube, and what it may do."""
import http.server
import json
import pathlib
import socket
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import guests  # noqa: E402
import stream_chat  # noqa: E402
from stream_chat import StreamChat, channel_name, chosen, irc_line, twitch_message, video_id, youtube_message  # noqa: E402


def said(text, who="7", name="Ana", ident="m1", more=""):
    return "@badges=;color=#FF0000;display-name=%s;id=%s;mod=0;subscriber=0;user-id=%s%s :%s!a@b PRIVMSG #dome :%s" % (name, ident, who, more, name.lower(), text)


class Reading(unittest.TestCase):
    def test_channels_and_videos(self):
        for text in ("Dome_1", "https://www.twitch.tv/Dome_1", "twitch.tv/dome_1/", "#dome_1", " @dome_1 "):
            self.assertEqual(channel_name(text), "dome_1")
        for text in ("a b", "x", "dome\r\nJOIN #other", "https://example.com/dome"):
            self.assertEqual(channel_name(text), "")
        for text in ("abcdefghi_1", "https://www.youtube.com/watch?v=abcdefghi_1&t=3", "youtu.be/abcdefghi_1?si=x", "https://youtube.com/live/abcdefghi_1", "https://studio.youtube.com/video/abcdefghi_1/livestreaming"):
            self.assertEqual(video_id(text), "abcdefghi_1")
        for text in ("https://example.com/watch?v=abcdefghi_1", "short", "", None, "https://["):
            self.assertEqual(video_id(text), "")

    def test_lines_of_twitch(self):
        line = irc_line("@a=1\\s2\\:3\\\\;b= :nick!u@h PRIVMSG #dome :hello :) there")
        self.assertEqual(line, {"tags": {"a": "1 2;3\\", "b": ""}, "nick": "nick", "command": "PRIVMSG", "args": ["#dome", "hello :) there"]})
        self.assertEqual(irc_line("PING :tmi.twitch.tv"), {"tags": {}, "nick": "", "command": "PING", "args": ["tmi.twitch.tv"]})
        plain = twitch_message(irc_line(said("hi")))
        self.assertEqual((plain["name"], plain["text"], plain["who"], plain["crew"], plain["member"]), ("Ana", "hi", "7", False, False))
        self.assertNotIn("what", plain)
        self.assertEqual(twitch_message(irc_line(said("\x01ACTION waves\x01")))["text"], "waves")
        self.assertEqual(twitch_message(irc_line(said("Cheer100", more=";bits=100")))["amount"], 100)
        self.assertEqual(twitch_message(irc_line(said("blue", more=";custom-reward-id=ab-1")))["reward"], "ab-1")
        self.assertTrue(twitch_message(irc_line(said("hi").replace("badges=", "badges=broadcaster/1")))["crew"])
        raid = twitch_message(irc_line("@msg-id=raid;display-name=Bo;user-id=9;msg-param-viewerCount=42 :tmi.twitch.tv USERNOTICE #dome"))
        self.assertEqual((raid["what"], raid["amount"], raid["name"]), ("raid", 42, "Bo"))
        self.assertIsNone(twitch_message(irc_line("@msg-id=unraid :tmi.twitch.tv USERNOTICE #dome")))
        self.assertIsNone(twitch_message(irc_line(":x JOIN #dome")))

    def test_messages_of_youtube(self):
        who = {"channelId": "UC1", "displayName": "Bo", "isChatOwner": True}
        self.assertEqual(youtube_message({"id": "a", "snippet": {"type": "textMessageEvent", "displayMessage": "hi"}, "authorDetails": who})["text"], "hi")
        paid = youtube_message({"id": "b", "snippet": {"type": "superChatEvent", "superChatDetails": {"amountMicros": "5500000", "amountDisplayString": "€5.50", "userComment": "go"}}, "authorDetails": who})
        self.assertEqual((paid["what"], paid["amount"], paid["money"], paid["text"]), ("money", 5.5, "€5.50", "go"))
        self.assertEqual(youtube_message({"snippet": {"type": "membershipGiftingEvent", "membershipGiftingDetails": {"giftMembershipsCount": 5}}})["amount"], 5)
        self.assertIsNone(youtube_message({"snippet": {"type": "chatEndedEvent"}}))

    def test_votes_in_words(self):
        options = ["Sea", "Fire  dance", "3"]
        for text, want in (("1", 0), ("!2", 1), ("!vote 2", 1), ("fire dance", 1), ("SEA", 0), ("4", None), ("0", None), ("12", None), ("the sea", None), ("\u00b2", None)):
            self.assertEqual(chosen(text, options), want, text)


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.guests = guests.Guests(pathlib.Path(tmp.name) / "guests")

    def until(self, test):
        end = time.monotonic() + 10
        while not test():
            self.assertLess(time.monotonic(), end, "waited too long")
            time.sleep(0.01)


class TakingPart(Case):
    def setUp(self):
        super().setUp()
        self.chat = StreamChat(self.guests, tls=False)

    def say(self, text, who="7", ident="m1", **more):
        self.chat.take({"id": ident, "from": "twitch", "who": who, "name": "Ana", "text": text, "color": "", "crew": False, "member": False, **more})

    def test_votes_count_once_for_each_person_and_past_the_address_limit(self):
        self.guests.options["perAddress"] = 1
        self.guests.ask({"do": "open", "question": "?", "options": ["Sea", "Fire"]})
        for n in range(5):
            self.say("2", who=str(n))
        self.say("1", who="0")
        self.assertEqual(self.guests.poll["counts"], [1, 4])
        self.chat.options["vote"] = False
        self.say("1", who="99")
        self.assertEqual(self.guests.poll["counts"], [1, 4])

    def test_say_waits_or_goes_straight_and_can_be_taken_back(self):
        self.say("!say off")
        self.assertEqual(self.guests.items, [])
        self.chat.options["say"] = "ask"
        self.say("!say Hello\u202e dome")
        self.say("!say again")          # too soon
        self.assertEqual([(i["text"], i["name"], i["ok"], i["kind"]) for i in self.guests.items], [("Hello dome", "Ana", False, "message")])
        self.chat.options.update(say="show", songs=True)
        self.say("!SAY There", who="8", ident="m2")
        self.say("!song Blue Monday", who="9", ident="m3")
        self.assertEqual([(i["text"], i["ok"], i["kind"]) for i in self.guests.items[1:]], [("There", True, "message"), ("Blue Monday", False, "song")])
        self.chat.remove("twitch", ident="m2")
        self.assertEqual([i["text"] for i in self.guests.items], ["Hello dome", "Blue Monday"])
        self.assertEqual(self.chat.event(0)["gone"], ["tm2"])
        self.chat.remove("youtube")
        self.assertEqual(len(self.guests.items), 2)
        self.chat.remove("twitch", who="9")
        self.chat.remove("twitch")
        self.assertEqual((self.guests.items, list(self.chat.messages)), ([], []))

    def test_reports_only_what_is_new(self):
        for n in range(100):
            self.say(str(n), ident=str(n))
        event = self.chat.event(0)
        self.assertEqual((len(event["messages"]), event["messages"][-1]["text"]), (stream_chat.MOST_AT_ONCE, "99"))
        self.assertLess(event["messages"][-1]["age"], 5)
        self.assertEqual(self.chat.event(self.chat.version)["messages"], [])


class OnTwitch(Case):
    def test_reads_answers_and_comes_back(self):
        door = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(door.close)
        got = []

        def serve():
            for _ in range(2):
                conn, _ = door.accept()
                with conn, conn.makefile("rb") as f:
                    got.append([f.readline().decode().strip() for _ in range(4)])
                    conn.sendall(b"@emote-only=0;room-id=1 :tmi.twitch.tv ROOMSTATE #dome\r\nPING :x")
                    time.sleep(0.05)        # A line may arrive in two parts.
                    conn.sendall(b"yz\r\n" + said("grüße").encode() + b"\r\n")
                    got.append(f.readline().decode().strip())
                    if len(got) == 4:
                        conn.sendall(b"@target-msg-id=m1 :tmi.twitch.tv CLEARMSG #dome :x\r\n")
                        f.readline()        # until the other side leaves

        threading.Thread(target=serve, daemon=True).start()
        chat = StreamChat(self.guests, twitch=door.getsockname(), tls=False)
        self.addCleanup(chat.close)
        chat.configure({"enabled": True, "twitch": "https://twitch.tv/Dome"})
        self.until(lambda: chat.messages)
        self.assertEqual(chat.messages[0]["text"], "grüße")
        self.until(lambda: len(got) == 4 and not chat.messages)
        self.assertEqual(got[0][3], "JOIN #dome")
        self.assertTrue(got[0][2].startswith("NICK justinfan"))
        self.assertEqual(got[1], "PONG :xyz")
        self.assertEqual(chat.info()["twitch"], {"state": "connected", "error": ""})
        chat.configure({"enabled": False, "twitch": "dome"})
        self.assertEqual(chat.info()["twitch"]["state"], "off")
        self.assertFalse(chat.on)

    def test_says_when_a_name_is_wrong(self):
        chat = StreamChat(self.guests, tls=False)
        chat.configure({"enabled": True, "twitch": "not a channel", "youtube": "nothing"})
        self.assertEqual((chat.info()["twitch"]["state"], chat.info()["youtube"]["state"], chat.on), ("error", "error", False))


class OnYouTube(Case):
    def test_reads_what_is_new_and_explains_refusals(self):
        asked, test = [], self
        self.refuse = False

        class Fake(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                parts = urllib.parse.urlsplit(self.path)
                query = dict(urllib.parse.parse_qsl(parts.query))
                asked.append((parts.path, query, self.headers.get("X-Goog-Api-Key")))
                text = lambda i, t: {"id": i, "snippet": {"type": "textMessageEvent", "textMessageDetails": {"messageText": t}}, "authorDetails": {"channelId": "UC1", "displayName": "Bo"}}
                status = 403 if test.refuse else 200
                if test.refuse:
                    data = {"error": {"errors": [{"reason": "quotaExceeded"}]}}
                elif parts.path.endswith("/videos"):
                    data = {"items": [{"liveStreamingDetails": {"activeLiveChatId": "chat1"}}]}
                elif "pageToken" not in query:
                    data = {"nextPageToken": "p1", "pollingIntervalMillis": 10, "items": [text("old", "before")]}
                else:
                    data = {"nextPageToken": "p2", "items": [text("new", "after")] if query["pageToken"] == "p1" else [{"snippet": {"type": "messageDeletedEvent", "messageDeletedDetails": {"deletedMessageId": "new"}}}]}
                body = json.dumps(data).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        chat = StreamChat(self.guests, youtube="http://127.0.0.1:%d" % server.server_port, tls=False)
        self.addCleanup(chat.close)
        chat.configure({"enabled": True, "youtube": "https://youtu.be/abcdefghi_1"})
        self.until(lambda: chat.info()["youtube"]["error"] == "Enter a YouTube API key.")
        seen = []
        take = chat.take
        chat.take = lambda m: (seen.append(m["text"]), take(m))
        cfg = {"enabled": True, "youtube": "https://youtu.be/abcdefghi_1", "key": "secret", "every": 2}
        chat.configure(cfg)
        self.until(lambda: seen)
        self.until(lambda: not chat.messages)
        self.assertEqual(seen, ["after"])
        self.assertTrue(all(k == "secret" and "key" not in q for _, q, k in asked))
        self.assertNotIn("secret", json.dumps(chat.info()))
        self.refuse = True
        chat.configure({**cfg, "key": "other"})
        self.until(lambda: "used up" in chat.info()["youtube"]["error"])


if __name__ == "__main__":
    unittest.main()
