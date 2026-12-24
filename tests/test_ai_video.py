import base64
import http.server
import json
import pathlib
import sys
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import ai_video  # noqa: E402
from ai_video import AiVideo, VideoError, clean_wish, clip_in_answer, clip_in_history, fill_workflow, fit_inputs, input_rules, missing  # noqa: E402

CLIP = b"\x00\x00\x00\x18ftypmp42 the clip"
PNG = base64.b64encode(b"\x89PNG a picture").decode()
FLOW = {
    "1": {"class_type": "LoadImage", "inputs": {"image": "{start}"}},
    "2": {"class_type": "CLIPTextEncode", "inputs": {"text": "a cat, {avoid}", "clip": ["9", 0]}},
    "3": {"class_type": "KSampler", "inputs": {"positive": ["4", 0], "seed": "{seed}"}},
    "4": {"class_type": "Between", "inputs": {"positive": ["2", 0], "length": "{frames}", "width": "{width}"}},
}


def document(properties, required=(), **more):
    return {"components": {"schemas": {"Input": {"properties": properties, "required": list(required)}, **more}}}


class Service(http.server.BaseHTTPRequestHandler):
    """Stands in for ComfyUI, fal and Replicate."""
    asked, looks, fail, busy, cut, lost = [], 0, "", 0, False, False

    def log_message(self, *args):
        pass

    def answer(self, value, code=200):
        body = value if isinstance(value, bytes) else json.dumps(value).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_any(self):
        kind = type(self)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path = self.path.split("?")[0]
        kind.asked.append((self.command, self.path, self.headers.get("Authorization"), body))
        here = "http://127.0.0.1:%d" % self.server.server_port
        if kind.busy:
            kind.busy -= 1
            return self.answer({}, 503)
        if path == "/view" and kind.cut:
            self.send_response(200)
            self.send_header("Content-Length", "5000000")
            self.end_headers()
            self.wfile.write(CLIP)
            self.close_connection = True
            return None
        if path.endswith("/clip.mp4") or path == "/view":
            return self.answer(CLIP)
        # ComfyUI
        if path == "/upload/image":
            return self.answer({"name": "start.png", "subfolder": "", "type": "input"})
        if path == "/prompt":
            if kind.fail:
                return self.answer({"error": {"message": "Prompt outputs failed validation"}, "node_errors": {"1": {"class_type": "LoadImage", "errors": [{"details": "image - no such file"}]}}}, 400)
            return self.answer({"prompt_id": "P1", "number": 3})
        if path == "/queue":
            return self.answer({"queue_running": [], "queue_pending": [] if kind.lost else [[2, "P0"], [3, "P1"]]})
        if path == "/history/P1":
            kind.looks += 1
            return self.answer({"P1": {"status": {"status_str": "success"}, "outputs": {"7": {"images": [{"filename": "a.mp4", "subfolder": "video", "type": "output"}], "animated": [True]}}}} if kind.looks > 2 else {})
        # fal
        if path == "/openapi.json":
            return self.answer(document({"prompt": {"type": "string"}, "image_url": {"type": "string"}, "duration": {"enum": ["5", "10"]}}, ["prompt", "image_url"]))
        if path == "/storage":
            return self.answer({"upload_url": here + "/put", "file_url": "https://files.example/start.png"})
        if path == "/put":
            return self.answer({})
        if path == "/acme/film/fast":
            return self.answer({"request_id": "R1", "response_url": here + "/acme/film/requests/R1", "status_url": "https://elsewhere.example/steal", "cancel_url": here + "/acme/film/requests/R1/cancel"})
        if path == "/acme/film/requests/R1/status":
            kind.looks += 1
            return self.answer({"status": "COMPLETED", "error": kind.fail} if kind.fail else {"status": "IN_QUEUE", "queue_position": 2} if kind.looks < 2 else {"status": "COMPLETED"} if kind.looks > 2 else {"status": "IN_PROGRESS"})
        if path == "/acme/film/requests/R1":
            return self.answer({"seed": 4, "video": {"url": here + "/files/clip.mp4"}})
        # Replicate
        if path == "/v1/models/acme/film":
            return self.answer({"is_official": False, "latest_version": {"id": "v" * 64, "openapi_schema": document({"prompt": {"type": "string"}, "num": {"type": "integer"}}, ["prompt"])}})
        if path == "/v1/predictions":
            return self.answer({"id": "D1", "status": "starting"}, 201)
        if path == "/v1/predictions/D1":
            return self.answer({"status": "succeeded", "output": [here + "/out/clip.mp4"]})
        self.answer({"detail": "Invalid token"}, 401 if path == "/no/key" else 404 if "cancel" not in path else 200)

    do_GET = do_POST = do_PUT = handle_any


