"""The web app for Google Play: without the photographs whose author gave no written licence. Usage: play_www.py <www folder>
The object itself stays: it is drawn at its place among the stars, and its page still brings licensed pictures from the internet."""
import json, os, sys
from PIL import Image, ImageDraw

W = sys.argv[1]
path = lambda *p: os.path.join(W, *p)
C, D = json.load(open(path("data/credits.json"), encoding="utf-8")), json.load(open(path("data/dso.json"), encoding="utf-8"))
bad = {i for _, licence, ids in C if not licence for i in ids}
cut, gone = {}, set()
for k in ("t", "p"):
    for n in [n for n in D[k] if n.replace(" ", "") in bad]:
        f, x, y, s = D[k].pop(n)[0]
        cut.setdefault(f, []).append((x, y, x + s - 1, y + s - 1)); gone.add(n.replace(" ", ""))
assert gone == bad, bad - gone
used = {v[0][0] for k in ("t", "p") for v in D[k].values()}
for f, boxes in cut.items():
    if f not in used:
        os.remove(path("img", f)); continue
    im = Image.open(path("img", f)).convert("RGB"); d = ImageDraw.Draw(im)
    for b in boxes: d.rectangle(b, fill=(0, 0, 0))
    im.save(path("img", f), quality=90)
json.dump(D, open(path("data/dso.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump([c for c in C if c[1]], open(path("data/credits.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("play edition: left out", len(gone), "photographs:", *sorted(gone))
