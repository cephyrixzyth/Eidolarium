#!/usr/bin/env python3
"""Build the Microsoft Store package (.msix). Standard library only.

    py -3 tools/build-store.py OUTPUT-FOLDER                 the folder and the package (Windows)
    python3 tools/build-store.py OUTPUT-FOLDER --stage-only  only the folder the package is made of

The package holds the committed files of this checkout, Python for Windows and
a small starter program, so nothing else has to be installed. Packing needs the
Windows SDK (makepri, makeappx) and the C# compiler that comes with Windows; the
Windows app workflow on GitHub has both. The package is not signed: the Store
signs it. store/identity.json must hold the names Partner Center gave the app.
See docs/microsoft-store.md.
"""
import argparse
import importlib.util
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
from xml.sax.saxutils import escape

REPO = pathlib.Path(__file__).resolve().parent.parent
STORE = REPO / "store"
sys.path[:0] = [str(REPO), str(REPO / "tools")]
import updater  # noqa: E402
import windows_python  # noqa: E402

# Not needed to run the studio.
LEFT_OUT = (".github/", "store/", "tests/", "unraid/", "companion/", "docs/history/")
LEFT_OUT_FILES = {"Dockerfile", ".dockerignore", ".gitignore", "eslint.config.mjs", "ruff.toml", "Launch Eidolarium.command", updater.KEY_FILE}


def portable():
    spec = importlib.util.spec_from_file_location("build_portable", REPO / "tools" / "build-portable.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def store_version(number):
    """The Store wants four parts, a first part above 0 and a last part of 0. The
    first is one more than ours for good, so 0.5.0 is 1.5.0.0 and 1.0.0 is 2.0.0.0."""
    parts = updater.parse(number)
    if not parts:
        raise SystemExit("VERSION does not hold a version like 1.2.3.")
    return "%d.%d.%d.0" % (parts[0] + 1, parts[1], parts[2])


def identity(path=STORE / "identity.json"):
    out = json.loads(path.read_text(encoding="utf-8"))
    if not re.fullmatch(r"[A-Za-z0-9.-]{3,50}", out["name"]) or not out["publisher"].startswith("CN=") or not out["publisherName"]:
        raise SystemExit("store/identity.json needs name, publisher (CN=...) and publisherName, as Partner Center shows them.")
    return out


def reserved(who):
    return "Unreserved" not in who["name"] + who["publisher"]


def manifest(who, number):
    text = (STORE / "AppxManifest.xml").read_text(encoding="utf-8")
    for key, value in {**who, "version": store_version(number)}.items():
        text = text.replace("{{%s}}" % key, escape(value, {'"': "&quot;"}))
    return text


def stage(folder, files, python):
    """Everything in the package but the starter program and the resource index."""
    for rel in files:
        if rel.startswith(LEFT_OUT) or rel in LEFT_OUT_FILES:
            continue
        target = folder / "studio" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO / rel, target)
    (folder / "studio" / "install.json").write_text('{"kind": "store"}\n', encoding="utf-8")
    windows_python.unpack(python, folder / "python")
    shutil.copytree(STORE / "Assets", folder / "Assets")
    (folder / "AppxManifest.xml").write_text(manifest(identity(), updater.version(REPO)), encoding="utf-8")


def sdk_tool(name):
    found = shutil.which(name)
    if found:
        return found
    kits = pathlib.Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Windows Kits" / "10" / "bin"
    tools = sorted(kits.glob("10.*/x64/" + name), key=lambda p: [int(n) for n in re.findall(r"\d+", p.parent.parent.name)])
    if not tools:
        raise SystemExit("%s was not found. Install the Windows SDK." % name)
    return str(tools[-1])


def pack(folder, package, work):
    compiler = pathlib.Path(os.environ["WINDIR"]) / "Microsoft.NET" / "Framework64" / "v4.0.30319" / "csc.exe"

    def run(*command):
        subprocess.run([str(c) for c in command], check=True, stdout=subprocess.DEVNULL if "makeappx" in str(command[0]) else None)
    run(compiler, "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/win32icon:%s" % (STORE / "eidolarium.ico"),
        "/out:%s" % (folder / "Eidolarium.exe"), STORE / "Eidolarium.cs")
    # Lets Windows pick the logo that fits the screen. Only the logos are indexed.
    config, logos = work / "priconfig.xml", work / "logos"
    shutil.copytree(folder / "Assets", logos / "Assets")
    run(sdk_tool("makepri.exe"), "createconfig", "/cf", config, "/dq", "en-US", "/pv", "10.0.0", "/o")
    # One resource file: the default config would split the scales into packs of their own.
    config.write_text(re.sub(r"<packaging>.*?</packaging>", "", config.read_text(encoding="utf-8"), flags=re.S), encoding="utf-8")
    run(sdk_tool("makepri.exe"), "new", "/pr", logos, "/cf", config, "/mn", folder / "AppxManifest.xml", "/of", folder / "resources.pri", "/o")
    run(sdk_tool("makeappx.exe"), "pack", "/o", "/d", folder, "/p", package)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("output", type=pathlib.Path, help="a new or empty folder outside this checkout")
    parser.add_argument("--stage-only", action="store_true", help="do not pack; works on any system")
    parser.add_argument("--allow-dirty", action="store_true", help="build even with uncommitted changes")
    parser.add_argument("--without-depth", action="store_true", help="leave out the depth effect runtime and model")
    args = parser.parse_args(argv)
    out = args.output.resolve()
    if out == REPO or REPO in out.parents:
        parser.error("Choose a folder outside this checkout.")
    if out.exists() and any(out.iterdir()):
        parser.error("%s is not empty." % out)
    build = portable()
    files = build.studio_files(args.allow_dirty)
    if not args.without_depth:
        if not all((REPO / rel).is_file() for rel in build.DEPTH_FILES):
            raise SystemExit("Run tools/fetch-depth.py first, or pass --without-depth.")
        files = sorted({*files, *build.DEPTH_FILES})
    folder = out / "package"
    stage(folder, files, windows_python.fetch())
    if not args.stage_only:
        package = out / ("Eidolarium-v%s-store.msix" % updater.version(REPO))
        work = out / "work"
        work.mkdir()
        pack(folder, package, work)
        shutil.rmtree(work)
        print("Wrote %s (%.0f MB)." % (package, package.stat().st_size / 1e6))
    if not reserved(identity()):
        print("store/identity.json still has stand-in names, so the Store will not take this package yet.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