class FittingTests(unittest.TestCase):
    def test_wishes_fit_what_a_model_takes(self):
        rules = input_rules(document({
            "prompt": {"type": "string"}, "first_frame_image": {"type": "string"}, "duration": {"allOf": [{"$ref": "#/components/schemas/duration"}]},
            "aspect_ratio": {"anyOf": [{"enum": ["16:9", "9:16", "1:1"]}, {"type": "null"}]}, "seed": {"type": "integer", "maximum": 100}, "width": {"type": "integer", "minimum": 2000}, "last_frame": {"type": "string"},
        }, ["prompt"], duration={"enum": [6, 10]}))
        got, required = fit_inputs({"prompt": "sea", "avoid": "text", "start": "u", "seconds": 7, "aspect": "1920:1080", "seed": 5000, "width": 1280}, rules)
        self.assertEqual(got, {"prompt": "sea", "first_frame_image": "u", "duration": 6, "aspect_ratio": "16:9", "seed": 100, "width": 2000})
        missing(got, required)
        with self.assertRaisesRegex(VideoError, "does not take a clip"):
            fit_inputs({"video": "u"}, rules)
        with self.assertRaisesRegex(VideoError, "needs a start picture, “style”"):
            missing({}, {"image_url", "style"})
        self.assertEqual(ai_video.fit_value("seconds", 5, {"enum": ["4s", "6s", "8s"]}), "4s")
        self.assertEqual(ai_video.fit_value("seconds", 5, {"type": "string"}), "5")
        self.assertEqual(ai_video.fit_value("start", "u", {"type": "array"}), ["u"])
        self.assertEqual(fit_inputs({"prompt": "a", "start": "u", "seconds": 5}, None)[0], {"prompt": "a", "image_url": "u"})

    def test_reads_the_rules_through_the_paths_of_a_description(self):
        doc = {"components": {"schemas": {"FilmInput": {"properties": {"prompt": {}}}}},
               "paths": {"/": {"get": {}}, "/acme/film": {"post": {"requestBody": {"content": {"application/json": {"schema": {"$ref": "#/components/schemas/FilmInput"}}}}}}}}
        self.assertEqual(input_rules(doc), ({"prompt": {}}, set()))
        self.assertIsNone(input_rules({}))

    def test_workflows_are_filled_in(self):
        words = {"prompt": "a sea", "avoid": "text", "seed": 7, "frames": 81, "width": 1280, "start": "s.png"}
        done = fill_workflow(FLOW, words)
        self.assertEqual(done["1"]["inputs"]["image"], "s.png")
        self.assertEqual(done["2"]["inputs"]["text"], "a sea")  # found behind the sampler's positive
        self.assertEqual((done["3"]["inputs"]["seed"], done["4"]["inputs"]["length"]), (7, 81))
        self.assertEqual(FLOW["1"]["inputs"]["image"], "{start}")
        with self.assertRaisesRegex(VideoError, "needs a start picture"):
            fill_workflow(FLOW, {k: v for k, v in words.items() if k != "start"})
        with self.assertRaisesRegex(VideoError, r"no \{video\}"):
            fill_workflow(FLOW, dict(words, video="v"))

    def test_finds_the_clip(self):
        self.assertEqual(clip_in_history({"1": {"images": [{"filename": "p.png"}]}, "2": {"gifs": [{"filename": "a.mp4", "type": "output"}, {"filename": "b.webm", "type": "temp"}]}}), {"filename": "a.mp4", "subfolder": "", "type": "output"})
        self.assertIsNone(clip_in_history({"1": {"images": [{"filename": "p.png"}], "text": ["x"]}}))
        self.assertEqual(clip_in_answer({"thumb": {"url": "https://a/t.png"}, "video": {"url": "https://a/x"}}), "https://a/x")
        self.assertEqual(clip_in_answer({"files": ["https://a/t.png", "https://a/v.mp4?k=1"]}), "https://a/v.mp4?k=1")
        self.assertIsNone(clip_in_answer({"images": [{"url": "https://a/t.png"}]}))

    def test_requests_are_checked(self):
        good = {"kind": "fal", "key": "k", "model": "acme/film/fast", "prompt": "x"}
        self.assertEqual(clean_wish(good)["base"], "https://queue.fal.run")
        for change in ({"kind": "x"}, {"key": ""}, {"key": "a b\n"}, {"model": "../x"}, {"model": "a/../../b"}, {"model": "one"}, {"prompt": " "}, {"start": "!!"}, {"start": base64.b64encode(b"GIF89a").decode()}, {"url": "file:///x"}):
            with self.assertRaises(VideoError, msg=str(change)):
                clean_wish({**good, **change})
        with self.assertRaisesRegex(VideoError, "Export"):
            clean_wish({"kind": "comfyui", "url": "http://a:1", "workflow": {"nodes": []}, "prompt": "x"})


