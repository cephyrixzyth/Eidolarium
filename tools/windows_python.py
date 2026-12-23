"""Python for Windows, to ship next to the studio. Standard library only.

It is the Python Software Foundation's own package from nuget.org, checked
against a pinned hash. Parts the launcher never uses are left out.
"""
import hashlib
import io
import pathlib
import urllib.request
import zipfile

VERSION = "3.13.17"
URL = f"https://api.nuget.org/v3-flatcontainer/python/{VERSION}/python.{VERSION}.nupkg"
SHA256 = "dce409744b088f94c6e37ba41f8100c384c27e029e843237364c602d30d475e5"
SKIP = ("include/", "libs/", "Lib/site-packages/", "Lib/ensurepip/", "Lib/venv/", "Lib/pydoc_data/", "Lib/test/", "Lib/idlelib/",
        "Lib/tkinter/", "Lib/turtledemo/", "Lib/unittest/", "Lib/lib2to3/")


def fetch(url=URL):
    request = urllib.request.Request(url, headers={"User-Agent": "eidolarium-fetch"})
    with urllib.request.urlopen(request, timeout=120) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit("The Python download does not match its pinned hash.")
    return data


def unpack(data, folder):
    """The package's tools/ folder as `folder`."""
    folder = pathlib.Path(folder)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for info in archive.infolist():
            name = info.filename
            rel = name[len("tools/"):]
            if not name.startswith("tools/") or not rel or rel.endswith("/") or rel.startswith(SKIP) or rel.endswith((".pdb", ".pyc")):
                continue
            if ".." in rel.split("/") or "\\" in rel or ":" in rel:
                raise SystemExit("The Python download has a file with a bad name.")
            target = folder / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(info))
