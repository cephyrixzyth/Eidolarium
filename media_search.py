"""Searches free media libraries for the studio and fetches what was chosen:
Wikimedia Commons (pictures and clips) and Openverse (pictures). Only files a
search returned can be fetched, only from the libraries' own hosts."""
import html
import json
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

COMMONS = "https://commons.wikimedia.org/w/api.php"
OPENVERSE = "https://api.openverse.org/v1/images/"
HOSTS = {"upload.wikimedia.org", "live.staticflickr.com", "api.openverse.org"}
AGENT = "EidolariumStudio/1.0 (visual performance software)"
MAX_ANSWER = 4 << 20
MAX_THUMB = 2 << 20
MAX_FILE = 200 << 20
MAX_KEPT = 400
PICTURES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
VIDEOS = {"video/webm", "video/mp4", "video/ogg", "application/ogg"}


def plain(value, limit=200):
    """Text out of the HTML the libraries put in their fields."""
    text = re.sub(r"<[^>]*>", " ", value) if isinstance(value, str) else ""
    return re.sub(r"\s+", " ", html.unescape(text)).strip()[:limit]


def web(value):
    """An http(s) address that is safe to show as a link, or ''."""
    if isinstance(value, str) and value.startswith("//"):
        value = "https:" + value
    return value[:500] if isinstance(value, str) and re.match(r"https?://[^\s\"'<>]+$", value) else ""


def allowed(url, hosts):
    try:
        parts = urllib.parse.urlsplit(url)
        return parts.scheme == "https" and parts.hostname in hosts and parts.port in (None, 443)
    except ValueError:
        return False


class _SameHosts(urllib.request.HTTPRedirectHandler):
    def __init__(self, hosts):
        self.hosts = hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl, self.hosts):
            raise urllib.error.URLError("the library pointed to another site")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def commons_items(answer):
    pages = (answer.get("query") or {}).get("pages") or []
    out = []
    for page in sorted(pages, key=lambda p: p.get("index", 0)):
        info = (page.get("videoinfo") or [{}])[0]
        mime, meta = info.get("mime"), info.get("extmetadata") or {}
        field = lambda key: (meta.get(key) or {}).get("value")  # noqa: E731
        if mime in PICTURES:
            kind, url, thumb = "image", info.get("url"), info.get("thumburl")
            # The library's own 1920-wide copy is plenty and far smaller.
            if mime != "image/gif" and (info.get("width") or 0) > 1920 and thumb and "/330px-" in thumb:
                url = thumb.replace("/330px-", "/1920px-")
        elif mime in VIDEOS and info.get("duration"):
            kind, url, thumb = "video", info.get("url"), info.get("thumburl")
            copies = [d for d in info.get("derivatives") or [] if str(d.get("type", "")).startswith(("video/webm", "video/mp4")) and 0 < (d.get("height") or 0) <= 1080]
            if copies:
                url = max(copies, key=lambda d: d["height"]).get("src")
        else:
            continue
        licence = plain(field("LicenseShortName"), 80)
        if not licence or not web(url) or not web(thumb):
            continue
        out.append({
            "kind": kind, "library": "Wikimedia Commons", "url": web(url), "thumb": web(thumb),
            "title": plain(re.sub(r"^File:|\.\w{2,4}$", "", page.get("title", ""))) or "Untitled",
            "by": plain(field("Artist")), "licence": licence, "licenceUrl": web(field("LicenseUrl")),
            "page": web(info.get("descriptionurl")), "seconds": info.get("duration") if kind == "video" else None,
            "width": info.get("width"), "height": info.get("height"),
        })
    return out


def openverse_items(answer):
    out = []
    for r in answer.get("results") or []:
        code = str(r.get("license") or "").lower()
        name = {"cc0": "CC0", "pdm": "Public domain"}.get(code) or ("CC " + code.upper() if code else "")
        if not name or not web(r.get("url")):
            continue
        if code != "pdm" and r.get("license_version"):
            name += " " + str(r["license_version"])[:8]
        out.append({
            "kind": "image", "library": "Openverse", "url": web(r["url"]), "thumb": web(r.get("thumbnail")) or web(r["url"]),
            "title": plain(r.get("title")) or "Untitled", "by": plain(r.get("creator")), "licence": name,
            "licenceUrl": web(r.get("license_url")), "page": web(r.get("foreign_landing_url")), "seconds": None,
            "width": r.get("width"), "height": r.get("height"),
        })
    return out


