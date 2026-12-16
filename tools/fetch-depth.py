#!/usr/bin/env python3
"""Download the depth effect runtime and model into vendor/. Standard library only.

Depth effects run Depth Anything V2 Small (Apache-2.0) with ONNX Runtime Web
(MIT). Neither is kept in Git: the runtime is about 29 MB and the model about
100 MB. Release builds (the container image and the portable zip) run this
first, so the files ship with every release and the studio never downloads
anything while it runs.

    python3 tools/fetch-depth.py                 runtime and model
    python3 tools/fetch-depth.py --runtime-only  runtime only (CI tests use a stand-in model)
    python3 tools/fetch-depth.py --check         report what is installed, download nothing

Every download is checked against a pinned hash before it is installed.
"""
import argparse
import base64
import hashlib
import io
import pathlib
import sys
import tarfile
import urllib.request

REPO = pathlib.Path(__file__).resolve().parent.parent
RUNTIME_DIR = REPO / "vendor" / "onnxruntime"
MODEL_DIR = REPO / "vendor" / "depth-anything"

RUNTIME_VERSION = "1.31.1"
RUNTIME_URL = f"https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-{RUNTIME_VERSION}.tgz"
RUNTIME_SHA512 = "5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw=="
# The WebGPU build also runs on the CPU (WebAssembly) where WebGPU is missing.
RUNTIME_FILES = ("ort.webgpu.bundle.min.mjs", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm")

MODEL_REPO = "onnx-community/depth-anything-v2-small"
MODEL_REVISION = "4472b7362082ad9968fee890ca0f1e5aca36b93d"
MODEL_URL = f"https://huggingface.co/{MODEL_REPO}/resolve/{MODEL_REVISION}/onnx/model.onnx"
MODEL_SHA256 = "afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c"
MODEL_FILE = "model.onnx"


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "prism-stage-fetch"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def install(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".part")
    temp.write_bytes(data)
    temp.replace(path)
    print(f"  {path.relative_to(REPO)}  {len(data) / 1e6:.1f} MB")


def runtime():
    print(f"ONNX Runtime Web {RUNTIME_VERSION}")
    archive = fetch(RUNTIME_URL)
    digest = base64.b64encode(hashlib.sha512(archive).digest()).decode()
    if digest != RUNTIME_SHA512:
        raise SystemExit(f"The ONNX Runtime download does not match its pinned hash ({digest}).")
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for name in RUNTIME_FILES:
            install(RUNTIME_DIR / name, tar.extractfile(f"package/dist/{name}").read())


def model(allow_unpinned):
    print(f"Depth Anything V2 Small ({MODEL_REPO}@{MODEL_REVISION})")
    if not MODEL_SHA256 and not allow_unpinned:
        raise SystemExit("The model hash is not pinned yet. Pass --allow-unpinned to fetch it anyway and print its hash.")
    data = fetch(MODEL_URL)
    digest = hashlib.sha256(data).hexdigest()
    if MODEL_SHA256 and digest != MODEL_SHA256:
        raise SystemExit(f"The model download does not match its pinned hash ({digest}).")
    if not MODEL_SHA256:
        print(f"  sha256 {digest} (not pinned)")
    install(MODEL_DIR / MODEL_FILE, data)


def status():
    for path in [*(RUNTIME_DIR / name for name in RUNTIME_FILES), MODEL_DIR / MODEL_FILE]:
        state = f"{path.stat().st_size / 1e6:.1f} MB" if path.is_file() else "missing"
        print(f"{path.relative_to(REPO)}: {state}")
    return all(path.is_file() for path in [*(RUNTIME_DIR / n for n in RUNTIME_FILES), MODEL_DIR / MODEL_FILE])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--runtime-only", action="store_true", help="skip the model")
    parser.add_argument("--check", action="store_true", help="report what is installed")
    parser.add_argument("--allow-unpinned", action="store_true", help="accept a model with no pinned hash")
    args = parser.parse_args(argv)
    if args.check:
        return 0 if status() else 1
    runtime()
    if not args.runtime_only:
        model(args.allow_unpinned)
    return 0


if __name__ == "__main__":
    sys.exit(main())
