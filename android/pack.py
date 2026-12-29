"""Puts dex and web assets into the linked packages: three APKs and an Android App Bundle."""
import os, sys, zipfile
B = sys.argv[1]
STORED = (".jpg", ".jpeg", ".png", ".webp", ".avif", ".woff2", ".woff", ".mp3", ".mp4")
DATE = (2020, 1, 1, 0, 0, 0)

def put(z, name, data):
    i = zipfile.ZipInfo(name, DATE)
    # Android 11+ refuses an app whose resources.arsc is compressed or unaligned.
    stored = name.lower().endswith(STORED) or name == "resources.arsc"
    i.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
    i.external_attr = 0o644 << 16
    z.writestr(i, data)

def assets(play=False):
    base = os.path.join(B, "assets-play" if play else "assets")
    for d, dirs, files in os.walk(base):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(d, f)
            yield "assets/" + os.path.relpath(p, base).replace(os.sep, "/"), open(p, "rb").read()

dex = {e: open(os.path.join(B, e, "classes.dex"), "rb").read() for e in ("direct", "play")}
for v in ("release", "debug", "play"):
    with zipfile.ZipFile(f"{B}/{v}.ap_") as src, zipfile.ZipFile(f"{B}/{v}.apk", "w") as z:
        for n in src.namelist():
            put(z, n, src.read(n))
        put(z, "classes.dex", dex["play" if v == "play" else "direct"])
        for n, data in assets(v == "play"):
            put(z, n, data)

def field(no, data):  # protobuf length-delimited field; every payload here is under 128 bytes
    assert len(data) < 128
    return bytes([no << 3 | 2, len(data)]) + data

# BundleConfig { bundletool { version } compression { uncompressed_glob* } }
globs = b"".join(field(1, ("assets/**" + e).encode()) for e in (".jpg", ".png", ".webp", ".woff2"))
config = field(1, field(2, b"1.15.6")) + field(3, globs)
with zipfile.ZipFile(f"{B}/proto.zip") as src, zipfile.ZipFile(f"{B}/play.aab", "w") as z:
    put(z, "BundleConfig.pb", config)
    for n in src.namelist():
        to = "base/manifest/" + n if n == "AndroidManifest.xml" else "base/" + n
        put(z, to, src.read(n))
    put(z, "base/dex/classes.dex", dex["play"])
    for n, data in assets(True):
        put(z, "base/" + n, data)