class MediaSearch:
    def __init__(self, commons=COMMONS, openverse=OPENVERSE, hosts=HOSTS, allow=None):
        self.commons, self.openverse, self.hosts = commons, openverse, set(hosts)
        self.allow = allow or (lambda url: allowed(url, self.hosts))
        self.found, self.next, self.lock = {}, 1, threading.Lock()

    def _open(self, url, timeout):
        request = urllib.request.Request(url, headers={"User-Agent": AGENT})
        return urllib.request.build_opener(_SameHosts(self.hosts)).open(request, timeout=timeout)

    def _json(self, base, query):
        with self._open(base + "?" + urllib.parse.urlencode(query), 20) as res:
            body = res.read(MAX_ANSWER + 1)
        if len(body) > MAX_ANSWER:
            raise ValueError("too long")
        answer = json.loads(body)
        if not isinstance(answer, dict):
            raise ValueError("no object")
        return answer

    def search(self, data):
        """{ok, items} for {query, kind: image|video, library, page}, or {ok, error}."""
        data = data if isinstance(data, dict) else {}
        words, kind, page = data.get("query"), data.get("kind"), data.get("page", 0)
        if not isinstance(words, str) or not words.strip():
            return {"ok": False, "error": "Type what to look for."}
        words = words.strip()[:200]
        page = page if isinstance(page, int) and 0 <= page <= 20 else 0
        try:
            if data.get("library") == "openverse" and kind != "video":
                items = openverse_items(self._json(self.openverse, {"q": words, "page": page + 1, "page_size": 20, "license_type": "commercial,modification"}))
            else:
                items = commons_items(self._json(self.commons, {
                    "action": "query", "format": "json", "formatversion": 2, "generator": "search", "gsrnamespace": 6,
                    "gsrsearch": words + (" filetype:video" if kind == "video" else " filetype:bitmap"), "gsrlimit": 24, "gsroffset": page * 24,
                    "prop": "videoinfo", "viprop": "url|mime|size|extmetadata|derivatives", "viurlwidth": 330,
                    "viextmetadatafilter": "LicenseShortName|LicenseUrl|Artist",
                }))
        except urllib.error.HTTPError as e:
            return {"ok": False, "error": "The library answered %d. Try again in a moment." % e.code}
        except (urllib.error.URLError, OSError) as e:
            return {"ok": False, "error": "The library could not be reached (%s)." % getattr(e, "reason", e)}
        except (ValueError, KeyError, TypeError, AttributeError):
            return {"ok": False, "error": "The library's answer could not be read."}
        shown = []
        with self.lock:
            for item in items:
                if not self.allow(item["url"]) or not self.allow(item["thumb"]):
                    continue
                key = str(self.next)
                self.next += 1
                self.found[key] = item
                shown.append(dict({k: v for k, v in item.items() if k not in ("url", "thumb")}, id=key))
            while len(self.found) > MAX_KEPT:
                self.found.pop(next(iter(self.found)))
        return {"ok": True, "items": shown}

    def fetch(self, key, thumb=False):
        """(mime, bytes) of a found file, or (None, why not)."""
        with self.lock:
            item = self.found.get(key)
        if item is None:
            return None, "Search again; this result has expired."
        most = MAX_THUMB if thumb else MAX_FILE
        try:
            with self._open(item["thumb" if thumb else "url"], 60) as res:
                mime = (res.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if mime not in (PICTURES if thumb or item["kind"] == "image" else VIDEOS):
                    return None, "The library sent something that is not a picture or a clip."
                body = res.read(most + 1)
        except urllib.error.HTTPError as e:
            return None, "The library answered %d." % e.code
        except (urllib.error.URLError, OSError) as e:
            return None, "The file could not be fetched (%s)." % getattr(e, "reason", e)
        if len(body) > most:
            return None, "The file is larger than %d MB." % (most >> 20)
        return mime, body
