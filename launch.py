#!/usr/bin/env python3
"""Serve Eidolarium and open its local studio. Standard library only."""
import argparse
import functools
import io
import http.server
import os
import pathlib
import signal
import ssl
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import urllib.request
import webbrowser

import updater

if __name__ == "__main__":
    # A waiting update goes in before anything else of the studio is loaded.
    _code = updater.command_line(sys.argv[1:])
    if _code is not None:
        sys.exit(_code)
    if updater.Updates().at_start():
        updater.run_again()

from accounts import AccountApi, default_path as default_accounts_path, open_store
import autostart
import backups
from bridge import Hub, StudioApi
import legacy
import omt_link
import player_check
import site_language
import tls_cert
from tls_server import TlsServer
import video_out
import wallpaper
import web_guard

ROOT = pathlib.Path(__file__).resolve().parent

# Only runtime assets are served. Everything else under the checkout (.git,
# tests, tools, the launcher, archived history, ignored or untracked files) is
# refused, so a page on another origin probing loopback learns nothing more.
RUNTIME_SUFFIXES = frozenset((".html",".js",".mjs",".css",".json",".webp",".svg",".png",".jpg",".jpeg",".ttf",".woff",".woff2",".zip"))
RUNTIME_DIRS = {
    # directory: (suffixes allowed, whether subfolders are served)
    "docs": (frozenset((".md",".webp",".png",".jpg",".jpeg",".svg")), False),
    "evidence": (frozenset((".webp",".png",".jpg",".jpeg",".svg",".json")), False),
    "examples": (frozenset((".json",".milk",".milk2",".flame",".png",".webp",".jpg",".jpeg")), True),
    "fonts": (frozenset((".ttf",".woff",".woff2")), False),
    "library": (frozenset((".json",)), True),
    "words": (frozenset((".json",)), False),
    "preset-thumbs": (frozenset((".avif",)), False),
    "thumbs": (frozenset((".webp",)), False),
    "vendor": (frozenset((".js",)), False),
}
# Person detection for camera effects: the MediaPipe runtime and its models.
RUNTIME_FILES = frozenset((
    "vendor/mediapipe/vision_bundle.mjs",
    "vendor/mediapipe/vision_wasm_internal.js",
    "vendor/mediapipe/vision_wasm_internal.wasm",
    "vendor/mediapipe/selfie_segmenter.tflite",
    "vendor/mediapipe/pose_landmarker_lite.task",
    "vendor/mediapipe/blaze_face_short_range.tflite",
    "vendor/mediapipe/gesture_recognizer.task",
    "vendor/mediapipe/face_landmarker.task",
    "vendor/mediapipe/efficientdet_lite0.tflite",
    # Reading printed text from the camera: Tesseract and its English data.
    "vendor/tesseract/tesseract.esm.min.js",
    "vendor/tesseract/worker.min.js",
    "vendor/tesseract/tesseract-core-simd-lstm.wasm.js",
    "vendor/tesseract/eng.traineddata.gz",
    # Vector animations (Lottie).
    "vendor/lottie-light-canvas-5.13.0.min.js",
    # The stars, constellations and Messier objects of the real sky.
    "vendor/sky-0.7.35.json",
    # Unpacks light sequence files.
    "vendor/fzstd-0.1.1.mjs",
    # Compressed 3D models (three.js loads this decoder by itself).
    "vendor/draco/draco_wasm_wrapper.js",
    "vendor/draco/draco_decoder.wasm",
    # The second MilkDrop player: projectM (tools/projectm/build.sh).
    "vendor/projectm/projectm.js",
    "vendor/projectm/projectm.wasm",
    # KTX2 textures of 3D models (three.js loads this by itself too).
    "vendor/basis/basis_transcoder.js",
    "vendor/basis/basis_transcoder.wasm",
    # Depth effects: ONNX Runtime Web and Depth Anything V2 Small (tools/fetch-depth.py).
    "vendor/onnxruntime/ort.webgpu.bundle.min.mjs",
    "vendor/onnxruntime/ort-wasm-simd-threaded.asyncify.mjs",
    "vendor/onnxruntime/ort-wasm-simd-threaded.asyncify.wasm",
    "vendor/depth-anything/model.onnx",
))

