"""Fails the build when index.html points at a local file that was not packaged; warns about remote ones.
ALLOW_INCOMPLETE=1 lets an unfinished web app through, for trying the native side only."""
import os, re, sys
www = sys.argv[1]
html = open(os.path.join(www, "index.html"), encoding="utf-8").read()
bad = 0
for u in re.findall(r'<(?:script|link|img|source)\b[^>]*?\b(?:src|href)\s*=\s*["\']([^"\']+)', html):
    if u.startswith(("data:", "#")):
        continue
    if re.match(r"(https?:)?//", u):
        print("note: needs the network:", u[:90])
    elif not os.path.isfile(os.path.join(www, re.split("[?#]", u)[0].lstrip("/"))):
        print("missing from the package:", u, file=sys.stderr)
        bad = 1
if bad and os.environ.get("ALLOW_INCOMPLETE") == "1":
    print("ALLOW_INCOMPLETE=1: packaging an unfinished web app", file=sys.stderr)
    bad = 0
sys.exit(bad)
