"""Clips from a video model the user runs or has a key for: ComfyUI with a
workflow of the user's, or any video model on fal or Replicate.

A clip takes minutes, so each request is a job here that goes on while the
studio page is reloaded. The services publish what every model takes; the wishes
of the studio are fitted to that, so new models work without a change here."""
import base64
import binascii
import copy
import http.client
import json
import pathlib
import re
import secrets
import shutil
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from ai_bridge import _NoRedirect

MAX_REQUEST = 96 << 20
MAX_CLIP = 512 << 20
MAX_JOBS = 12
KEEP_SECONDS = 3 * 3600
TIMEOUT = 45 * 60
KINDS = ("comfyui", "fal", "replicate")
HOMES = {"fal": "https://queue.fal.run", "replicate": "https://api.replicate.com"}
FAL_SCHEMA = "https://fal.ai/api/openapi/queue/openapi.json?endpoint_id="
FAL_STORE = "https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3"
MODEL = re.compile(r"[\w.-]+(/[\w.-]+)+(:[0-9a-f]{64})?$", re.ASCII)
VIDEO_NAME = re.compile(r"\.(mp4|webm|mov|m4v|mkv)$", re.I)
# What models call the things the studio knows, most telling name first.
NAMES = {
    "prompt": ("prompt", "text_prompt", "text", "caption"),
    "avoid": ("negative_prompt",),
    "start": ("start_image_url", "first_frame_url", "first_frame_image_url", "image_url", "start_image", "first_frame_image", "first_frame", "image", "input_image", "input_reference", "image_urls"),
    "end": ("end_image_url", "tail_image_url", "last_frame_url", "last_frame_image_url", "end_image", "last_frame_image", "last_frame", "last_image", "tail_image"),
    "video": ("video_url", "input_video_url", "video", "input_video", "video_path"),
    "seconds": ("duration", "seconds", "duration_seconds"),
    "aspect": ("aspect_ratio", "ratio"),
    "width": ("width",), "height": ("height",), "seed": ("seed",),
}
WORDS = {"start": "a start picture", "end": "an end picture", "video": "a clip to work from", "prompt": "a description"}


class VideoError(Exception):
    """A problem to show to the person, in plain words."""


class Stopped(Exception):
    pass


# ── Fitting wishes to a model ──────────────────────────────────────────────

def _resolved(field, schemas):
    """One field's own rules, through references and either-or lists."""
    for _ in range(5):
        parts = field.get("allOf") or [p for p in field.get("anyOf") or [] if p.get("type") != "null"]
        ref = field.get("$ref")
        if ref:
            field = schemas.get(ref.rsplit("/", 1)[-1]) or {}
        elif parts and not field.get("enum"):
            best = next((p for p in parts if p.get("enum") or p.get("$ref")), parts[0])
            field = {**{k: v for k, v in field.items() if k not in ("allOf", "anyOf")}, **best}
        else:
            break
    return field


def input_rules(document):
    """(fields, required names) of an OpenAPI description of a model, or None."""
    schemas = ((document or {}).get("components") or {}).get("schemas") or {}
    found = schemas.get("Input")
    if not found:
        for path in (document.get("paths") or {}).values():
            try:
                ref = path["post"]["requestBody"]["content"]["application/json"]["schema"]["$ref"]
            except (KeyError, TypeError):
                continue
            found = schemas.get(ref.rsplit("/", 1)[-1])
            break
    if not found or not isinstance(found.get("properties"), dict):
        return None
    return {name: _resolved(field, schemas) for name, field in found["properties"].items()}, set(found.get("required") or [])


def _figure(value):
    found = re.search(r"\d+(\.\d+)?", str(value))
    return float(found[0]) if found else None


def _shape(text):
    found = re.match(r"(\d+(?:\.\d+)?)\s*[:x]\s*(\d+(?:\.\d+)?)$", str(text))
    return float(found[1]) / float(found[2]) if found and float(found[2]) else None


def fit_value(wish, value, field):
    """The value as the field takes it, or None to leave it out."""
    allowed = field.get("enum")
    if wish == "aspect":
        if not allowed:
            return value
        shapes = [(abs(_shape(a) / _shape(value) - 1), a) for a in allowed if _shape(a)]
        return min(shapes, key=lambda s: s[0])[1] if shapes else None
    if wish in ("seconds", "width", "height", "seed"):
        if allowed:
            numbers = [(abs(_figure(a) - value), a) for a in allowed if _figure(a) is not None]
            return min(numbers, key=lambda n: n[0])[1] if numbers else None
        value = max(field.get("minimum", value), value)
        value = min(field.get("maximum", value), value)
        return str(int(value)) if field.get("type") == "string" else int(value) if field.get("type") == "integer" else value
    return [value] if field.get("type") == "array" else value


