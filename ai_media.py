"""One picture from an image model the user runs or has a key for: servers with
OpenAI-style /images/generations (LocalAI, OpenAI) or Stable Diffusion WebUI's
/sdapi (AUTOMATIC1111, Forge, SD.Next)."""
import base64
import binascii
import json
import urllib.error
import urllib.parse
import urllib.request

from ai_bridge import _NoRedirect

MAX_PICTURE = 32 << 20
MAX_START = 6 << 20
KINDS = ("openai", "webui")


def picture_type(data):
    if data.startswith(b"\x89PNG"):
        return "image/png"
    if data.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _number(value, low, high, default):
    return min(high, max(low, value)) if isinstance(value, (int, float)) and not isinstance(value, bool) and value == value else default


def request_for(data):
    """(path, body) for a picture request, or an error text."""
    text = data.get("prompt")
    if not isinstance(text, str) or not text.strip():
        return "Type what the picture should show."
    width = int(_number(data.get("width"), 256, 2048, 1024))
    height = int(_number(data.get("height"), 256, 2048, 1024))
    model = data.get("model").strip()[:200] if isinstance(data.get("model"), str) else ""
    if data.get("kind") == "webui":
        body = {
            "prompt": text[:4000], "negative_prompt": str(data.get("avoid") or "")[:2000], "width": width // 8 * 8, "height": height // 8 * 8,
            "steps": int(_number(data.get("steps"), 1, 100, 20)), "seed": int(_number(data.get("seed"), -1, 2**32 - 1, -1)), "batch_size": 1,
        }
        if model:
            body["override_settings"] = {"sd_model_checkpoint": model}
        start = data.get("start")
        if isinstance(start, str) and start:
            body.update(init_images=[start], denoising_strength=_number(data.get("change"), 0, 1, 0.6))
            return "/sdapi/v1/img2img", body
        return "/sdapi/v1/txt2img", body
    if not model:
        return "Enter the picture model's name in Settings."
    avoid = str(data.get("avoid") or "").strip()[:2000]
    body = {"model": model, "prompt": text[:4000] + (" Avoid: " + avoid if avoid else ""), "n": 1, "size": "%dx%d" % (width, height)}
    # GPT image models always answer with the picture itself and refuse the field.
    if not model.startswith("gpt-image"):
        body["response_format"] = "b64_json"
    return "/images/generations", body


def picture_from(answer):
    """The picture's bytes out of either kind of answer."""
    images = answer.get("images")
    text = images[0] if images else answer["data"][0]["b64_json"]
    return base64.b64decode(text.split(",", 1)[-1], validate=True)


def make_picture(data, timeout=300):
    """(mime, bytes), or (None, why not)."""
    if not isinstance(data, dict):
        return None, "Expected a JSON object."
    base, key = data.get("url"), data.get("key")
    try:
        parts = urllib.parse.urlsplit(base if isinstance(base, str) else "")
        good = parts.scheme in ("http", "https") and parts.hostname and not parts.query and not parts.fragment
    except ValueError:
        good = False
    if not good or data.get("kind") not in KINDS:
        return None, "Enter the picture server's address in Settings, for example http://127.0.0.1:7860."
    made = request_for(data)
    if isinstance(made, str):
        return None, made
    path, body = made
    request = urllib.request.Request(base.rstrip("/") + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    if isinstance(key, str) and key.strip():
        if any(ord(c) < 33 or ord(c) > 126 for c in key.strip()):
            return None, "The picture server's key has a character that cannot be sent."
        request.add_header("Authorization", "Bearer " + key.strip())
    try:
        with urllib.request.build_opener(_NoRedirect).open(request, timeout=timeout) as res:
            raw = res.read(MAX_PICTURE * 4 // 3 + 65536)
        picture = picture_from(json.loads(raw))
        mime = picture_type(picture)
        if mime is None:
            return None, "The picture server sent something that is not a PNG, JPEG or WebP picture."
        return mime, picture
    except urllib.error.HTTPError as e:
        try:
            told = json.loads(e.read(4096))
            detail = told.get("error") or told.get("detail")
            detail = detail.get("message") if isinstance(detail, dict) else detail
        except (ValueError, AttributeError, OSError):
            detail = None
        return None, "The picture server answered %d%s" % (e.code, ": " + str(detail)[:300] if detail else ".")
    except (ValueError, KeyError, IndexError, TypeError, AttributeError, binascii.Error):
        return None, "The picture server's answer could not be read."
    except (urllib.error.URLError, OSError) as e:
        return None, "The picture server did not answer (%s)." % getattr(e, "reason", e)