def runtime_asset(url_path):
    """Return the served file for a request path, or None when it is not a runtime asset."""
    path = urllib.parse.unquote(urllib.parse.urlsplit(url_path).path)
    if "\\" in path or "\0" in path:
        return None
    parts = [p for p in path.split("/") if p]
    if not parts:
        parts = ["index.html"]
    if any(p.startswith(".") for p in parts):
        return None
    suffix = pathlib.PurePosixPath(parts[-1]).suffix.lower()
    if "/".join(parts) in RUNTIME_FILES:
        pass
    elif len(parts) == 1:
        if suffix not in RUNTIME_SUFFIXES:
            return None
    else:
        rule = RUNTIME_DIRS.get(parts[0])
        if rule is None or suffix not in rule[0] or (len(parts) > 2 and not rule[1]):
            return None
    target = ROOT.joinpath(*parts)
    try:
        resolved = target.resolve(strict=True)
    except (OSError, RuntimeError):
        return None
    if not resolved.is_file() or not resolved.is_relative_to(ROOT):
        return None
    return resolved

class WebHandler(AccountApi, http.server.SimpleHTTPRequestHandler):
    server_version = "Eidolarium/1"
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js":"text/javascript", ".mjs":"text/javascript", ".webp":"image/webp", ".avif":"image/avif", ".wasm":"application/wasm", ".tflite":"application/octet-stream", ".task":"application/octet-stream", ".onnx":"application/octet-stream"}
    def send_head(self):
        ca = getattr(self.server, "ca_pem", None)
        if ca and urllib.parse.urlsplit(self.path).path in ("/" + tls_cert.CA_FILE, legacy.OLD_CA_URL):
            # The self-signed CA, so phones and tablets can install it and trust the studio.
            self.send_response(200)
            self.send_header("Content-Type", "application/x-x509-ca-cert")
            self.send_header("Content-Disposition", 'attachment; filename="%s"' % tls_cert.CA_FILE)
            self.send_header("Content-Length", str(len(ca)))
            self.end_headers()
            return io.BytesIO(ca)
        if runtime_asset(self.path) is None:
            self.send_error(404, "Not found")
            return None
        return super().send_head()
    def list_directory(self, path):
        self.send_error(404, "Not found")
        return None
    def do_GET(self):
        if not self.handle_account("GET"):
            super().do_GET()
    def do_HEAD(self):
        if not self.handle_account("HEAD"):
            super().do_HEAD()
    def do_POST(self):
        if not self.handle_account("POST"):
            self.send_error(404, "Not found")
    def end_headers(self):
        self.send_header("Cache-Control","no-cache")
        web_guard.send_security_headers(self, web_guard.page_policy(getattr(self, "path", "")))
        super().end_headers()
    def log_message(self, fmt, *args):
        if args and str(args[1] if len(args)>1 else "")[:1] in ("4","5"):
            super().log_message(fmt,*args)

class StudioHandler(StudioApi, WebHandler):
    def do_GET(self):
        if not (self.handle_account("GET") or self.handle_api("GET")):
            http.server.SimpleHTTPRequestHandler.do_GET(self)
    def do_POST(self):
        if not (self.handle_account("POST") or self.handle_api("POST")):
            self.send_error(404, "Not found")

class LocalServer(TlsServer):
    # Leave room for cold browser module loads while live inputs are polling.
    request_queue_size = 32
    ca_pem = None

