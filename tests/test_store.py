"""The Store package's folder, and signing a release.
Run with  python3 -m unittest tests/test_store.py"""
import importlib.util
import io
import pathlib
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def tool(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), ROOT / "tools" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


store, release = tool("build-store"), tool("sign-release")
import signing  # noqa: E402
import updater  # noqa: E402


class Store(unittest.TestCase):
    def test_versions_always_rise(self):
        got = [store.store_version(v) for v in ("0.5.0", "0.12.3", "1.0.0")]
        self.assertEqual(got, ["1.5.0.0", "1.12.3.0", "2.0.0.0"])

    def test_manifest(self):
        text = store.manifest({"name": "12345Someone.Eidolarium", "publisher": "CN=A&B", "publisherName": 'The "Co"'}, "0.5.0")
        self.assertNotIn("{{", text.split("-->", 1)[1])
        who = ET.fromstring(text)[0]
        self.assertEqual(who.attrib, {"Name": "12345Someone.Eidolarium", "Publisher": "CN=A&B", "Version": "1.5.0.0", "ProcessorArchitecture": "x64"})

    def test_logos_have_their_size(self):
        for name, size in {"StoreLogo": (50, 50), "Square44x44Logo": (44, 44), "Square150x150Logo": (150, 150), "Wide310x150Logo": (310, 150)}.items():
            for scale in (1, 2):
                head = (ROOT / "store" / "Assets" / ("%s.scale-%d00.png" % (name, scale))).read_bytes()[16:24]
                self.assertEqual((int.from_bytes(head[:4], "big"), int.from_bytes(head[4:], "big")), (size[0] * scale, size[1] * scale))

    def test_stage(self):
        fake = io.BytesIO()
        with zipfile.ZipFile(fake, "w") as z:
            for n in ("python.nuspec", "tools/python.exe", "tools/Lib/os.py", "tools/Lib/ensurepip/x.py", "tools/include/a.h"):
                z.writestr(n, "x")
        with tempfile.TemporaryDirectory() as temp:
            folder = pathlib.Path(temp)
            store.stage(folder, ["launch.py", "index.html", "tests/test_store.py", "Dockerfile"], fake.getvalue())
            self.assertEqual(sorted(p.name for p in (folder / "studio").iterdir()), ["index.html", "install.json", "launch.py"])
            self.assertEqual(updater.kind(folder / "studio", {}), "store")
            self.assertEqual(sorted(p.relative_to(folder / "python").as_posix() for p in (folder / "python").rglob("*") if p.is_file()), ["Lib/os.py", "python.exe"])


class Release(unittest.TestCase):
    def test_signature_fits_what_the_updater_asks(self):
        with tempfile.TemporaryDirectory() as temp:
            path = pathlib.Path(temp, "Eidolarium-v1.2.3-portable.zip")
            with zipfile.ZipFile(path, "w") as z:
                z.writestr("eidolarium/VERSION", "1.2.3\n")
            seed = b"k" * 32
            out = release.sign(path, seed)
            digest = __import__("hashlib").sha256(path.read_bytes()).hexdigest()
            self.assertTrue(signing.verify(signing.public_key(seed), updater.signed_text("1.2.3", digest), signing.data(out.read_text(), 64)))
            other = path.rename(path.with_name("Eidolarium-v1.2.4-portable.zip"))
            with self.assertRaises(ValueError):
                release.sign(other, seed)


if __name__ == "__main__":
    unittest.main()
