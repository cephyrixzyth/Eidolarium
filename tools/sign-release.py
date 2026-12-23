#!/usr/bin/env python3
"""Sign a portable release, so installed copies accept nothing but your releases.

    python3 tools/sign-release.py --new-key release-key.json     once
    python3 tools/sign-release.py Eidolarium-v1.2.3-portable.zip --key release-key.json

--new-key writes the secret key to the file and its public part to update-key.txt
in this checkout. Commit update-key.txt. From the first release that carries it,
every later release needs a signature: upload the .zip.sig file this makes next to
the zip. Keep the secret key off GitHub and keep a copy of it. Without it,
installed copies can't be updated any more and have to be downloaded anew.
"""
import argparse
import hashlib
import pathlib
import re
import sys
import zipfile

REPO = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
import signing  # noqa: E402
import updater  # noqa: E402


def sign(path, seed):
    """Writes the signature next to the zip and returns its path."""
    m = re.fullmatch(r"Eidolarium-v(\d+\.\d+\.\d+)-portable\.zip", path.name)
    if not m:
        raise ValueError("Name the file Eidolarium-v1.2.3-portable.zip, as it is on the release page.")
    with zipfile.ZipFile(path) as archive:
        inside = archive.read(updater.STUDIO + "VERSION").decode("utf-8").strip()
    if inside != m[1]:
        raise ValueError("The zip holds version %s, not %s." % (inside, m[1]))
    with open(path, "rb") as f:
        digest = hashlib.sha256()
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    out = path.with_name(path.name + ".sig")
    out.write_text(signing.text(signing.sign(seed, updater.signed_text(m[1], digest.hexdigest()))) + "\n", encoding="ascii")
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("zip", nargs="?", type=pathlib.Path)
    parser.add_argument("--key", help="the secret key file")
    parser.add_argument("--new-key", metavar="FILE", help="make the key, outside this checkout")
    args = parser.parse_args(argv)
    try:
        if args.new_key:
            target = pathlib.Path(args.new_key).resolve()
            if REPO in target.parents:
                parser.error("Keep the secret key outside this checkout, so it is never committed.")
            if (REPO / updater.KEY_FILE).exists():
                parser.error("%s exists already. Installed copies trust that key." % updater.KEY_FILE)
            public = signing.new_key(target)
            (REPO / updater.KEY_FILE).write_text(signing.text(public) + "\n", encoding="ascii")
            print("Wrote %s (keep it secret) and %s (commit it)." % (target, updater.KEY_FILE))
            return 0
        if not args.zip or not args.key:
            parser.error("Give the zip and --key, or --new-key.")
        print("Wrote %s. Upload it next to the zip." % sign(args.zip, signing.read_key(args.key)))
        return 0
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as e:
        print(e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
