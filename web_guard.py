"""Browser security headers and reverse-proxy trust, shared by the studio and
remote servers. Standard library only."""
import ipaddress
import urllib.parse

# Sent with every response.
BASELINE_HEADERS = (
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
    # The studio uses the camera, microphone, MIDI, screens, motion sensors and
    # USB (a Helios laser DAC); only what no page needs is switched off.
    ("Permissions-Policy", "geolocation=(), payment=(), usb=(self)"),
)


def _policy(**changes):
    rules = {
        "default-src": "'self'",
        "script-src": "'self'",
        "style-src": "'self' 'unsafe-inline'",
        "img-src": "'self' data: blob:",
        "media-src": "'self' data: blob:",
        "font-src": "'self' data: blob:",
        "connect-src": "'self'",
        "worker-src": "'self' blob:",
        "frame-src": "'self'",
        "object-src": "'none'",
        "base-uri": "'none'",
        "form-action": "'self'",
        "frame-ancestors": "'self'",
    }
    rules.update({key.replace("_", "-"): value for key, value in changes.items()})
    return "; ".join("%s %s" % rule for rule in rules.items())


# Studio pages. MilkDrop presets are compiled to functions as they load, which
# needs 'unsafe-eval'; scripts from other sites and inline scripts stay blocked.
# Stream, audio and Audiotheca addresses are typed in by the user, often plain
# HTTP on the same network, so connections and media are not limited to a list.
STUDIO_POLICY = _policy(
    script_src="'self' 'unsafe-eval'",
    img_src="'self' data: blob: http: https:",
    media_src="'self' data: blob: http: https:",
    connect_src="'self' data: blob: http: https: ws: wss:",
)
# The sign-in page, the phone remote and a client's plan need none of that, and nothing may frame them.
PLAIN_POLICY = _policy(frame_ancestors="'none'")
# Where the scripts of a show run (script-sandbox.js): nothing but their own code.
SCRIPT_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval'; worker-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
PLAIN_PAGES = frozenset(("/login.html", "/control.html", "/stage.html", "/guest.html", "/plan-view.html"))


def page_policy(url_path):
    """The Content-Security-Policy for a page address, or None for other files."""
    path = urllib.parse.unquote(urllib.parse.urlsplit(url_path).path).lower()
    if not path.endswith((".html", "/")):
        return None
    if path == "/script-sandbox.html":
        return SCRIPT_POLICY
    return PLAIN_POLICY if path in PLAIN_PAGES else STUDIO_POLICY


def send_security_headers(handler, policy=None):
    for name, value in BASELINE_HEADERS:
        handler.send_header(name, value)
    handler.send_header("X-Frame-Options", "DENY" if policy is PLAIN_POLICY else "SAMEORIGIN")
    if policy:
        handler.send_header("Content-Security-Policy", policy)


def parse_proxies(text):
    """Networks from a comma or space separated list. Raises ValueError on a bad entry."""
    return tuple(ipaddress.ip_network(part, strict=False) for part in (text or "").replace(",", " ").split())


def _address(text):
    try:
        ip = ipaddress.ip_address(text.strip())
    except ValueError:
        return None
    return getattr(ip, "ipv4_mapped", None) or ip


def client_address(peer, forwarded, proxies):
    """Who sent a request. X-Forwarded-For is written by the sender, so it is read
    only when the connection comes from a proxy the operator named, and then from
    the right, up to the first address that is not one of those proxies."""
    trusted = lambda ip: any(ip.version == net.version and ip in net for net in proxies)
    current = _address(peer)
    if current is None:
        return peer
    for hop in reversed((forwarded or "").split(",")):
        if not trusted(current):
            break
        hop = _address(hop)
        if hop is None:
            break
        current = hop
    return str(current)