class JobTests(unittest.TestCase):
    def setUp(self):
        self.kind = type("OneService", (Service,), {"asked": [], "looks": 0, "fail": "", "busy": 0})
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), self.kind)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.url = "http://127.0.0.1:%d" % self.server.server_port
        self.videos = AiVideo(pause=0.02)
        self.addCleanup(self.videos.close)

    def run_job(self, **data):
        job = self.videos.start(dict({"url": self.url, "key": "secret", "prompt": "a sea"}, **data))
        end = time.monotonic() + 5
        while time.monotonic() < end:
            job = self.videos.list()[-1]
            if job["state"] in ("done", "failed", "stopped"):
                return job
            time.sleep(0.01)
        self.fail("still " + job["state"])

    def body(self, path):
        return json.loads(next(b for _, p, _, b in self.kind.asked if p.split("?")[0] == path))

    def test_comfyui(self):
        job = self.run_job(kind="comfyui", key="", workflow=FLOW, start=PNG, seconds=5, fps=16)
        self.assertEqual(job["state"], "done", job)
        self.assertEqual(self.body("/prompt")["prompt"]["1"]["inputs"]["image"], "start.png")
        self.assertEqual(self.body("/prompt")["prompt"]["4"]["inputs"]["length"], 81)
        made = self.videos.get(job["id"])
        self.assertEqual((made.file.read_bytes(), made.mime), (CLIP, "video/mp4"))
        self.assertIsNone(self.videos.get(job["id"], "dana"))
        self.assertFalse(self.videos.remove(job["id"], "dana"))
        self.assertTrue(self.videos.remove(job["id"]))
        self.assertFalse(made.file.exists())

    def test_comfyui_says_which_node_is_wrong(self):
        self.kind.fail = "x"
        self.assertIn("LoadImage: image - no such file", self.run_job(kind="comfyui", workflow=FLOW, start=PNG)["error"])

    def test_fal_keeps_the_key_to_itself(self):
        job = self.run_job(kind="fal", model="acme/film/fast", start=PNG, seconds=8, extra={"mood": "calm"})
        self.assertEqual(job["state"], "done", job)
        self.assertEqual(self.body("/acme/film/fast"), {"prompt": "a sea", "image_url": "https://files.example/start.png", "duration": "10", "mood": "calm"})
        keys = {p.split("?")[0]: a for _, p, a, _ in self.kind.asked}
        self.assertEqual(keys["/acme/film/fast"], "Key secret")
        self.assertEqual((keys["/put"], keys["/files/clip.mp4"], keys["/openapi.json"]), (None, None, None))

    def test_fal_failures(self):
        self.assertIn("needs a start picture", self.run_job(kind="fal", model="acme/film/fast")["error"])
        self.assertIn("refused the key: Invalid token", self.run_job(kind="fal", model="no/key", start=PNG)["error"])
        self.kind.fail = "The picture was refused."
        self.assertIn("The picture was refused.", self.run_job(kind="fal", model="acme/film/fast", start=PNG)["error"])

    def test_replicate_and_a_server_that_is_briefly_away(self):
        self.assertEqual(self.run_job(kind="replicate", model="acme/film")["state"], "done")
        self.assertEqual(self.body("/v1/predictions"), {"version": "v" * 64, "input": {"prompt": "a sea"}})
        self.assertEqual({a for _, _, a, _ in self.kind.asked}, {"Bearer secret"})

    def test_a_job_can_be_stopped(self):
        self.videos.pause = 0.2
        job = self.videos.start({"kind": "fal", "url": self.url, "key": "k", "model": "acme/film/fast", "prompt": "x", "start": PNG})
        time.sleep(0.1)
        self.assertTrue(self.videos.remove(job["id"]))
        time.sleep(0.3)
        self.assertEqual(self.videos.list()[0]["state"], "stopped")
        self.assertIn(("PUT", "/acme/film/requests/R1/cancel"), [(m, p) for m, p, *_ in self.kind.asked])

    def test_waits_out_a_short_failure(self):
        looks = []

        def look():
            looks.append(1)
            if len(looks) < 3:
                raise VideoError("The video server answered 503.")
            return "clip"

        self.assertEqual(self.videos._wait(ai_video.Job({"label": "x"}, None), look), "clip")

    def test_a_broken_answer_ends_the_job(self):
        self.assertEqual(self.run_job(kind="comfyui", url=self.url + "/my comfy", workflow=FLOW, start=PNG)["state"], "failed")

    def test_a_clip_that_is_cut_off_is_not_done(self):
        self.kind.cut = True
        job = self.run_job(kind="comfyui", key="", workflow=FLOW, start=PNG)
        self.assertIn("did not arrive whole", job["error"])
        self.assertEqual(list(self.videos.folder.iterdir()), [])

    def test_comfyui_that_forgot_the_clip(self):
        self.kind.looks = -1000
        self.kind.lost = True
        self.assertIn("restarted", self.run_job(kind="comfyui", workflow=FLOW, start=PNG)["error"])


if __name__ == "__main__":
    unittest.main()
