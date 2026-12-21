"""Installs from before the rename to Eidolarium keep working (legacy.py)."""
import contextlib
import io
import json
import os
import pathlib
import re
import socket
import ssl
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import accounts
import bridge
import launch
import legacy
import tls_cert


def make_old_tls(folder):
    """A certificate folder as v0.4.0 wrote it."""
    old_name = lambda common, organization=legacy.OLD_NAME: real_name(common, organization)
    real_name = tls_cert._name
    with mock.patch.multiple(tls_cert, CA_NAME=legacy.OLD_CA_NAME, _name=old_name, FILES=legacy.OLD_TLS_FILES):
        tls_cert.ensure_self_signed(folder, ["studio.test"], log=lambda m: None)
    state = pathlib.Path(folder) / legacy.OLD_TLS_FILES[4]
    data = json.loads(state.read_text())
    del data["ca_name"]  # v0.4.0 did not record it.
    state.write_text(json.dumps(data))
    return (pathlib.Path(folder) / legacy.OLD_TLS_FILES[0]).read_bytes()


def handshake(cert, key, ca):
    """True when a device that trusts only `ca` accepts the server."""
    server, client = tls_cert.server_context(cert, key), ssl.create_default_context(cadata=ca.decode())
    a, b, c, d = ssl.MemoryBIO(), ssl.MemoryBIO(), None, None
    c = client.wrap_bio(a, b, server_hostname="studio.test")
    d = server.wrap_bio(b, a, server_side=True)
    for _ in range(4):
        for side in (c, d):
            with contextlib.suppress(ssl.SSLWantReadError):
                side.do_handshake()
    return c.version() is not None and bool(c.getpeercert())


class SettingsTest(unittest.TestCase):
    def setUp(self):
        legacy._told.clear()

    def test_old_setting_works_and_says_so_once(self):
        err = io.StringIO()
        with mock.patch.dict(os.environ, {"PRISM_TLS": "on"}, clear=True), contextlib.redirect_stderr(err):
            self.assertEqual(legacy.env("TLS"), "on")
            self.assertEqual(legacy.env("TLS"), "on")
        self.assertEqual(err.getvalue().count("EIDOLARIUM_TLS"), 1)

    def test_new_setting_wins_but_an_empty_one_does_not(self):
        with mock.patch.dict(os.environ, {"PRISM_TLS": "old", "EIDOLARIUM_TLS": "new"}, clear=True):
            self.assertEqual(legacy.env("TLS"), "new")
        with mock.patch.dict(os.environ, {"PRISM_TLS": "old", "EIDOLARIUM_TLS": ""}, clear=True), \
                contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(legacy.env("TLS"), "old")
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(legacy.env("TLS", "x"), "x")

    def test_docker_default_never_beats_a_chosen_folder(self):
        with mock.patch.dict(os.environ, {"EIDOLARIUM_DATA_DEFAULT": "/config"}, clear=True):
            self.assertEqual(accounts.default_path(), pathlib.Path("/config/accounts.db"))
        with mock.patch.dict(os.environ, {"EIDOLARIUM_DATA_DEFAULT": "/config", "PRISM_DATA": "/data"}, clear=True), \
                contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(accounts.default_path(), pathlib.Path("/data/accounts.db"))
            self.assertEqual(tls_cert.default_folder(), pathlib.Path("/data/tls"))

    def test_home_folder_is_renamed_with_its_contents(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {}, clear=True), \
                mock.patch.object(pathlib.Path, "home", return_value=pathlib.Path(home)):
            old, new = pathlib.Path(home, ".prism-stage"), pathlib.Path(home, ".eidolarium")
            self.assertEqual(legacy.data_folder(), new)
            old.mkdir()
            (old / "accounts.db").write_text("people")
            with mock.patch.object(pathlib.Path, "rename", side_effect=PermissionError):
                self.assertEqual(legacy.data_folder(), old)
            self.assertEqual(legacy.data_folder(), new)
            self.assertEqual((new / "accounts.db").read_text(), "people")
            old.mkdir()  # Never replaces a new folder that is already in use.
            self.assertEqual(legacy.data_folder(), new)
            self.assertTrue((new / "accounts.db").exists())


