"""tools/import_resolume.py: a Resolume composition becomes an Eidolarium show package."""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT))

import import_resolume as ir  # noqa: E402
from accounts import clip_digest as server_digest  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures"
HAVE_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))
HAVE_NODE = bool(shutil.which("node"))


def layer(index, name="", opacity=None, blend="Add", effects=()):
    params = '<Params name="Params"><Param name="Name" T="STRING" default="Layer #" value="%s"/></Params>' % name if name else ""
    op = ('<ParamRange name="Opacity" T="DOUBLE" default="0.5" value="%s"/>' % opacity) if opacity is not None else ""
    fx = "".join('<RenderPass name="%s" type="Effect"/>' % e for e in ("Transform",) + tuple(effects))
    return (
        '<Layer uniqueId="%d" layerIndex="%d">%s<VideoTrack name="VideoTrack"><Params name="Params">%s</Params>'
        '<RenderPass name="RenderPassChain" type="RenderPassChain">%s</RenderPass>'
        '<ChoosableMixer name="Blend"><RenderPass name="%s" type="%s" baseType="Mixer"/></ChoosableMixer>'
        "</VideoTrack></Layer>" % (100 + index, index, params, op, fx, blend, blend)
    )


def clip(layer_index, column, name, source="", effects=(), speed=None, synced=False, direction=None, mode=None, blend=None):
    tparams = ""
    if speed is not None:
        tparams += '<ParamRange name="Speed" T="DOUBLE" default="1" value="%s"/>' % speed
    if direction is not None:
        tparams += '<ParamChoice name="PlayDirection" T="INT32" default="2" value="%d"/>' % direction
    if mode is not None:
        tparams += '<ParamChoice name="PlayMode" T="INT32" default="0" value="%d"/>' % mode
    if synced:
        tparams += '<Param name="TempoSynced" T="BOOL" default="0" value="1"/>'
    fx = "".join('<RenderPass name="%s" type="Effect"/>' % e for e in ("Transform",) + tuple(effects))
    mixer = '<ChoosableMixer name="Blend"><RenderPass name="%s" type="%s"/></ChoosableMixer>' % (blend, blend) if blend else '<ChoosableMixer name="Blend"/>'
    if source == "generator":
        primary = '<PrimarySource><VideoSource name="VideoSource" type="GeneratorVideoSource"/></PrimarySource>'
    elif source:
        primary = ('<PrimarySource><VideoSource name="VideoSource" type="VideoFormatReaderSource">'
                   '<VideoFormatReaderSource fileName="%s"/></VideoSource></PrimarySource>' % source)
    else:
        primary = ""
    return (
        '<Clip name="Clip" layerIndex="%d" columnIndex="%d"><Params name="Params">'
        '<Param name="Name" T="STRING" default="" value="%s"/></Params>'
        '<Transport name="Transport"><Params name="Params"><ParamRange name="Position" T="DOUBLE" default="0" value="0">'
        '<PhaseSourceTransportTimeline name="PhaseSourceTransportTimeline"><Params name="Params">%s</Params>'
        '<Beats_double name="Beats_double" numManualBeats="16"/></PhaseSourceTransportTimeline></ParamRange></Params></Transport>'
        '<VideoTrack name="VideoTrack"><RenderPass name="RenderPassChain" type="RenderPassChain">%s</RenderPass>%s%s</VideoTrack></Clip>'
        % (layer_index, column, name, tparams, fx, mixer, primary)
    )


def composition(layers, clips, width=3200, height=1080):
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<Composition name="Composition" numDecks="1" currentDeckIndex="0">'
        '<versionInfo name="Resolume Arena" majorVersion="7" minorVersion="20" microVersion="1"/>'
        '<CompositionInfo name="Test Pack" width="%d" height="%d"/>%s'
        '<Deck name="Deck" deckIndex="0"><Params name="Params"><Param name="Name" T="STRING" value="multi"/></Params>%s</Deck>'
        "</Composition>" % (width, height, "".join(layers), "".join(clips))
    )


# A pack moved from where it was made: the stored paths point at C:\Packs\Test Pack.
STORED = "C:\\Packs\\Test Pack\\Media\\loops\\"
SAMPLE = composition(
    [
        layer(0, "BACKGROUND", 0.5),
        layer(1),  # nothing importable: left out
        layer(2, "Masks", 1, "Multiply", effects=("Mirror",)),
        layer(3, "Odd", 1, "Luma Key"),
    ],
    [
        clip(0, 0, "magenta", STORED + "magenta.webm", effects=("HueRotate", "Levels"), speed=2),
        clip(0, 2, "rgb", STORED + "rgb.webm", synced=True, direction=0),
        clip(1, 0, "Strobe", effects=("Strobe",)),
        clip(1, 1, "Polkadot", "generator"),
        clip(2, 0, "mask", STORED + "mask.png", blend="Screen"),
        clip(2, 1, "magenta again", STORED + "magenta.webm", mode=1, speed=10),
        clip(3, 0, "alpha", STORED + "alpha.mov"),
        clip(3, 1, "gone", STORED + "gone.mov"),
    ],
)


class ParseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.avc = self.tmp / "Test Pack.avc"
        self.avc.write_text(SAMPLE, encoding="utf-8")

    def test_layers_and_clips(self):
        comp = ir.parse_composition(self.avc)
        self.assertEqual((comp["name"], comp["width"], comp["height"], comp["deck"]), ("Test Pack", 3200, 1080, "multi"))
        self.assertEqual(comp["program"], "Resolume Arena 7.20.1")
        self.assertEqual([l["name"] for l in comp["layers"]], ["BACKGROUND", "", "Masks", "Odd"])
        self.assertEqual(comp["layers"][0]["opacity"], 0.5)
        self.assertEqual(comp["layers"][1]["opacity"], 1.0, "a layer with no saved opacity is fully up")
        self.assertEqual(comp["layers"][2]["blend"], "Multiply")
        self.assertEqual(comp["layers"][2]["effects"], ["Mirror"], "Transform is left out")
        kinds = {(c["layer"], c["column"]): c["kind"] for c in comp["clips"]}
        self.assertEqual(kinds[(1, 0)], "effect")
        self.assertEqual(kinds[(1, 1)], "generator")
        self.assertEqual(kinds[(0, 0)], "file")
        first = comp["clips"][0]
        self.assertEqual((first["speed"], first["effects"]), (2.0, ["HueRotate", "Levels"]))
        rgb = next(c for c in comp["clips"] if c["name"] == "rgb")
        self.assertTrue(rgb["tempo_synced"])
        self.assertEqual((rgb["direction"], rgb["beats"]), (0, 16.0))

    def test_not_a_composition(self):
        bad = self.tmp / "bad.avc"
        bad.write_text("<Other/>")
        with self.assertRaises(ir.ImportError_):
            ir.parse_composition(bad)
        with self.assertRaises(ir.ImportError_):
            ir.parse_composition(self.avc, deck="nope")

    def test_media_found_after_the_folder_moved(self):
        media = self.tmp / "Media" / "loops"
        media.mkdir(parents=True)
        (media / "magenta.webm").write_bytes(b"x")
        elsewhere = self.tmp / "other"
        elsewhere.mkdir()
        (elsewhere / "Mask.PNG").write_bytes(b"x")
        finder = ir.MediaFinder(self.avc)
        self.assertEqual(finder.find(STORED + "magenta.webm"), media / "magenta.webm")
        self.assertEqual(finder.find(STORED + "mask.png"), elsewhere / "Mask.PNG", "by name, any case")
        self.assertIsNone(finder.find(STORED + "gone.mov"))
        self.assertEqual(finder.find(str(media / "magenta.webm")), media / "magenta.webm")

    def test_resolution_and_layer_filter(self):
        self.assertEqual(ir.pick_resolution(3200, 1080), "dual")
        self.assertEqual(ir.pick_resolution(1920, 1080), "full")
        self.assertEqual(ir.pick_resolution(3840, 2160), "uhd")
        self.assertEqual(ir.pick_resolution(1080, 1920), "portrait")
        self.assertEqual(ir.pick_resolution(2048, 2048), "dome")
        self.assertEqual(ir._layer_filter("1-3, 9"), {0, 1, 2, 8})
        with self.assertRaises(ir.ImportError_):
            ir._layer_filter("all")

    def test_digest_matches_the_studio(self):
        path = FIXTURES / "clip-magenta.webm"
        with open(path, "rb") as f:
            self.assertEqual(ir.clip_digest(path), server_digest(f.read, path.stat().st_size))
        big = self.tmp / "big.bin"
        big.write_bytes(bytes(range(256)) * (ir.CLIP_CHUNK // 256 * 2 + 3))
        with open(big, "rb") as f:
            self.assertEqual(ir.clip_digest(big), server_digest(f.read, big.stat().st_size))


@unittest.skipUnless(HAVE_FFMPEG, "needs ffmpeg and ffprobe")
class ImportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        pack = self.tmp / "Moved Pack"
        media = pack / "Media" / "loops"
        media.mkdir(parents=True)
        shutil.copy(FIXTURES / "clip-magenta.webm", media / "magenta.webm")
        shutil.copy(FIXTURES / "media-rgb.webm", media / "rgb.webm")
        ff = ["ffmpeg", "-v", "error", "-y"]
        # A still with alpha, and a QuickTime clip with alpha (as DXV packs have).
        subprocess.run(ff + ["-f", "lavfi", "-i", "color=c=white@0.5:s=96x54,format=rgba", "-frames:v", "1", str(media / "mask.png")], check=True)
        subprocess.run(ff + ["-f", "lavfi", "-i", "testsrc2=s=128x72:d=1:r=30,format=rgba,colorchannelmixer=aa=0.6",
                             "-c:v", "qtrle", str(media / "alpha.mov")], check=True)
        self.avc = pack / "Moved Pack.avc"
        self.avc.write_text(SAMPLE, encoding="utf-8")
        self.out = self.tmp / "out" / "moved.zip"
        self.out.parent.mkdir()

    def run_import(self, *extra):
        args = ir.parser().parse_args([str(self.avc), "-o", str(self.out), "--jobs", "2", "--vp9-speed", "8", "--preset", "ultrafast", *extra])
        return ir.run(args, log=lambda *_: None)

    def test_package(self):
        result = self.run_import()
        with zipfile.ZipFile(self.out) as z:
            names = z.namelist()
            self.assertEqual(names[0], "show.eidolarium.json")
            self.assertTrue(all(i.compress_type == zipfile.ZIP_STORED for i in z.infolist()))
            show = json.loads(z.read("show.eidolarium.json"))
            clips = {n.split("/")[1].split(".")[0] for n in names if n.startswith("clips/")}
            for digest in clips:
                ext = next(n for n in names if n.startswith("clips/" + digest + ".") and not n.endswith(".json"))
                data = z.read(ext)
                path = self.tmp / "check.bin"
                path.write_bytes(data)
                self.assertEqual(ir.clip_digest(path), digest, "each clip is stored under its studio hash")
                meta = json.loads(z.read("clips/%s.json" % digest))
                self.assertEqual(meta["type"], "video/webm" if ext.endswith(".webm") else "video/mp4")
        self.assertEqual(len(clips), 4, "magenta is converted once for two slots")
        self.assertEqual(show["format"], "eidolarium")
        self.assertEqual(show["resolution"], "dual")
        grid = show["clipGrid"]
        self.assertEqual(grid["columns"], 3)
        self.assertEqual([l.get("name") for l in grid["layers"]], ["BACKGROUND", "Masks", "Odd"], "empty layer 2 is left out")
        self.assertEqual([l["blend"] for l in grid["layers"]], ["lighter", "multiply", "lighter"])
        self.assertEqual(grid["layers"][0]["opacity"], 0.5)
        first = grid["layers"][0]["slots"][0]
        self.assertEqual(first["opts"], {"fit": "fit", "speed": 2.0})
        self.assertTrue(first["name"].endswith(".mp4"), "no alpha: H.264")
        self.assertEqual(grid["layers"][0]["slots"][1], None)
        self.assertEqual(grid["layers"][0]["slots"][2]["opts"], {"fit": "fit"}, "BPM sync plays at 1x")
        mask = grid["layers"][1]["slots"][0]
        self.assertTrue(mask["name"].endswith(".webm"), "alpha: VP9 WebM")
        self.assertEqual(mask["opts"]["blend"], "screen")
        self.assertAlmostEqual(mask["duration"], ir.STILL_SECONDS, delta=0.2)
        again = grid["layers"][1]["slots"][1]
        self.assertEqual(again["hash"], first["hash"])
        self.assertEqual(again["opts"], {"fit": "fit", "speed": 4.0, "end": "pingpong"})
        self.assertTrue(grid["layers"][2]["slots"][0]["name"].endswith(".webm"))
        self.assertIsNone(grid["layers"][2]["slots"][1])

        report = result["report"]
        text = result["report_path"].read_text()
        self.assertEqual(len(report["missing"]), 1)
        self.assertIn("gone.mov", report["missing"][0])
        self.assertEqual(len(report["skipped"]), 2, "the Strobe effect clip and the generator")
        self.assertTrue(any("Luma Key" in n for n in report["notes"]))
        self.assertTrue(any("BPM-synced" in n for n in report["notes"]))
        self.assertTrue(any("backwards" in n for n in report["notes"]))
        self.assertTrue(any("10.00x" in n for n in report["notes"]))
        self.assertTrue(any("HueRotate, Levels" in e for e in report["effects"]))
        self.assertTrue(any("Mirror" in e for e in report["effects"]))
        self.assertIn("Resolume layer 3 (Masks) is Eidolarium layer 2.", report["moved"])
        self.assertIn("Missing media", text)

        # A second run reuses the converted clips.
        cache = self.out.with_name("moved-clips")
        before = {p.name: p.stat().st_mtime_ns for p in cache.iterdir()}
        self.run_import()
        self.assertEqual({p.name: p.stat().st_mtime_ns for p in cache.iterdir()}, before)

        if HAVE_NODE:
            self.check_in_the_studio(self.out)

    def check_in_the_studio(self, package):
        """The studio's own code reads the package and the show."""
        script = """
import { readFile } from 'node:fs/promises';
import { readZip, PACKAGE_SHOW } from './show-package.js';
import { clipDigest } from './media-assets.js';
import { readShow } from './project.js';
const file = new Blob([await readFile(process.argv[1])]);
const entries = await readZip(file);
const show = await readShow(await entries.find((e) => e.name === PACKAGE_SHOW).blob.text());
let clips = 0;
for (const e of entries) {
  const m = /^clips\\/([0-9a-f]{64})\\.(webm|mp4)$/.exec(e.name);
  if (!m) continue;
  if ((await clipDigest(e.blob)) !== m[1]) throw new Error('hash mismatch ' + e.name);
  clips++;
}
console.log(JSON.stringify({ clips, layers: show.clipGrid.layers.length, columns: show.clipGrid.layers[0].slots.length,
  names: show.clipGrid.layers.map((l) => l.name ?? null), first: show.clipGrid.layers[0].slots[0].opts }));
"""
        out = subprocess.run(["node", "--input-type=module", "-e", script, str(package)], cwd=ROOT,
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr)
        seen = json.loads(out.stdout.strip().splitlines()[-1])
        self.assertEqual(seen, {"clips": 4, "layers": 3, "columns": 3, "names": ["BACKGROUND", "Masks", "Odd"],
                                "first": {"fit": "fit", "speed": 2}})

    def test_keep_empty_layers_and_filter(self):
        self.run_import("--keep-empty-layers", "--layers", "1-2", "--fit", "fill", "--max-width", "32")
        with zipfile.ZipFile(self.out) as z:
            show = json.loads(z.read("show.eidolarium.json"))
        grid = show["clipGrid"]
        self.assertEqual(len(grid["layers"]), 4, "every Resolume layer, so numbers match")
        self.assertEqual(grid["columns"], 3)
        self.assertEqual(grid["layers"][0]["slots"][0]["width"], 32)
        self.assertNotIn("opts", grid["layers"][1]["slots"][0] or {})
        self.assertIsNone(grid["layers"][2]["slots"][0], "layer 3 was not asked for")

    def test_ycgco_colours(self):
        """DXV's high quality frames are full range YCgCo; browsers need BT.709."""
        red = bytes([64, 64, 255])  # Y, Cg, Co of full red
        for pix, alpha in (("yuv420p", False), ("yuva420p", True)):
            w, h = 64, 32
            frame = bytes([red[0]]) * (w * h) + bytes([red[1]]) * (w * h // 4) + bytes([red[2]]) * (w * h // 4)
            if alpha:
                frame += bytes([200]) * (w * h // 2) + bytes([0]) * (w * h // 2)
            src = self.tmp / (pix + ".mkv")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", pix, "-s", "%dx%d" % (w, h), "-i", "-",
                            "-vf", "setparams=colorspace=ycgco", "-c:v", "ffv1", str(src)], input=frame, check=True)
            info = ir.probe("ffprobe", src)
            self.assertEqual((info["color_space"], info["alpha"]), ("ycgco", alpha))
            args = ir.parser().parse_args(["x", "--crf", "1", "--alpha-crf", "1", "--vp9-speed", "8"])
            out, _ = ir.convert("ffmpeg", src, info, False, args, self.tmp)
            decoder = ["-c:v", "libvpx-vp9"] if alpha else []
            raw = subprocess.run(["ffmpeg", "-v", "error", *decoder, "-i", str(out), "-frames:v", "1", "-pix_fmt", "rgba",
                                  "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
            got = raw[(8 * w + 32) * 4:][:4]
            for value, want in zip(got, (255, 0, 0, 200 if alpha else 255)):
                self.assertAlmostEqual(value, want, delta=6, msg="%s %r" % (pix, list(got)))
            self.assertEqual(ir.probe("ffprobe", out)["color_space"], "bt709")
            if alpha:
                self.assertLess(raw[(24 * w + 32) * 4 + 3], 6)

    def test_too_big_for_a_package(self):
        old = ir.ZIP_LIMIT
        ir.ZIP_LIMIT = 1000
        try:
            with self.assertRaises(ir.ImportError_) as cm:
                self.run_import()
            self.assertIn("--max-width", str(cm.exception))
        finally:
            ir.ZIP_LIMIT = old
        self.assertFalse(self.out.exists())


if __name__ == "__main__":
    unittest.main()