def tls_context(args, parser):
    """The TLS server context the options ask for, or None for plain HTTP."""
    mode = (args.tls or "").strip().lower()
    if args.tls_cert or args.tls_key:
        if not (args.tls_cert and args.tls_key):
            parser.error("--tls-cert and --tls-key go together.")
        if mode in ("", "on", "cert", "file"):
            mode = "cert"
        else:
            parser.error("--tls %s cannot be used with --tls-cert/--tls-key." % args.tls)
    if mode in ("", "off", "0", "false", "no", "none"):
        return None, None
    try:
        if mode == "cert":
            return tls_cert.server_context(args.tls_cert, args.tls_key), None
        if mode not in ("self-signed", "selfsigned", "self", "on", "1", "true", "yes"):
            parser.error("--tls is off, self-signed, or omitted with --tls-cert and --tls-key.")
        names = [n for n in (args.tls_names or "").replace(",", " ").split() if n]
        if args.host not in ("0.0.0.0", "::", "127.0.0.1"):
            names.insert(0, args.host)
        folder = args.tls_dir or tls_cert.default_folder()
        try:
            cert, key, ca = tls_cert.ensure_self_signed(folder, names)
        except PermissionError:
            # Usually a Docker volume the container user cannot write. Serve
            # HTTPS anyway, with a certificate that lasts until the next restart.
            folder = pathlib.Path(tempfile.gettempdir()) / ("eidolarium-tls-%d" % os.getpid())
            print("Cannot write certificates to %s, so they last until a restart. Make that folder writable to keep them."
                  % (args.tls_dir or tls_cert.default_folder()), file=sys.stderr, flush=True)
            cert, key, ca = tls_cert.ensure_self_signed(folder, names)
        return tls_cert.server_context(cert, key), ca.read_bytes()
    except (OSError, ssl.SSLError, ValueError) as exc:
        parser.exit(1, "Cannot start HTTPS (%s).\n" % exc)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=4863)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--web-only", action="store_true", help="Serve the browser studio without the hardware bridge.")
    parser.add_argument("--host", default="127.0.0.1")
    env = legacy.env
    parser.add_argument("--tls", default=env("TLS", ""), metavar="MODE",
        help="HTTPS: 'self-signed' makes a local certificate authority and certificate; 'off' (default) serves plain HTTP. Env EIDOLARIUM_TLS.")
    parser.add_argument("--tls-cert", default=env("TLS_CERT", ""), metavar="PEM", help="Certificate chain for HTTPS. Env EIDOLARIUM_TLS_CERT.")
    parser.add_argument("--tls-key", default=env("TLS_KEY", ""), metavar="PEM", help="Private key for --tls-cert. Env EIDOLARIUM_TLS_KEY.")
    parser.add_argument("--tls-names", default=env("TLS_NAMES", ""), metavar="NAMES",
        help="Extra host names and IP addresses for the self-signed certificate, comma separated. Env EIDOLARIUM_TLS_NAMES.")
    parser.add_argument("--tls-dir", default="", metavar="DIR",
        help="Where the self-signed files are kept. Default: $EIDOLARIUM_DATA/tls or ~/.eidolarium/tls.")
    parser.add_argument("--accounts", action="store_true", default=env("ACCOUNTS", "").strip().lower() in ("1", "on", "true", "yes"),
        help="Ask everyone to sign in, and keep each person's shows on this server. Env EIDOLARIUM_ACCOUNTS=on.")
    parser.add_argument("--signup", default=env("SIGNUP", "off"), metavar="MODE",
        help="With --accounts, whether people can make their own account on the sign-in page: off (default), "
             "approve (an administrator lets each one in) or on. Env EIDOLARIUM_SIGNUP.")
    parser.add_argument("--accounts-db", default="", metavar="FILE",
        help="Where accounts and saved shows are kept. Default: $EIDOLARIUM_DATA/accounts.db or ~/.eidolarium/accounts.db.")
    parser.add_argument("--backups", default=env("BACKUPS", ""), metavar="FOLDER",
        help="Where automatic backups go, best on another disk. Default: backups, beside the studio's other data. Env EIDOLARIUM_BACKUPS.")
    parser.add_argument("--language", default=env("LANGUAGE", ""), metavar="CODE",
        help="The language for everyone until an administrator chooses one in Settings, such as es-MX, or 'auto' for the language of each browser. Env EIDOLARIUM_LANGUAGE.")
    parser.add_argument("--bridge-lan", action="store_true",
        default=env("BRIDGE", "").strip().lower() in ("lan", "on", "1", "true", "yes"),
        help="Run the hardware bridge (lights, OSC, Link, NDI, projectors) for signed-in studio pages on "
             "other computers too. Needs --accounts. Overrides --web-only. Env EIDOLARIUM_BRIDGE=lan.")
    parser.add_argument("--trusted-proxies", default=env("TRUSTED_PROXIES", ""), metavar="ADDRESSES",
        help="Addresses or networks of your reverse proxy, comma separated, such as 172.17.0.1 or 172.16.0.0/12. "
             "Failed sign-ins are then counted per visitor instead of per proxy. Env EIDOLARIUM_TRUSTED_PROXIES.")
    parser.add_argument("--show", default="", metavar="FILE",
        help="Open this show file or show package and run it from its first cue. The show saved in the browser is left alone.")
    parser.add_argument("--ndi-discovery", default=env("NDI_DISCOVERY", ""), metavar="ADDRESS",
        help="An NDI discovery server, for networks where NDI devices can't find each other. Env EIDOLARIUM_NDI_DISCOVERY.")
    parser.add_argument("--omt-discovery", default=env("OMT_DISCOVERY", ""), metavar="ADDRESS",
        help="An OMT discovery server, such as 10.0.0.5:6399, instead of the network's own way of finding sources. Env EIDOLARIUM_OMT_DISCOVERY.")
    parser.add_argument("--kiosk", action="store_true",
        help="Show only the program, full screen, in a Chrome, Edge or Chromium window that is opened again when it closes. EIDOLARIUM_BROWSER names another browser.")
    parser.add_argument("--app", action="store_true",
        help="Open the studio in a window of its own, and stop when that window closes. Needs Chrome, Edge or Chromium.")
    parser.add_argument("--wallpaper", nargs="?", const="primary", default="", metavar="DISPLAY",
        help="Show the program behind the desktop icons: on the main display, on display 2, 3 and so on, or across all of them. Windows, and Linux with X11.")
    parser.add_argument("--screensaver", type=float, default=0, metavar="MINUTES",
        help="Show the program over all displays once nobody has used this computer for so many minutes, until someone does.")
    parser.add_argument("--look", default="", metavar="NAME", help="The look for --wallpaper and --screensaver. Without it, or a --show, the looks change by themselves.")
    parser.add_argument("--change", type=int, default=60, metavar="SECONDS", help="How long each look stays with --wallpaper and --screensaver. Default: 60.")
    parser.add_argument("--sound", default="desktop" if sys.platform == "win32" else "pulse", choices=("desktop", "mic", "pulse"),
        help="What --wallpaper and --screensaver move to: the computer's own sound (Windows), the microphone, or a steady pulse.")
    parser.add_argument("--log", default="", metavar="FILE", help="Write messages to this file instead of the terminal. It starts empty each time.")
    parser.add_argument("--check-player", default="", metavar="FOLDER",
        help="Start only when this signed player is exactly as it was signed (tools/build-player.py --sign).")
    parser.add_argument("--update", action="store_true", help="Update a portable copy to the newest release now, and exit.")
    parser.add_argument("--undo-update", action="store_true", help="Go back to the version before the last update, and exit.")
    parser.add_argument("--allow-shutdown", action="store_true",
        help="Let the show schedule shut this computer down, after a minute in which it can be called off.")
    parser.add_argument("--start-at-login", action="store_true",
        help="From now on, start with these same options when you sign in to this computer.")
    parser.add_argument("--no-start-at-login", action="store_true", help="Stop starting when you sign in, and exit.")
    args=parser.parse_args()
    if args.log:
        try:
            log_path = pathlib.Path(args.log).expanduser()
            log_path.parent.mkdir(parents=True, exist_ok=True)
            sys.stdout = sys.stderr = open(log_path, "w", encoding="utf-8", buffering=1)
        except OSError as exc:
            parser.error("--log: %s" % exc)
    if args.check_player:
        problems = player_check.check(args.check_player, signed=True)
        if problems:
            print("This player is not as it was signed, so it does not start:\n  " + "\n  ".join(problems[:20])
                  + ("\n  and %d more" % (len(problems) - 20) if len(problems) > 20 else ""), file=sys.stderr)
            return 3
    if args.no_start_at_login:
        gone = autostart.remove()
        print("Removed %s." % gone if gone else "Eidolarium was not set to start when you sign in.")
        return 0
    if args.ndi_discovery:
        try:
            video_out.use_discovery_server(args.ndi_discovery, pathlib.Path(env("DATA", "") or pathlib.Path.home() / ".eidolarium") / "ndi")
        except (ValueError, OSError) as exc:
            parser.error("--ndi-discovery: %s" % exc)
    if args.omt_discovery:
        try:
            omt_link.LIBRARY.use_discovery_server(args.omt_discovery)
        except ValueError as exc:
            parser.error("--omt-discovery: %s" % exc)
    boot_show = None
    if args.show:
        boot_show = pathlib.Path(args.show).expanduser()
        if not boot_show.is_file():
            parser.error("--show: there is no file %s" % boot_show)
        if boot_show.stat().st_size > autostart.MAX_SHOW:
            parser.error("--show: the file is larger than 2 GB.")
    behind = bool(args.wallpaper or args.screensaver)
    browser = autostart.find_browser() if args.kiosk or args.app or behind else None
    if behind:
        if args.kiosk or args.app or args.no_browser or args.web_only or args.accounts:
            parser.error("--wallpaper and --screensaver do not go with --kiosk, --app, --no-browser, --web-only or --accounts.")
        if not browser:
            parser.error("--wallpaper and --screensaver need Chrome, Edge or Chromium on this computer, or EIDOLARIUM_BROWSER with the path of one.")
        if args.screensaver and not 0.1 <= args.screensaver <= 1440:
            parser.error("--screensaver: use between 0.1 and 1440 minutes.")
        if args.wallpaper:
            try:
                args.wallpaper = wallpaper.parse_screen(args.wallpaper)
            except ValueError as exc:
                parser.error("--wallpaper: %s" % exc)
            if wallpaper.kind_of() in wallpaper.NO_WALLPAPER:
                parser.error("--wallpaper: " + wallpaper.NO_WALLPAPER[wallpaper.kind_of()])
    if args.app and (args.kiosk or args.no_browser or args.web_only):
        parser.error("--app does not go with --kiosk, --no-browser or --web-only.")
    if args.app and not browser:
        parser.error("--app needs Chrome, Edge or Chromium on this computer, or EIDOLARIUM_BROWSER with the path of one.")
    if args.kiosk and (args.no_browser or args.web_only):
        parser.error("--kiosk opens a browser here, so it does not go with --no-browser or --web-only.")
    if args.kiosk and not browser:
        parser.error("--kiosk needs Chrome, Edge or Chromium on this computer, or EIDOLARIUM_BROWSER with the path of one.")
    if args.start_at_login:
        command = autostart.rerun_command(sys.argv[1:], ROOT / "launch.py")
        print("Starts when you sign in: %s\n  %s" % (autostart.install(command, ROOT), autostart.shown(command)), flush=True)
    try:
        proxies = web_guard.parse_proxies(args.trusted_proxies)
    except ValueError as exc:
        parser.error("--trusted-proxies: %s" % exc)
    if args.bridge_lan:
        if not args.accounts:
            parser.error("LAN bridge mode needs sign-in: add --accounts (Docker: EIDOLARIUM_ACCOUNTS=on).")
        args.web_only = False
    elif not args.web_only and args.host != "127.0.0.1":
        parser.error("A non-loopback bind requires --web-only, or --bridge-lan with --accounts.")
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")
    tls, ca_pem = tls_context(args, parser)
    scheme = "https" if tls else "http"
    url=f"{scheme}://{args.host}:{args.port}/"
    accounts = None
    if args.accounts:
        try:
            accounts = open_store(args.accounts_db or default_accounts_path(),
                                  env("ADMIN_USER", "").strip(), env("ADMIN_PASSWORD", ""),
                                  log=lambda m: print(m, flush=True), signup=args.signup)
        except Exception as exc:  # A bad admin name or password, or an unwritable folder.
            parser.exit(1, "Cannot start sign-in (%s).\n" % exc)
    base = WebHandler if args.web_only else StudioHandler
    extra = {"accounts": accounts, "proxies": proxies} if accounts else {}
    if args.bridge_lan:
        extra["lan"] = True
    handler_class = type(base.__name__, (base,), extra) if extra else base
    handler=functools.partial(handler_class,directory=str(ROOT))
    data = pathlib.Path(env("DATA", "") or pathlib.Path.home() / ".eidolarium")
    app_command = autostart.app_command(browser, autostart.start_url(url, boot_show, False), data / "app-browser") if args.app else None
    try:
        server=LocalServer((args.host,args.port),handler)
        server.tls, server.ca_pem = tls, ca_pem
    except OSError as exc:
        if args.web_only:
            print(f"Cannot serve {url} ({exc}).", file=sys.stderr)
            return 1
        try:
            probe = ssl._create_unverified_context() if tls else None
            with urllib.request.urlopen(url,timeout=1,context=probe) as response:
                own = response.headers.get("Server","").startswith(("Eidolarium/1 ", legacy.OLD_SERVER_TAG))
        except (OSError,ValueError):
            own = False
        if own:
            if app_command: subprocess.Popen(app_command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            elif not args.no_browser: webbrowser.open(url)
            print("Eidolarium is already running at "+url)
            return 0
        print(f"Cannot serve {url} ({exc}). Choose another port using --port.",file=sys.stderr)
        return 1
    updates = updater.Updates()
    updates.hold()
    again = threading.Event()
    def stop(restart=False):
        if restart:
            again.set()
        threading.Thread(target=server.shutdown, daemon=True).start()
    if site_language.clean(args.language) is None:
        print("%r is not a language code, so the studio starts in English." % args.language, file=sys.stderr)
    site_language.site = site_language.SiteLanguage(legacy.data_folder(), args.language)
    hub = None if args.web_only else Hub(args.port)
    if hub is not None:
        StudioApi.hub = hub
        hub.boot_show = boot_show
        hub.updates = updates
        hub.restart = lambda: stop(restart=True)
        hub.power.allowed = args.allow_shutdown and not args.bridge_lan
        # With sign-in on, phones sign in to the remote with an account, not the PIN.
        hub.accounts = accounts
    keep = {"folder": args.backups, "log": lambda m: print(m, flush=True)}
    if accounts is not None:
        accounts.backups = backups.ServerBackups(accounts, **keep)
        accounts.backups.start()
    elif hub is not None:
        hub.backups = backups.ComputerBackups(legacy.data_folder(), **keep)
    kiosk = None
    windows = []
    if behind:
        page = url + wallpaper.query(args.change, args.sound, boot_show, args.look)
        folder, say = pathlib.Path(env("DATA", "") or pathlib.Path.home() / ".eidolarium"), lambda m: print(m, flush=True)
        if args.wallpaper:
            windows.append(wallpaper.Wallpaper(wallpaper.window_command(browser, page, wallpaper.profile_folder(folder, "wallpaper")), args.wallpaper, log=say))
        if args.screensaver:
            command = wallpaper.window_command if wallpaper.kind_of() in ("win32", "x11") else autostart.kiosk_command
            windows.append(wallpaper.ScreenSaver(command(browser, page, wallpaper.profile_folder(folder, "screensaver")), "all", args.screensaver, log=say))
        for window in windows:
            threading.Timer(.25, window.start).start()
    elif args.kiosk:
        profile = pathlib.Path(env("DATA", "") or pathlib.Path.home() / ".eidolarium") / "kiosk-browser"
        kiosk = autostart.Kiosk(autostart.kiosk_command(browser, autostart.start_url(url, boot_show, True), profile), log=lambda m: print(m, flush=True))
        threading.Timer(.25, kiosk.start).start()
    elif app_command:
        window = autostart.AppWindow(app_command, lambda: hub.studio_streams, stop, log=lambda m: print(m, flush=True),
                                     opened=bool(os.environ.pop("EIDOLARIUM_RESTARTED", "")))
        threading.Timer(.25, window.start).start()
    elif not args.no_browser and not args.web_only and not os.environ.pop("EIDOLARIUM_RESTARTED", ""):
        threading.Timer(.25,lambda:webbrowser.open(autostart.start_url(url, boot_show, False))).start()
    if ca_pem:
        print("HTTPS uses a self-signed certificate. To trust it, install "+url+tls_cert.CA_FILE+" on each device.",flush=True)
    if args.bridge_lan:
        print("LAN bridge mode: signed-in studio pages on other computers can drive the lights, OSC, Link, NDI and projectors."
              + ("" if tls else " Turn on HTTPS (EIDOLARIUM_TLS) or use an HTTPS proxy so sign-in is not sent in plain text."), flush=True)
    print("Eidolarium is ready at "+url+"  |  Ctrl+C stops the server.",flush=True)
    # Asked to stop (docker stop, a service manager), it tidies up as with Ctrl+C.
    if threading.current_thread() is threading.main_thread():
        signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        updates.started()  # Everything is up, so a new version has proved itself.
        with server: server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if kiosk is not None:
            kiosk.stop()
        for window in windows:
            window.stop()
        if hub is not None:
            hub.close()
        if accounts is not None:
            accounts.backups.close()
            accounts.close()  # Writes down shows that are being edited together.
        updates.release_hold()
    if again.is_set():
        os.environ["EIDOLARIUM_RESTARTED"] = "1"  # The open page finds the new launcher by itself.
        updater.run_again()
    return 0

if __name__=="__main__":
    sys.exit(main())