class RequestTest(unittest.TestCase):
    def test_old_header_and_cookies(self):
        self.assertEqual(legacy.header({"X-Prism-Bridge": "1"}, "Bridge"), "1")
        self.assertEqual(legacy.header({"X-Prism-Pin": "1", "X-Eidolarium-Pin": "2"}, "Pin"), "2")
        self.assertIsNone(legacy.header({}, "Pin"))
        api = accounts.AccountApi()
        api.server = None
        api.headers = {"Cookie": "prism_session=abc; prism_user=Ana"}
        self.assertEqual(api._token(), "abc")
        api.headers = {"Cookie": "prism_session=abc; eidolarium_session=def"}
        self.assertEqual(api._token(), "def")
        ended = [c.split(";")[0] for c in api._cookies("", "", 0)]
        self.assertEqual(ended, ["eidolarium_session=", "eidolarium_user=", "prism_session=", "prism_user="])

    def test_old_shows_can_be_saved(self):
        for name in ("prism-stage", "eidolarium"):
            self.assertEqual(accounts.valid_show("Set", json.dumps({"format": name, "version": 1})), "Set")
        with self.assertRaises(accounts.AccountError):
            accounts.valid_show("Set", '{"format": "prism-artwork", "version": 1}')

    def test_osc_both_ways(self):
        self.assertEqual(bridge.osc_to_command("/prism/go", [1]), bridge.osc_to_command("/eidolarium/go", [1]))
        self.assertIsNotNone(bridge.osc_to_command("/prism/go", [1]))
        self.assertIsNone(bridge.osc_to_command("/other/go", [1]))
        for tail, args in (("bpm", (128.0,)), ("scene", ("Set / eidolarium/ x",)), ("macro/12", (0.5,)), ("beat", (7,)), ("go", ())):
            self.assertEqual(legacy.old_osc(bridge.osc_message("/eidolarium/" + tail, *args)),
                             bridge.osc_message("/prism/" + tail, *args))

    def test_feedback_is_sent_under_both_names(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.bind(("127.0.0.1", 0))
            sock.settimeout(3)
            hub = bridge.Hub(0)
            try:
                hub.osc.update(enabled=True, outHost="127.0.0.1", outPort=sock.getsockname()[1])
                hub.set_state({"bpm": 128})
                got = [bridge.osc_parse(sock.recv(4096)) for _ in range(2)]
            finally:
                hub.close()
        self.assertEqual([m[0][0] for m in map(list, got)], ["/eidolarium/bpm", "/prism/bpm"])

    def test_sign_in_page_can_load_everything_it_imports(self):
        root, seen, queue = pathlib.Path(accounts.__file__).parent, set(), ["login.js"]
        while queue:
            name = queue.pop()
            seen.add(name)
            queue += [m for m in re.findall(r"""(?:from|import) ['"]\./([\w.-]+)['"]""", (root / name).read_text()) if m not in seen]
        self.assertIn("legacy-names.js", seen)
        self.assertEqual([n for n in sorted(seen) if "/" + n not in accounts.PUBLIC_PATHS], [])

    def test_launcher_still_serves_the_old_certificate_address(self):
        self.assertIn(legacy.OLD_CA_URL, accounts.PUBLIC_PATHS)
        self.assertTrue(launch.WebHandler.server_version.startswith("Eidolarium/"))


class CertificateTest(unittest.TestCase):
    def test_saved_authority_keeps_its_name_and_trust(self):
        with tempfile.TemporaryDirectory() as folder:
            trusted = make_old_tls(folder)
            cert, key, ca = tls_cert.ensure_self_signed(folder, ["studio.test"], log=self.fail)
            self.assertEqual(sorted(p.name for p in pathlib.Path(folder).iterdir()), sorted(tls_cert.FILES))
            self.assertEqual(ca.read_bytes(), trusted)
            self.assertTrue(handshake(cert, key, trusted))
            # A new address needs a new server certificate, still signed by the old authority.
            before = cert.read_bytes()
            cert, key, ca = tls_cert.ensure_self_signed(folder, ["studio.test", "other.test"], log=self.fail)
            self.assertNotEqual(cert.read_bytes(), before)
            self.assertEqual(ca.read_bytes(), trusted)
            self.assertTrue(handshake(cert, key, trusted))

    def test_folder_that_cannot_be_changed(self):
        with tempfile.TemporaryDirectory() as folder:
            trusted = make_old_tls(folder)
            with mock.patch.object(tls_cert.os, "replace", side_effect=PermissionError):
                cert, key, ca = tls_cert.ensure_self_signed(folder, ["studio.test"], log=self.fail)
            self.assertEqual(ca.name, legacy.OLD_TLS_FILES[0])
            self.assertTrue(handshake(cert, key, trusted))

    def test_new_authority_has_the_new_name(self):
        with tempfile.TemporaryDirectory() as folder:
            cert, key, ca = tls_cert.ensure_self_signed(folder, ["studio.test"], log=lambda m: None)
            self.assertIn(b"Eidolarium local CA", ssl.PEM_cert_to_DER_cert(ca.read_text()))
            self.assertTrue(handshake(cert, key, ca.read_bytes()))


if __name__ == "__main__":
    unittest.main()
