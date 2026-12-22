"""AI pictures against a stand-in image server.
Run with  python3 -m unittest tests/test_ai_media.py"""
import base64
import http.server
import json
import pathlib
import sys
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import ai_media  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\nrest"


class Model(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.seen.append((self.path, body, self.headers.get("Authorization")))
        code, answer = self.server.answers.get(self.path, (404, {"detail": "Not Found"}))
        self.send_response(code)
        self.end_headers()
        self.wfile.write(json.dumps(answer).encode())

    def log_message(self, *args):
        pass


class Pictures(unittest.TestCase):
    def setUp(self):
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Model)
        text = base64.b64encode(PNG).decode()
        self.server.seen = []
        self.server.answers = {
            "/sdapi/v1/txt2img": (200, {"images": [text]}), "/sdapi/v1/img2img": (200, {"images": ["data:image/png;base64," + text]}),
            "/v1/images/generations": (200, {"data": [{"b64_json": text}]}),
        }
        self.url = "http://127.0.0.1:%d" % self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def ask(self, **more):
        return ai_media.make_picture(dict({"kind": "webui", "url": self.url, "prompt": "fog", "width": 1024, "height": 577}, **more))

    def test_webui(self):
        self.assertEqual(self.ask(avoid="text", steps=6), ("image/png", PNG))
        path, body, auth = self.server.seen[0]
        self.assertEqual((path, body["prompt"], body["negative_prompt"], body["steps"], body["height"], auth), ("/sdapi/v1/txt2img", "fog", "text", 6, 576, None))
        self.assertNotIn("override_settings", body)
        self.assertEqual(self.ask(start="AAAA", change=0.3, model="x")[1], PNG)
        path, body, _ = self.server.seen[1]
        self.assertEqual((path, body["init_images"], body["denoising_strength"], body["override_settings"]), ("/sdapi/v1/img2img", ["AAAA"], 0.3, {"sd_model_checkpoint": "x"}))

    def test_openai_style(self):
        self.assertIn("model's name", self.ask(kind="openai", url=self.url + "/v1")[1])
        self.assertEqual(self.ask(kind="openai", url=self.url + "/v1/", model="flux", key=" k ", avoid="text"), ("image/png", PNG))
        self.assertEqual(self.server.seen[0], ("/v1/images/generations", {"model": "flux", "prompt": "fog Avoid: text", "n": 1, "size": "1024x577", "response_format": "b64_json"}, "Bearer k"))
        self.ask(kind="openai", url=self.url + "/v1", model="gpt-image-1")
        self.assertNotIn("response_format", self.server.seen[1][1])

    def test_failures_say_why(self):
        self.assertIn("404: Not Found", self.ask(url=self.url + "/no")[1])
        for bad in ({"images": ["!!"]}, {"images": [base64.b64encode(b"<html>").decode()]}, {"data": []}, [1]):
            self.server.answers["/sdapi/v1/txt2img"] = (200, bad)
            mime, why = self.ask()
            self.assertIsNone(mime)
            self.assertTrue(why)
        for more in ({"prompt": " "}, {"url": "file:///etc/passwd"}, {"url": ""}, {"kind": "other"}, {"key": "a\nb"}):
            self.assertIsNone(self.ask(**more)[0], more)
        self.assertIsNone(ai_media.make_picture(None)[0])
        self.assertIn("did not answer", self.ask(url="http://127.0.0.1:1")[1])


if __name__ == "__main__":
    unittest.main()
