"""Names from before the app was called Eidolarium (it was Prism Stage).

Everything new uses the Eidolarium names. This file is the one place on the
server that still knows the old ones, so an install from before the rename keeps
its settings, accounts, saved shows and certificate without any change.
"""
import os
import pathlib
import sys

ENV, OLD_ENV = "EIDOLARIUM_", "PRISM_"
OLD_HOME = ".prism-stage"
OLD_COOKIES = {"eidolarium_session": "prism_session", "eidolarium_user": "prism_user"}
OLD_SHOW_FORMAT = "prism-stage"
OLD_OSC_ROOT = "prism"
OLD_SERVER_TAG = "PrismStage/1 "
OLD_CA_URL = "/prism-stage-ca.crt"
OLD_NAME, OLD_CA_NAME = "Prism Stage", "Prism Stage local CA"
# In the order of tls_cert.FILES.
OLD_TLS_FILES = ("prism-stage-ca.crt", "prism-stage-ca.key", "prism-stage.crt", "prism-stage.key", "prism-stage-tls.json")

_told = set()


def env(name, default=""):
    """The setting EIDOLARIUM_<name>, else the old PRISM_<name>, else default.

    An empty value counts as not set, so a blank field in a Docker template does
    not hide a value saved under the other name.
    """
    value = os.environ.get(ENV + name)
    if value:
        return value
    value = os.environ.get(OLD_ENV + name)
    if value:
        if name not in _told:
            _told.add(name)
            print("%s%s is the old name of this setting and still works. The new name is %s%s."
                  % (OLD_ENV, name, ENV, name), file=sys.stderr, flush=True)
        return value
    return default


def data_folder():
    """Where accounts, saved shows and certificates are kept.

    EIDOLARIUM_DATA_DEFAULT is set by the Docker image. It comes last so that it
    never wins over a folder the person chose under the old name.
    """
    configured = env("DATA") or os.environ.get(ENV + "DATA_DEFAULT")
    if configured:
        return pathlib.Path(configured)
    home = pathlib.Path.home()
    folder, old = home / ".eidolarium", home / OLD_HOME
    if not folder.exists() and old.is_dir():
        try:
            old.rename(folder)
        except OSError:  # In use or read-only: keep using it where it is.
            return old
    return folder


def header(headers, name):
    """X-Eidolarium-<name>, or X-Prism-<name> from a script written before the rename."""
    value = headers.get("X-Eidolarium-" + name)
    return value if value is not None else headers.get("X-Prism-" + name)


def old_osc(message):
    """An OSC message to /eidolarium/... again as /prism/..., with the same arguments."""
    end = message.index(b"\0")
    address = message[:end].replace(b"/eidolarium/", b"/%s/" % OLD_OSC_ROOT.encode(), 1)
    body = message[(end // 4 + 1) * 4:]
    return address + b"\0" * (4 - len(address) % 4) + body
