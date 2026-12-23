"""Signatures for players and updates: Ed25519 (RFC 8032). Standard library only.

Signing here is not hardened against someone timing it, so sign on your own
computer and not in a service that answers strangers.
"""
import base64
import hashlib
import json
import os
import pathlib
import secrets

P = 2**255 - 19
L = 2**252 + 27742317777372353535851937790883648493
D = -121665 * pow(121666, P - 2, P) % P
ROOT_M1 = pow(2, (P - 1) // 4, P)
KEY_FORMAT = "eidolarium-key"


def _x(y, sign):
    """The x of a point from its y, or None when there is none."""
    if y >= P:
        return None
    x2 = (y * y - 1) * pow(D * y * y + 1, P - 2, P) % P
    x = pow(x2, (P + 3) // 8, P)
    if (x * x - x2) % P:
        x = x * ROOT_M1 % P
    if (x * x - x2) % P or (x == 0 and sign):
        return None
    return P - x if x & 1 != sign else x


# Points are (X, Y, Z, T) with x = X/Z, y = Y/Z and T = XY/Z.
def _add(a, b):
    e, f = (a[1] - a[0]) * (b[1] - b[0]) % P, (a[1] + a[0]) * (b[1] + b[0]) % P
    g, h = 2 * a[3] * b[3] * D % P, 2 * a[2] * b[2] % P
    w, x, y, z = f - e, h - g, h + g, f + e
    return w * x % P, y * z % P, x * y % P, w * z % P


def _times(n, point):
    out = (0, 1, 1, 0)
    while n:
        if n & 1:
            out = _add(out, point)
        point = _add(point, point)
        n >>= 1
    return out


def _same(a, b):
    return (a[0] * b[2] - b[0] * a[2]) % P == 0 and (a[1] * b[2] - b[1] * a[2]) % P == 0


_BY = 4 * pow(5, P - 2, P) % P
_BX = _x(_BY, 0)
BASE = (_BX, _BY, 1, _BX * _BY % P)


def _pack(point):
    inverse = pow(point[2], P - 2, P)
    return (point[1] * inverse % P | (point[0] * inverse % P & 1) << 255).to_bytes(32, "little")


def _unpack(data):
    n = int.from_bytes(data, "little")
    y, sign = n & ((1 << 255) - 1), n >> 255
    x = _x(y, sign)
    return None if x is None else (x, y, 1, x * y % P)


def _hash(*parts):
    return int.from_bytes(hashlib.sha512(b"".join(parts)).digest(), "little")


def _expand(seed):
    digest = hashlib.sha512(seed).digest()
    return int.from_bytes(digest[:32], "little") & ((1 << 254) - 8) | 1 << 254, digest[32:]


def public_key(seed):
    return _pack(_times(_expand(seed)[0], BASE))


def sign(seed, message):
    a, prefix = _expand(seed)
    public = _pack(_times(a, BASE))
    r = _hash(prefix, message) % L
    first = _pack(_times(r, BASE))
    return first + ((r + _hash(first, public, message) * a) % L).to_bytes(32, "little")


def verify(public, message, signature):
    if len(public) != 32 or len(signature) != 64:
        return False
    a, r, s = _unpack(public), _unpack(signature[:32]), int.from_bytes(signature[32:], "little")
    if a is None or r is None or s >= L:
        return False
    # A key of small order would accept a signature on anything.
    if _same(_times(8, a), (0, 1, 1, 0)):
        return False
    return _same(_times(s, BASE), _add(r, _times(_hash(signature[:32], public, message) % L, a)))


def text(data):
    return base64.b64encode(data).decode("ascii")


def data(value, size):
    """The bytes of a key or signature kept as text. Raises ValueError."""
    try:
        out = base64.b64decode(value.strip(), validate=True)
    except (ValueError, AttributeError):
        out = b""
    if len(out) != size:
        raise ValueError("This is not a key or signature.")
    return out


def fingerprint(public):
    """A short form of a public key, to read out over the phone."""
    digest = hashlib.sha256(public).hexdigest()[:20]
    return "-".join(digest[i:i + 4] for i in range(0, 20, 4))


def new_key(path):
    """Writes a new secret key to a file that must not exist yet. Returns its public key."""
    seed = secrets.token_bytes(32)
    public = public_key(seed)
    body = json.dumps({"format": KEY_FORMAT, "secret": text(seed), "public": text(public)}, indent=2) + "\n"
    handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(handle, "w", encoding="utf-8") as f:
        f.write(body)
    return public


def read_key(path):
    """The secret part of a key file."""
    try:
        body = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
        if body.get("format") == KEY_FORMAT:
            return data(body.get("secret"), 32)
    except (ValueError, AttributeError):
        pass
    raise ValueError("%s is not a key file." % path)
