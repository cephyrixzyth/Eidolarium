"""Online media search against a stand-in library.
Run with  python3 -m unittest tests/test_media_search.py"""
import http.server
import json
import pathlib
import sys
import threading
import unittest
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import media_search as ms  # noqa: E402

UP = "https://upload.wikimedia.org/"


def commons(title, **info):
    meta = {"LicenseShortName": {"value": "CC BY-SA 4.0"}, "LicenseUrl": {"value": "https://creativecommons.org/licenses/by-sa/4.0"},
            "Artist": {"value": "<a href='//x'>Ann &amp; <b>Bo</b></a>"}}
    return {"title": title, "index": 1, "videoinfo": [dict({"extmetadata": meta, "descriptionurl": "https://commons.wikimedia.org/wiki/x"}, **info)]}


class Library(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.seen.append((self.path, self.headers.get("User-Agent")))
        path = urllib.parse.urlsplit(self.path).path
        if path == "/elsewhere":
            self.send_response(302)
            self.send_header("Location", "http://127.0.0.1:1/secret")
            return self.end_headers()
        mime, body = self.server.pages.get(path, ("text/plain", b"no"))
        self.send_response(200 if path in self.server.pages else 404)
        self.send_header("Content-Type", mime)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Answers(unittest.TestCase):
    def test_commons_pictures_and_clips(self):
        thumb = UP + "thumb/a.jpg/330px-a.jpg"
        got = ms.commons_items({"query": {"pages": [
            commons("File:Big nebula.jpg", mime="image/jpeg", url=UP + "a.jpg", thumburl=thumb, width=6000, height=4000),
            commons("File:Clip.webm", mime="video/webm", url=UP + "c.webm", thumburl=thumb, duration=12.5, width=3840, height=2160, derivatives=[
                {"src": UP + "c.480.webm", "type": "video/webm", "height": 480}, {"src": UP + "c.1080.webm", "type": "video/webm", "height": 1080},
                {"src": UP + "c.webm", "type": "video/webm", "height": 2160}]),
            commons("File:Page.pdf", mime="application/pdf", url=UP + "p.pdf", thumburl=thumb),
            {"title": "File:No licence.jpg", "videoinfo": [{"mime": "image/jpeg", "url": UP + "n.jpg", "thumburl": thumb}]},
        ]}})
        self.assertEqual([g["title"] for g in got], ["Big nebula", "Clip"])
        self.assertEqual(got[0]["url"], UP + "thumb/a.jpg/1920px-a.jpg")
        self.assertEqual(got[0]["by"], "Ann & Bo")
        self.assertEqual(got[1]["url"], UP + "c.1080.webm")
        self.assertEqual(got[1]["seconds"], 12.5)

    def test_openverse_names_the_licence(self):
        row = {"title": "T", "creator": "C", "url": "https://live.staticflickr.com/1.jpg", "thumbnail": "https://api.openverse.org/v1/images/1/thumb/", "license": "by", "license_version": "2.0"}
        got = ms.openverse_items({"results": [row, dict(row, license="pdm", license_version="1.0"), dict(row, license="cc0"), dict(row, license=None), dict(row, url="file:///etc/passwd")]})
        self.assertEqual([g["licence"] for g in got], ["CC BY 2.0", "Public domain", "CC0 2.0"])

    def test_only_the_libraries_own_hosts(self):
        for url, ok in ((UP + "a", True), ("http://upload.wikimedia.org/a", False), ("https://upload.wikimedia.org.evil.com/", False),
                        ("https://upload.wikimedia.org@evil.com/", False), ("https://127.0.0.1/", False), ("https://upload.wikimedia.org:8443/", False)):
            self.assertIs(ms.allowed(url, ms.HOSTS), ok, url)
        self.assertEqual(ms.MediaSearch().search({"query": " "})["ok"], False)
        self.assertEqual(ms.MediaSearch().search(None)["ok"], False)


class Fetching(unittest.TestCase):
    def setUp(self):
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Library)
        self.server.seen = []
        self.base = "http://127.0.0.1:%d" % self.server.server_port
        row = lambda name: {"title": name, "license": "cc0", "url": self.base + "/" + name, "thumbnail": self.base + "/thumb"}  # noqa: E731
        self.server.pages = {
            "/search": ("application/json", json.dumps({"results": [row("ok"), row("page"), row("elsewhere"), row("gone"), dict(row("x"), url="https://other.example/x")]}).encode()),
            "/ok": ("image/png", b"\x89PNG"), "/thumb": ("image/jpeg", b"small"), "/page": ("text/html", b"<html>"),
        }
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.search = ms.MediaSearch(openverse=self.base + "/search", commons=self.base + "/none", allow=lambda url: url.startswith(self.base))

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_search_then_fetch(self):
        got = self.search.search({"query": "a b&c", "library": "openverse"})
        self.assertTrue(got["ok"])
        ids = {i["title"]: i["id"] for i in got["items"]}
        self.assertEqual(set(ids), {"ok", "page", "elsewhere", "gone"})
        self.assertNotIn("url", got["items"][0])
        self.assertIn("q=a+b%26c", self.server.seen[0][0])
        self.assertEqual(self.server.seen[0][1], ms.AGENT)
        self.assertEqual(self.search.fetch(ids["ok"]), ("image/png", b"\x89PNG"))
        self.assertEqual(self.search.fetch(ids["ok"], thumb=True), ("image/jpeg", b"small"))
        for name in ("page", "elsewhere", "gone"):
            mime, why = self.search.fetch(ids[name])
            self.assertIsNone(mime)
            self.assertTrue(why)
        self.assertIsNone(self.search.fetch("999")[0])

    def test_a_library_that_fails_says_so(self):
        self.assertIn("404", self.search.search({"query": "x"})["error"])
        self.server.pages["/search"] = ("application/json", b"[1]")
        self.assertIn("could not be read", self.search.search({"query": "x", "library": "openverse"})["error"])


if __name__ == "__main__":
    unittest.main()
