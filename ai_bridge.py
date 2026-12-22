"""What the bridge does for AI: a limit on how fast an assistant may send, and
calls to a language model the user runs (Ollama, LM Studio) or has a key for."""
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

MAX_REPLY = 1 << 20


class Budget:
    """At most `rate` requests a second with bursts of `burst`, and `at_once` open."""

    def __init__(self, rate=10.0, burst=20, at_once=4, now=time.monotonic):
        self.rate, self.burst, self.at_once, self.now = rate, burst, at_once, now
        self.tokens, self.last, self.open = float(burst), now(), 0
        self.lock = threading.Lock()

    def enter(self):
        """'' when the request may go ahead (call leave() after it), or why not."""
        with self.lock:
            t = self.now()
            self.tokens = min(self.burst, self.tokens + (t - self.last) * self.rate)
            self.last = t
            if self.open >= self.at_once:
                return "Too many assistant requests are waiting. Let one finish first."
            if self.tokens < 1:
                return "Too many assistant commands. Send at most %d a second." % self.rate
            self.tokens -= 1
            self.open += 1
            return ""

    def leave(self):
        with self.lock:
            self.open -= 1


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # A redirect could carry the key to another host.
    def redirect_request(self, *args):
        return None


def chat(data, timeout=180):
    """One reply from an OpenAI-style /chat/completions server: {ok, text} or {ok, error}."""
    if not isinstance(data, dict):
        return {"ok": False, "error": "Expected a JSON object."}
    base, model, key, messages = data.get("url"), data.get("model"), data.get("key"), data.get("messages")
    try:
        parts = urllib.parse.urlsplit(base if isinstance(base, str) else "")
        good = parts.scheme in ("http", "https") and parts.hostname and not parts.query and not parts.fragment
    except ValueError:
        good = False
    if not good:
        return {"ok": False, "error": "Enter the model server's address in Settings, for example http://127.0.0.1:11434/v1."}
    if not isinstance(model, str) or not model.strip():
        return {"ok": False, "error": "Enter the model's name in Settings."}
    if not isinstance(messages, list) or not messages:
        return {"ok": False, "error": "There is nothing to send."}
    request = urllib.request.Request(
        base.rstrip("/") + "/chat/completions",
        data=json.dumps({"model": model.strip(), "messages": messages, "stream": False}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    if isinstance(key, str) and key.strip():
        if any(ord(c) < 33 or ord(c) > 126 for c in key.strip()):
            return {"ok": False, "error": "The model server's key has a character that cannot be sent."}
        request.add_header("Authorization", "Bearer " + key.strip())
    try:
        with urllib.request.build_opener(_NoRedirect).open(request, timeout=timeout) as res:
            body = res.read(MAX_REPLY + 1)
        if len(body) > MAX_REPLY:
            return {"ok": False, "error": "The model's answer is too long."}
        text = json.loads(body)["choices"][0]["message"]["content"]
        if not isinstance(text, str):
            raise ValueError("no text")
        return {"ok": True, "text": text}
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read(4096)).get("error")
            detail = detail.get("message") if isinstance(detail, dict) else detail
        except (ValueError, AttributeError, OSError):
            detail = None
        return {"ok": False, "error": "The model server answered %d%s" % (e.code, ": " + str(detail)[:300] if detail else ".")}
    except (ValueError, KeyError, IndexError, TypeError):
        return {"ok": False, "error": "The model server's answer could not be read."}
    except (urllib.error.URLError, OSError) as e:
        return {"ok": False, "error": "The model server did not answer (%s)." % getattr(e, "reason", e)}