def fit_inputs(wishes, rules):
    """The model's input for the wishes. Raises VideoError for what cannot be left out."""
    if rules is None:
        rules = {NAMES[w][0] if w != "start" else "image_url": {} for w in ("prompt", "start", "end", "video") if w in wishes}, set()
    fields, required = rules
    out = {}
    for wish, value in wishes.items():
        name = next((n for n in NAMES[wish] if n in fields), None)
        if name is None:
            if wish in ("start", "end", "video"):
                raise VideoError("This model does not take %s. Choose another model in Settings, AI video." % WORDS[wish])
            continue
        fitted = fit_value(wish, value, fields[name])
        if fitted is not None:
            out[name] = fitted
    return out, required


def missing(inputs, required):
    names = {n: WORDS[w] for w in WORDS for n in NAMES[w]}
    lacking = sorted(n for n in required if n not in inputs)
    if lacking:
        raise VideoError("This model also needs " + ", ".join(names.get(n, "“%s”" % n) for n in lacking) + ".")


def fill_workflow(flow, words):
    """A ComfyUI workflow (API format) with {prompt} and the like filled in."""
    used = set()

    def fill(value):
        if isinstance(value, dict):
            return {k: fill(v) for k, v in value.items()}
        if isinstance(value, list):
            return [fill(v) for v in value]
        if not isinstance(value, str):
            return value
        whole = re.fullmatch(r"\{(\w+)\}", value.strip())
        if whole and whole[1] in words:
            used.add(whole[1])
            return words[whole[1]]
        return re.sub(r"\{(\w+)\}", lambda m: (used.add(m[1]) or str(words[m[1]])) if m[1] in words else m[0], value)

    out = fill(copy.deepcopy(flow))
    if "prompt" not in used:
        # No {prompt} in it: the text that leads to a sampler's "positive" is meant.
        for node in list(out.values()):
            link = (node.get("inputs") or {}).get("positive")
            for _ in range(8):
                step = out.get(str(link[0])) if isinstance(link, list) and link else None
                if not step:
                    break
                inputs = step.get("inputs") or {}
                if isinstance(inputs.get("text"), str):
                    inputs["text"] = words["prompt"]
                    used.add("prompt")
                    break
                link = inputs.get("positive") or inputs.get("conditioning")
            if "prompt" in used:
                break
    for wish in ("start", "end", "video"):
        if wish in words and wish not in used:
            raise VideoError("The ComfyUI workflow has no {%s}. Write it where the file's name goes, in a Load Image or Load Video node." % wish)
        if "{%s}" % wish in json.dumps(out):
            raise VideoError("The ComfyUI workflow needs %s." % WORDS[wish])
    return out


def clip_in_history(outputs):
    """The newest saved clip among a workflow's results, as /view asks for it."""
    found = []
    for node in (outputs or {}).values():
        for files in node.values() if isinstance(node, dict) else ():
            for f in files if isinstance(files, list) else ():
                if isinstance(f, dict) and VIDEO_NAME.search(str(f.get("filename", ""))):
                    found.append(f)
    found.sort(key=lambda f: f.get("type") == "output")
    return {k: str(found[-1].get(k, "")) for k in ("filename", "subfolder", "type")} if found else None


def clip_in_answer(value, key=""):
    """The address of the clip somewhere in a service's answer."""
    if isinstance(value, str):
        good = value.startswith(("https://", "http://"))
        return value if good and ("video" in key or VIDEO_NAME.search(urllib.parse.urlsplit(value).path)) else None
    items = value.items() if isinstance(value, dict) else ((key, v) for v in value) if isinstance(value, list) else ()
    # Inside "video": {"url": …} the name that tells is the outer one.
    found = [clip_in_answer(v, k if k != "url" else key) for k, v in items]
    return next((f for f in found if f), None)


# ── Talking to the services ────────────────────────────────────────────────

