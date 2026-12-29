"""The language an administrator chose for everyone. Standard library only.

People can still pick their own in Settings. language.json in the data folder
keeps the choice; EIDOLARIUM_LANGUAGE (or --language) is where it starts. The
studio, the sign-in page, the phone remote and the guest page all ask for it.
"""
import json
import os
import pathlib
import re
import threading

from account_error import AccountError

ROOT = pathlib.Path(__file__).resolve().parent
FILE = "language.json"
CODE_RE = re.compile(r"auto|[a-z]{2}(?:-(?:[A-Z]{2}|[A-Z][a-z]{3}))?")
# What the pages load to show another language, for the servers with a list of files.
ASSETS = {
    "languages.js": "text/javascript",
    "interface-language.js": "text/javascript",
    **{"words/" + p.name: "application/json" for p in sorted((ROOT / "words").glob("*.json"))},
}


def clean(code):
    """The code, '' for American English, or None when it is neither."""
    if code in ("", None):
        return ""
    return code if isinstance(code, str) and CODE_RE.fullmatch(code) else None


class SiteLanguage:
    def __init__(self, data=None, start=""):
        self.data = pathlib.Path(data) if data else None
        self.lock = threading.Lock()
        self.code = clean(start) or ""
        try:
            kept = clean(json.loads((self.data / FILE).read_text("utf-8")).get("language")) if self.data else None
            if kept is not None:
                self.code = kept
        except (OSError, ValueError, AttributeError):
            pass

    def choose(self, data):
        code = clean(data.get("language")) if isinstance(data, dict) and "language" in data else None
        if code is None:
            raise AccountError("That is not a language of the studio.")
        with self.lock:
            if self.data:
                try:
                    self.data.mkdir(parents=True, exist_ok=True)
                    fresh = self.data / (FILE + ".new")
                    fresh.write_text(json.dumps({"language": code}), "utf-8")
                    os.replace(fresh, self.data / FILE)
                except OSError as exc:
                    raise AccountError("The language could not be saved (%s)." % exc, 500)
            self.code = code
        return self.info()

    def info(self):
        return {"language": self.code}


# launch.py puts the real one here; every server of this process answers from it.
site = SiteLanguage()
