"""Built-in HTTPS for the launcher. Standard library only.

Two ways to turn it on:
  * Bring your own certificate: a PEM certificate chain and its private key.
  * Self-signed: Eidolarium makes its own small certificate authority (CA) and
    a server certificate signed by it. Install the CA certificate on a device
    once and the browser trusts the studio with no warning.

The generated files live in one folder, so they survive restarts when that
folder is kept (a Docker volume at /config, for example).
"""
import datetime
import hashlib
import ipaddress
import json
import os
import pathlib
import secrets
import socket
import ssl

import legacy

CA_NAME = "Eidolarium local CA"
CA_FILE = "eidolarium-ca.crt"
CA_KEY_FILE = "eidolarium-ca.key"
CERT_FILE = "eidolarium.crt"
KEY_FILE = "eidolarium.key"
STATE_FILE = "eidolarium-tls.json"

CA_DAYS = 3650
# Apple devices refuse server certificates from a user-installed CA that are
# valid for more than 825 days; 397 days also passes every browser's limit.
CERT_DAYS = 397
RENEW_BEFORE_DAYS = 30
KEY_BITS = 2048

# ---------------------------------------------------------------- RSA


def _probable_prime(n, rounds=40):
    if n < 4:
        return n in (2, 3)
    for p in (3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47):
        if n % p == 0:
            return n == p
    d, r = n - 1, 0
    while d % 2 == 0:
        d //= 2
        r += 1
    for _ in range(rounds):
        a = secrets.randbelow(n - 3) + 2
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(r - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def _prime(bits, e):
    while True:
        n = secrets.randbits(bits) | (3 << (bits - 2)) | 1
        if n % e != 1 and _probable_prime(n):
            return n


def rsa_key(bits=KEY_BITS):
    """A new RSA private key as a dict of its PKCS#1 numbers."""
    e = 65537
    while True:
        p, q = _prime(bits // 2, e), _prime(bits // 2, e)
        if p == q:
            continue
        n = p * q
        if n.bit_length() != bits:
            continue
        phi = (p - 1) * (q - 1)
        d = pow(e, -1, phi)
        return {"n": n, "e": e, "d": d, "p": p, "q": q,
                "dp": d % (p - 1), "dq": d % (q - 1), "qi": pow(q, -1, p)}


def _sign(key, data):
    """RSASSA-PKCS1-v1_5 with SHA-256."""
    digest_info = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(data).digest()
    k = (key["n"].bit_length() + 7) // 8
    em = b"\x00\x01" + b"\xff" * (k - len(digest_info) - 3) + b"\x00" + digest_info
    m = int.from_bytes(em, "big")
    # CRT signing, checked against the public key before it is used.
    s1, s2 = pow(m, key["dp"], key["p"]), pow(m, key["dq"], key["q"])
    s = s2 + key["q"] * ((key["qi"] * (s1 - s2)) % key["p"])
    if pow(s, key["e"], key["n"]) != m:
        raise ValueError("RSA signature check failed")
    return s.to_bytes(k, "big")

# ---------------------------------------------------------------- DER


def _len(n):
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def _tlv(tag, body):
    return bytes([tag]) + _len(len(body)) + body


def _int(n):
    return _tlv(0x02, n.to_bytes(n.bit_length() // 8 + 1, "big"))


def _seq(*items):
    return _tlv(0x30, b"".join(items))


def _set(*items):
    return _tlv(0x31, b"".join(items))


def _oid(dotted):
    parts = [int(p) for p in dotted.split(".")]
    out = bytes([40 * parts[0] + parts[1]])
    for p in parts[2:]:
        chunk = [p & 0x7F]
        p >>= 7
        while p:
            chunk.append(0x80 | (p & 0x7F))
            p >>= 7
        out += bytes(reversed(chunk))
    return _tlv(0x06, out)


def _bits(data, unused=0):
    return _tlv(0x03, bytes([unused]) + data)


def _octets(data):
    return _tlv(0x04, data)


def _utf8(text):
    return _tlv(0x0C, text.encode("utf-8"))


def _time(when):
    if when.year < 2050:
        return _tlv(0x17, when.strftime("%y%m%d%H%M%SZ").encode())
    return _tlv(0x18, when.strftime("%Y%m%d%H%M%SZ").encode())


TRUE = _tlv(0x01, b"\xff")
SHA256_RSA = _seq(_oid("1.2.840.113549.1.1.11"), b"\x05\x00")


def _name(common_name, organization="Eidolarium"):
    return _seq(_set(_seq(_oid("2.5.4.3"), _utf8(common_name))),
                _set(_seq(_oid("2.5.4.10"), _utf8(organization))))


def _public_key(key):
    rsa = _seq(_int(key["n"]), _int(key["e"]))
    return _seq(_seq(_oid("1.2.840.113549.1.1.1"), b"\x05\x00"), _bits(rsa)), rsa


def _ext(oid, value, critical=False):
    return _seq(_oid(oid), TRUE if critical else b"", _octets(value))


def _key_usage(*bits):
    value = 0
    for b in bits:
        value |= 0x80 >> b
    unused = 0
    while unused < 7 and not value & (1 << unused):
        unused += 1
    return _bits(bytes([value]), unused)


def _san(names):
    out = b""
    for name in names:
        try:
            out += _tlv(0x87, ipaddress.ip_address(name).packed)
        except ValueError:
            out += _tlv(0x82, name.encode("idna"))
    return _seq(out)


def _certificate(subject_key, subject, issuer_key, issuer, days, extensions):
    now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
    spki, rsa = _public_key(subject_key)
    tbs = _seq(
        _tlv(0xA0, _int(2)),
        _int(secrets.randbits(120) | 1 << 120),
        SHA256_RSA,
        issuer,
        _seq(_time(now - datetime.timedelta(hours=1)), _time(now + datetime.timedelta(days=days))),
        subject,
        spki,
        _tlv(0xA3, _seq(*extensions)),
    )
    return _seq(tbs, SHA256_RSA, _bits(_sign(issuer_key, tbs)))


def _key_id(key):
    return hashlib.sha1(_public_key(key)[1]).digest()


def ca_certificate(key):
    kid = _key_id(key)
    return _certificate(key, _name(CA_NAME), key, _name(CA_NAME), CA_DAYS, [
        _ext("2.5.29.19", _seq(TRUE, _int(0)), critical=True),
        _ext("2.5.29.15", _key_usage(5, 6), critical=True),
        _ext("2.5.29.14", _octets(kid)),
    ])


def server_certificate(key, ca_key, names, issuer=None):
    """issuer is the CA's own name, which must match its certificate exactly."""
    return _certificate(key, _name(names[0]), ca_key, issuer or _name(CA_NAME), CERT_DAYS, [
        _ext("2.5.29.19", _seq()),
        _ext("2.5.29.15", _key_usage(0, 2), critical=True),
        _ext("2.5.29.37", _seq(_oid("1.3.6.1.5.5.7.3.1"))),
        _ext("2.5.29.17", _san(names)),
        _ext("2.5.29.14", _octets(_key_id(key))),
        _ext("2.5.29.35", _seq(_tlv(0x80, _key_id(ca_key)))),
    ])


def key_der(key):
    return _seq(_int(0), *(_int(key[k]) for k in ("n", "e", "d", "p", "q", "dp", "dq", "qi")))


def pem(label, der):
    import base64
    text = base64.encodebytes(der).decode().replace("\n", "")
    lines = [text[i:i + 64] for i in range(0, len(text), 64)]
    return ("-----BEGIN %s-----\n%s\n-----END %s-----\n" % (label, "\n".join(lines), label)).encode()


def _read_key(path):
    """Read back a PKCS#1 key this module wrote."""
    import base64
    body = b"".join(line for line in path.read_bytes().splitlines() if not line.startswith(b"-----"))
    der = base64.b64decode(body)
    pos = 0

    def read():
        nonlocal pos
        tag = der[pos]
        n = der[pos + 1]
        pos += 2
        if n & 0x80:
            size = n & 0x7F
            n = int.from_bytes(der[pos:pos + size], "big")
            pos += size
        value = der[pos:pos + n]
        pos += n
        return tag, value

    tag, body = read()
    if tag != 0x30:
        raise ValueError("not an RSA key")
    der, pos = body, 0
    numbers = [int.from_bytes(read()[1], "big") for _ in range(9)]
    return dict(zip(("v", "n", "e", "d", "p", "q", "dp", "dq", "qi"), numbers))

# ---------------------------------------------------------------- files


def default_names():
    """Names a browser on this machine or the LAN may use for the studio."""
    names = ["localhost", "127.0.0.1", "::1"]
    try:
        host = socket.gethostname()
        if host:
            names += [host, host + ".local"]
    except OSError:
        pass
    try:
        # The address this machine would use to reach the LAN. Nothing is sent.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))
            names.append(s.getsockname()[0])
    except OSError:
        pass
    return names


def clean_names(extra):
    names = []
    for name in list(extra) + default_names():
        name = name.strip().strip("[]").rstrip(".").lower()
        if not name or name in names or name == "0.0.0.0":
            continue
        try:
            ipaddress.ip_address(name)
        except ValueError:
            try:
                name.encode("idna")
            except UnicodeError:
                continue
        names.append(name)
    return names


def _write(path, data, private=False):
    tmp = path.with_suffix(path.suffix + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600 if private else 0o644)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def _days_left(iso):
    try:
        end = datetime.datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return -1
    return (end - datetime.datetime.now(datetime.timezone.utc)).days


def _expiry(days):
    return (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=days)).isoformat()


FILES = (CA_FILE, CA_KEY_FILE, CERT_FILE, KEY_FILE, STATE_FILE)


def _paths(folder):
    """The five files, moving those from before the rename to their new names."""
    now, old = [folder / name for name in FILES], [folder / name for name in legacy.OLD_TLS_FILES]
    if old[0].exists() and not now[0].exists():
        try:
            # The CA certificate goes last, so an interrupted move is finished next time.
            for source, target in reversed(list(zip(old, now))):
                if source.exists():
                    os.replace(source, target)
        except OSError:  # A read-only folder: use the files where they are.
            if old[0].exists() and old[1].exists():
                return old
    return now


def ensure_self_signed(folder, extra_names=(), log=print):
    """Make or reuse the local CA and server certificate in folder.

    Returns (certificate chain path, key path, CA certificate path). The CA is
    kept across runs so devices that trust it keep trusting the studio; the
    server certificate is remade when its names change or it nears expiry.
    """
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(folder, 0o700)
    except OSError:
        pass
    ca_path, ca_key_path, cert_path, key_path, state_path = _paths(folder)
    names = clean_names(extra_names)
    try:
        state = json.loads(state_path.read_text())
        if not isinstance(state, dict):
            state = {}
    except (OSError, ValueError):
        state = {}

    ca_key = None
    if ca_path.exists() and _days_left(state.get("ca_expires")) > RENEW_BEFORE_DAYS:
        try:
            ca_key = _read_key(ca_key_path)
        except (OSError, ValueError, IndexError):
            ca_key = None
    new_ca = ca_key is None
    if new_ca:
        log("Making a new Eidolarium certificate authority (a few seconds, once)...")
        ca_key = rsa_key()
        _write(ca_key_path, pem("RSA PRIVATE KEY", key_der(ca_key)), private=True)
        _write(ca_path, pem("CERTIFICATE", ca_certificate(ca_key)))
        state = {"ca_expires": _expiry(CA_DAYS), "ca_name": CA_NAME}

    if (new_ca or state.get("names") != names or not key_path.exists() or not cert_path.exists()
            or _days_left(state.get("expires")) <= RENEW_BEFORE_DAYS):
        # An authority made before the rename says so in its name, and devices trust it as it is.
        issuer = _name(CA_NAME) if state.get("ca_name") == CA_NAME else _name(legacy.OLD_CA_NAME, legacy.OLD_NAME)
        key = rsa_key()
        chain = pem("CERTIFICATE", server_certificate(key, ca_key, names, issuer)) + ca_path.read_bytes()
        _write(key_path, pem("RSA PRIVATE KEY", key_der(key)), private=True)
        _write(cert_path, chain)
        state.update(names=names, expires=_expiry(CERT_DAYS))
        _write(state_path, (json.dumps(state, indent=1) + "\n").encode())
    return cert_path, key_path, ca_path


def server_context(cert, key):
    """A TLS server context for a certificate chain and its key."""
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(str(cert), str(key))
    context.set_alpn_protocols(["http/1.1"])
    return context


def default_folder():
    return legacy.data_folder() / "tls"