def _reason(error):
    try:
        told = json.loads(error.read(65536))
    except (ValueError, OSError):
        return ""
    for key in ("detail", "error", "message", "title"):
        value = told.get(key) if isinstance(told, dict) else None
        if isinstance(value, list) and value and isinstance(value[0], dict):
            where = ".".join(str(p) for p in value[0].get("loc", []) if p != "body")
            value = (where + ": " if where else "") + str(value[0].get("msg", ""))
        if isinstance(value, dict):
            value = value.get("message")
        if value:
            nodes = told.get("node_errors")
            if isinstance(nodes, dict) and nodes:
                first = next(iter(nodes.values()))
                more = [e.get("details") or e.get("message") for e in first.get("errors") or [] if isinstance(e, dict)]
                value = "%s (%s: %s)" % (value, first.get("class_type", "a node"), "; ".join(filter(None, more))[:200])
            return str(value)[:400]
    return ""


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    """Follows a file to its store, without taking the key along."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new and urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.headers.pop("Authorization", None)
        return new


class Service:
    def __init__(self, kind, base, key, timeout=60):
        self.kind, self.base, self.timeout = kind, base.rstrip("/"), timeout
        self.auth = {"Authorization": ("Key " if kind == "fal" else "Bearer ") + key} if key else {}

    def open(self, url, method="GET", body=None, headers=None, auth=True, follow=False, timeout=None):
        headers = dict(headers or {}, **(self.auth if auth else {}))
        if isinstance(body, dict):
            body = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=body, headers=dict({"User-Agent": "EidolariumStudio/1.0"}, **headers), method=method)
        try:
            return urllib.request.build_opener(_SafeRedirect if follow else _NoRedirect).open(request, timeout=timeout or self.timeout)
        except urllib.error.HTTPError as e:
            why = _reason(e)
            if e.code in (401, 403) and self.kind != "comfyui":
                raise VideoError("The service refused the key%s" % (": " + why if why else ". Check it in Settings, AI video.")) from e
            raise VideoError("The video server answered %d%s" % (e.code, ": " + why if why else ".")) from e
        except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
            raise VideoError("The video server did not answer (%s)." % getattr(e, "reason", e)) from e

    def json(self, url, *args, **kwargs):
        with self.open(url, *args, **kwargs) as res:
            try:
                answer = json.loads(res.read(16 << 20))
            except (ValueError, OSError, http.client.HTTPException) as e:
                raise VideoError("The video server's answer could not be read.") from e
        return answer if isinstance(answer, dict) else {}

    def own(self, url):
        """The address, if it is on the service itself; the key goes nowhere else."""
        return url if isinstance(url, str) and url.startswith(self.base + "/") else None


def multipart(name, filename, mime, data, more=()):
    edge = secrets.token_hex(16)
    head = "".join('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (edge, k, v) for k, v in more)
    head += '--%s\r\nContent-Disposition: form-data; name="%s"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (edge, name, filename, mime)
    return head.encode() + data + ("\r\n--%s--\r\n" % edge).encode(), {"Content-Type": "multipart/form-data; boundary=" + edge}


def file_type(data):
    for start, mime, end in ((b"\x89PNG", "image/png", ".png"), (b"\xff\xd8", "image/jpeg", ".jpg"), (b"\x1aE\xdf\xa3", "video/webm", ".webm")):
        if data.startswith(start):
            return mime, end
    if data[4:8] == b"ftyp":
        return "video/mp4", ".mp4"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    raise VideoError("That start picture or clip has a format video models do not take.")


class Job:
    def __init__(self, wish, owner):
        self.id, self.owner, self.label = secrets.token_hex(8), owner, wish["label"]
        self.state, self.note, self.error, self.file, self.mime = "sending", "", "", None, ""
        self.began, self.ended, self.stop, self.cancel = time.time(), None, threading.Event(), None

    def info(self):
        return {"id": self.id, "label": self.label, "state": self.state, "note": self.note, "error": self.error,
                "seconds": round((self.ended or time.time()) - self.began)}


def clean_wish(data):
    """A request from the studio, checked. Raises VideoError."""
    data = data if isinstance(data, dict) else {}
    kind, text = data.get("kind"), lambda k, most: data[k].strip()[:most] if isinstance(data.get(k), str) else ""
    if kind not in KINDS:
        raise VideoError("Choose the video server in Settings, AI video.")
    base = text("url", 300) or HOMES.get(kind, "")
    try:
        parts = urllib.parse.urlsplit(base)
        good = parts.scheme in ("http", "https") and parts.hostname and not parts.query and not parts.fragment
    except ValueError:
        good = False
    if not good:
        raise VideoError("Enter ComfyUI's address in Settings, AI video, for example http://127.0.0.1:8188.")
    key, model, flow = text("key", 300), text("model", 200), data.get("workflow")
    if any(ord(c) < 33 or ord(c) > 126 for c in key):
        raise VideoError("The key has a character that cannot be sent.")
    if kind == "comfyui":
        if not isinstance(flow, dict) or not flow or not all(isinstance(n, dict) and "class_type" in n for n in flow.values()):
            raise VideoError("Choose a ComfyUI workflow saved with Export (API).")
    elif not key:
        raise VideoError("Enter your key for the service in Settings, AI video.")
    elif not MODEL.match(model) or ".." in model:
        raise VideoError("Enter the model's name as the service writes it, for example owner/model.")
    files = {}
    for wish in ("start", "end", "video"):
        if data.get(wish):
            try:
                files[wish] = base64.b64decode(data[wish], validate=True)
            except (TypeError, ValueError, binascii.Error) as e:
                raise VideoError("The start picture or clip did not arrive whole.") from e
            file_type(files[wish])
    prompt = text("prompt", 4000)
    if not prompt and not files:
        raise VideoError("Type what the clip should show.")
    number = lambda k, low, high, default: min(high, max(low, data[k])) if isinstance(data.get(k), (int, float)) and not isinstance(data.get(k), bool) and data[k] == data[k] else default
    extra = data.get("extra")
    return {
        "kind": kind, "base": base, "key": key, "model": model, "flow": flow, "files": files, "prompt": prompt, "avoid": text("avoid", 2000), "label": text("label", 120) or prompt[:120] or "Clip",
        "seconds": number("seconds", 1, 60, 5), "width": int(number("width", 64, 4096, 1280)), "height": int(number("height", 64, 4096, 720)), "fps": number("fps", 1, 120, 24),
        "seed": int(number("seed", 0, 2**31 - 1, 0)) or secrets.randbelow(2**31 - 1) + 1, "extra": extra if isinstance(extra, dict) else {},
    }


class AiVideo:
    def __init__(self, pause=3.0):
        self.jobs, self.lock, self.pause, self.closed = {}, threading.Lock(), pause, False
        self.folder = None

    # -- asked by the studio --

    def start(self, data, owner=None):
        wish = clean_wish(data)
        with self.lock:
            self._forget()
            if self.closed:
                raise VideoError("Eidolarium is closing.")
            if sum(j.ended is None for j in self.jobs.values()) >= MAX_JOBS:
                raise VideoError("%d clips are being made already." % MAX_JOBS)
            self.folder = self.folder or pathlib.Path(tempfile.mkdtemp(prefix="eidolarium-ai-video-"))
            job = Job(wish, owner)
            self.jobs[job.id] = job
        threading.Thread(target=self._run, args=(job, wish), daemon=True).start()
        return job.info()

    def list(self, owner=None):
        with self.lock:
            self._forget()
            return [j.info() for j in self.jobs.values() if j.owner == owner]

    def get(self, number, owner=None):
        with self.lock:
            job = self.jobs.get(number)
            return job if job and job.owner == owner else None

    def remove(self, number, owner=None):
        """Stops a job that runs, or forgets one that ended."""
        job = self.get(number, owner)
        if not job:
            return False
        if job.ended is None:
            job.stop.set()
            return True
        with self.lock:
            self._drop(job)
        return True

    def _drop(self, job):
        self.jobs.pop(job.id, None)
        if job.file:
            job.file.unlink(missing_ok=True)

    def _forget(self):
        ended = sorted((j for j in self.jobs.values() if j.ended), key=lambda j: j.ended)
        for i, job in enumerate(ended):
            if time.time() - job.ended > KEEP_SECONDS or len(ended) - i > MAX_JOBS * 2:
                self._drop(job)

    def close(self):
        with self.lock:
            self.closed = True
            jobs = list(self.jobs.values())
        for job in jobs:
            job.stop.set()
        if self.folder:
            shutil.rmtree(self.folder, ignore_errors=True)

    # -- one job --

    def _run(self, job, wish):
        service = Service(wish["kind"], wish["base"], wish["key"])
        try:
            self._fetch(job, service, *{"comfyui": self._comfy, "fal": self._fal, "replicate": self._replicate}[wish["kind"]](job, wish, service))
            job.state = "done"
        except Stopped:
            job.state = "stopped"
            if job.cancel:
                try:
                    job.cancel()
                except Exception:
                    pass  # stopped here all the same
        except VideoError as e:
            job.state, job.error = "failed", str(e)
        except Exception as e:  # whatever it is, the job must end, or it holds its place for good
            job.state, job.error = "failed", "The video server's answer was not understood (%s)." % type(e).__name__
        job.note, job.ended = "", time.time()

    def _wait(self, job, look):
        """Asks look() until it gives something. A server that is briefly away is asked again."""
        end, misses = time.monotonic() + TIMEOUT, 0
        while time.monotonic() < end:
            if job.stop.wait(self.pause * (1 + min(misses, 5))):
                raise Stopped
            try:
                found = look()
                misses = 0
            except VideoError as e:
                misses += 1
                if misses > 5 or not re.search(r"did not answer|answered (429|5\d\d)", str(e)):
                    raise
                continue
            if found:
                return found
        raise VideoError("The clip took too long.")

    def _comfy(self, job, wish, service):
        words = {k: wish[k] for k in ("prompt", "avoid", "seconds", "width", "height", "fps", "seed")}
        words["frames"] = int(wish["seconds"] * wish["fps"] // 8 * 8 + 1)  # the count that video models take
        for name in wish["files"]:
            words[name] = "x"
        fill_workflow(wish["flow"], words)  # says what is wrong before anything is sent
        for name, data in wish["files"].items():
            mime, end = file_type(data)
            body, headers = multipart("image", "eidolarium-%s%s" % (secrets.token_hex(6), end), mime, data)
            told = service.json(service.base + "/upload/image", "POST", body, headers)
            words[name] = (told["subfolder"] + "/" if told.get("subfolder") else "") + told["name"]
        lost = 0
        number = service.json(service.base + "/prompt", "POST", {"prompt": fill_workflow(wish["flow"], words)})["prompt_id"]
        job.state = "waiting"

        def cancel():
            service.open(service.base + "/queue", "POST", {"delete": [number]}).close()
            # Only stops this one: newer servers check the number, older ones run one at a time.
            if any(number in item for item in service.json(service.base + "/queue").get("queue_running") or []):
                service.open(service.base + "/interrupt", "POST", {"prompt_id": number}).close()

        job.cancel = cancel

        def look():
            nonlocal lost
            done = service.json(service.base + "/history/" + urllib.parse.quote(number)).get(number)
            if not done:
                queue = service.json(service.base + "/queue")
                ahead = sorted(item[0] for item in queue.get("queue_pending") or [])
                mine = next((item[0] for item in queue.get("queue_pending") or [] if number in item), None)
                job.state, job.note = ("making", "") if mine is None else ("waiting", "%d before it" % (ahead.index(mine) + 1))
                # Between the queue and the history there is a moment without it; after a restart it stays away.
                known = mine is not None or any(number in item for item in queue.get("queue_running") or [])
                lost = 0 if known else lost + 1
                if lost > 5:
                    raise VideoError("ComfyUI no longer knows this clip. Was it restarted?")
                return None
            status = done.get("status") or {}
            if status.get("status_str") == "error":
                said = next((m[1] for m in status.get("messages") or [] if m[0] == "execution_error"), {})
                raise VideoError("ComfyUI stopped: %s" % (str(said.get("exception_message") or "an error in the workflow").strip()[:300]))
            clip = clip_in_history(done.get("outputs"))
            if not clip:
                raise VideoError("The workflow ended without a video file. End it with a Save Video node.")
            return clip

        return service.base + "/view?" + urllib.parse.urlencode(self._wait(job, look)), True

    def _wishes(self, wish, files):
        out = {k: wish[k] for k in ("prompt", "avoid") if wish[k]}
        out.update(files)
        if "video" not in files:
            out.update({k: wish[k] for k in ("seconds", "width", "height")}, aspect="%d:%d" % (wish["width"], wish["height"]))
        out["seed"] = wish["seed"]
        return out

    def _inputs(self, wish, rules, send):
        # Fitted once without the files, so nothing is sent to a model that cannot take them.
        for ready in (False, True):
            files = {name: send(data) if ready else "x" for name, data in wish["files"].items()}
            inputs, required = fit_inputs(self._wishes(wish, files), rules)
            inputs.update(wish["extra"])
            missing(inputs, required)
        return inputs

    def _fal(self, job, wish, service):
        real = wish["base"] == HOMES["fal"]
        try:
            rules = input_rules(service.json((FAL_SCHEMA if real else service.base + "/openapi.json?endpoint_id=") + urllib.parse.quote(wish["model"], safe="/"), auth=False, follow=True))
        except VideoError:
            rules = None

        def send(data):
            mime, end = file_type(data)
            told = service.json(FAL_STORE if real else service.base + "/storage", "POST", {"content_type": mime, "file_name": "eidolarium" + end})
            service.open(told["upload_url"], "PUT", data, {"Content-Type": mime}, auth=False, timeout=600).close()
            return told["file_url"]

        told = service.json(service.base + "/" + wish["model"], "POST", self._inputs(wish, rules, send))
        here = "%s/%s/requests/%s" % (service.base, "/".join(wish["model"].split("/")[:2]), urllib.parse.quote(told["request_id"]))
        result, status = service.own(told.get("response_url")) or here, service.own(told.get("status_url")) or here + "/status"
        stop = service.own(told.get("cancel_url")) or here + "/cancel"
        job.state, job.cancel = "waiting", lambda: service.open(stop, "PUT").close()

        def look():
            now = service.json(status)
            if now.get("error"):
                raise VideoError("The service stopped: " + str(now["error"])[:400])
            job.state = "waiting" if now.get("status") == "IN_QUEUE" else "making"
            job.note = "%d before it" % now["queue_position"] if job.state == "waiting" and now.get("queue_position") else ""
            return now.get("status") == "COMPLETED"

        self._wait(job, look)
        return clip_in_answer(service.json(result)), False

    def _replicate(self, job, wish, service):
        model, _, version = wish["model"].partition(":")
        about = service.json(service.base + "/v1/models/" + model)
        latest = about.get("latest_version") or {}
        rules = input_rules(latest.get("openapi_schema") or {})

        def send(data):
            mime, end = file_type(data)
            body, headers = multipart("content", "eidolarium" + end, mime, data)
            return service.json(service.base + "/v1/files", "POST", body, headers, timeout=600)["urls"]["get"]

        inputs = self._inputs(wish, rules, send)
        if version or not about.get("is_official"):
            told = service.json(service.base + "/v1/predictions", "POST", {"version": version or latest["id"], "input": inputs})
        else:
            told = service.json(service.base + "/v1/models/" + model + "/predictions", "POST", {"input": inputs})
        here = service.base + "/v1/predictions/" + urllib.parse.quote(told["id"])
        job.state, job.cancel = "waiting", lambda: service.open(here + "/cancel", "POST", b"").close()

        def look():
            now = service.json(here)
            if now.get("status") in ("failed", "canceled", "aborted"):
                raise VideoError("The service stopped: " + str(now.get("error") or now["status"])[:400])
            job.state = "waiting" if now.get("status") == "starting" else "making"
            return now.get("status") == "succeeded" and [now.get("output")]

        output = self._wait(job, look)[0]
        return clip_in_answer(output, "video"), "delivery"

    def _fetch(self, job, service, url, auth):
        if not url:
            raise VideoError("The service sent no clip back. Is this a video model?")
        job.state, job.note = "fetching", ""
        if auth == "delivery":  # Replicate's own file store asks for the key too
            host = urllib.parse.urlsplit(url).hostname or ""
            auth = host == "replicate.delivery" or host.endswith(".replicate.delivery") or bool(service.own(url))
        path, size = self.folder / job.id, 0
        try:
            with service.open(url, auth=bool(auth), follow=True) as res, path.open("wb") as out:
                whole = res.headers.get("Content-Length")
                while True:
                    part = res.read(1 << 20)
                    if job.stop.is_set():
                        raise Stopped
                    if not part:
                        break
                    size += len(part)
                    if size > MAX_CLIP:
                        raise VideoError("The clip is larger than 512 MB.")
                    out.write(part)
            # A connection that ends early looks like the end of the file.
            if whole and whole.isdigit() and size != int(whole):
                raise VideoError("The clip did not arrive whole.")
            with path.open("rb") as made:
                mime = file_type(made.read(16))[0]
            if not mime.startswith("video/"):
                raise VideoError("The service sent a picture, not a clip.")
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        job.file, job.mime = path, mime
