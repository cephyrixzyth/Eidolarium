"""AI on the bridge: rate limit, questions to the studio and the language model call."""
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import ai_bridge
import bridge


class BudgetTest(unittest.TestCase):
    def test_bursts_then_a_steady_rate(self):
        clock = [0.0]
        b = ai_bridge.Budget(rate=10, burst=3, at_once=2, now=lambda: clock[0])
        for _ in range(3):
            self.assertEqual(b.enter(), "")
            b.leave()
        self.assertIn("a second", b.enter())
        clock[0] += 0.1
        self.assertEqual(b.enter(), "")
        clock[0] += 1
        self.assertEqual(b.enter(), "")
        self.assertIn("waiting", b.enter())
        b.leave()
        self.assertEqual(b.enter(), "")


class AskTest(unittest.TestCase):
    def setUp(self):
        self.hub = bridge.Hub(4863)
        self.addCleanup(self.hub.close)

    def test_the_studio_answers(self):
        self.assertEqual(self.hub.ask({"kind": "diagnostics"})[1], 503)
        self.hub.open_studio()
        got = []
        t = threading.Thread(target=lambda: got.append(self.hub.ask({"kind": "diagnostics"}, timeout=5)))
        t.start()
        with self.hub.cond:
            self.hub.cond.wait_for(lambda: self.hub.commands, 5)
            question = self.hub.commands[-1][1]
        self.assertEqual((question["type"], question["question"]), ("ask", {"kind": "diagnostics"}))
        self.assertFalse(self.hub.set_answer(question["id"] + 1, {}))
        self.assertFalse(self.hub.set_answer(question["id"], "no"))
        self.assertTrue(self.hub.set_answer(question["id"], {"notices": []}))
        t.join(5)
        self.assertEqual(got, [({"notices": []}, 200)])
        self.assertEqual(self.hub.ask({"kind": "diagnostics"}, timeout=0.05)[1], 504)
        self.assertEqual((self.hub.answers, self.hub.ai_budget.open), ({}, 0))


class FakeModel(BaseHTTPRequestHandler):
    seen = []

    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeModel.seen.append((self.path, self.headers.get("Authorization"), body))
        status, reply = 200, {"choices": [{"message": {"content": "hello"}}]}
        if body["model"] == "missing":
            status, reply = 404, {"error": {"message": "model not found"}}
        elif body["model"] == "odd":
            reply = {"choices": []}
        elif body["model"] == "moved":
            status = 302
        data = json.dumps(reply).encode()
        self.send_response(status)
        if status == 302:
            self.send_header("Location", "/elsewhere")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class ChatTest(unittest.TestCase):
    def test_model_replies_and_errors(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), FakeModel)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        ask = {"url": "http://127.0.0.1:%d/v1/" % server.server_address[1], "model": "m", "messages": [{"role": "user", "content": "hi"}]}
        self.assertEqual(ai_bridge.chat(dict(ask, key="k1")), {"ok": True, "text": "hello"})
        path, auth, body = FakeModel.seen[0]
        self.assertEqual((path, auth, body["stream"]), ("/v1/chat/completions", "Bearer k1", False))
        self.assertIn("404: model not found", ai_bridge.chat(dict(ask, model="missing"))["error"])
        self.assertIn("could not be read", ai_bridge.chat(dict(ask, model="odd"))["error"])
        self.assertIn("302", ai_bridge.chat(dict(ask, model="moved"))["error"])
        self.assertEqual(len(FakeModel.seen), 4)
        for bad in [None, {}, dict(ask, url="file:///etc/passwd"), dict(ask, model=""), dict(ask, messages=[]), dict(ask, key="a\nb")]:
            self.assertFalse(ai_bridge.chat(bad)["ok"])
        self.assertEqual(len(FakeModel.seen), 4)


if __name__ == "__main__":
    unittest.main()
