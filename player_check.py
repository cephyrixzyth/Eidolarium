"""Whether a player folder is still as it was built, and who signed it.

A signed player checks itself before each start. That finds damage, and files or
a show swapped by someone without the key. It can't stop a person who rewrites
the player's own programs: for that, check it from another computer with
tools/build-player.py --check FOLDER --key KEY. Standard library only.
"""
import hashlib
import json
import pathlib

import signing

SUMS, SIGNATURE = "CHECKSUMS.txt", "SIGNATURE.json"
FORMAT = "eidolarium-player"
IGNORED = (SUMS, SIGNATURE, ".DS_Store")


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def files_in(folder, caches=False):
    """Every file but the lists themselves. Python's own caches count only when asked for."""
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*")
                  if (p.is_file() or p.is_symlink()) and (caches or "__pycache__" not in p.parts) and p.name not in IGNORED)


def signed_text(sums):
    return FORMAT.encode("ascii") + b"\n" + sums


def write_sums(folder):
    folder = pathlib.Path(folder)
    text = "".join("%s  %s\n" % (digest(folder / f), f) for f in files_in(folder))
    (folder / SUMS).write_bytes(text.encode("utf-8"))


def sign(folder, seed, name=""):
    folder = pathlib.Path(folder)
    signature = signing.sign(seed, signed_text((folder / SUMS).read_bytes()))
    body = {"format": FORMAT, "name": name, "key": signing.text(signing.public_key(seed)), "signature": signing.text(signature)}
    (folder / SIGNATURE).write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")


def signer(folder):
    """The public key of a player with a good signature on its list, or None when it has no
    signature. Raises ValueError for a bad one."""
    folder = pathlib.Path(folder)
    if not (folder / SIGNATURE).exists():
        return None
    try:
        body = json.loads((folder / SIGNATURE).read_text(encoding="utf-8"))
        key, signature = signing.data(body.get("key"), 32), signing.data(body.get("signature"), 64)
        good = body.get("format") == FORMAT and signing.verify(key, signed_text((folder / SUMS).read_bytes()), signature)
    except (OSError, ValueError, AttributeError):
        good = False
    if not good:
        raise ValueError("The signature does not belong to this player.")
    return key


def check(folder, key=None, signed=False):
    """What is wrong, as lines to show. key: the public key it must be signed with. signed: it must have a signature."""
    folder = pathlib.Path(folder)
    problems = []
    try:
        have = signer(folder)
        if have is None and (signed or key):
            problems.append("not signed")
        elif key and have != key:
            problems.append("signed by someone else: " + signing.fingerprint(have))
        else:
            signed = have is not None
    except ValueError:
        problems.append("the signature does not fit")
    try:
        lines = (folder / SUMS).read_text(encoding="utf-8").splitlines()
        wanted = dict(reversed(line.split("  ", 1)) for line in lines if line)
    except (OSError, ValueError):
        return problems + ["missing or damaged: " + SUMS]
    # A signed player runs without Python's caches, so one that appears was put there.
    there = set(files_in(folder, caches=signed))
    problems += ["missing: " + f for f in sorted(set(wanted) - there)] + ["added: " + f for f in sorted(there - set(wanted))]
    return problems + ["changed: " + f for f in sorted(there & set(wanted)) if digest(folder / f) != wanted[f]]
