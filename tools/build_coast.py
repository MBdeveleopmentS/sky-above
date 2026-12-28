"""Coastline for the radar map. Usage: build_coast.py <ne_10m_coastline.geojson from Natural Earth>. Simplified to about 600 m and packed as 16-bit pairs, 1/182 degree."""
import json, base64, struct, math, os, sys
def thin(P, t):
    keep = [False] * len(P); keep[0] = keep[-1] = True; st = [(0, len(P) - 1)]
    while st:
        a, b = st.pop(); (x0, y0), (x1, y1) = P[a], P[b]; dx, dy = x1 - x0, y1 - y0; L = math.hypot(dx, dy); m = 0
        for i in range(a + 1, b):
            x, y = P[i]; d = abs(dy * (x - x0) - dx * (y - y0)) / L if L > 1e-9 else math.hypot(x - x0, y - y0)
            if d > m: m = d; k = i
        if m > t: keep[k] = True; st += [(a, k), (k, b)]
    return [p for p, k in zip(P, keep) if k]
out = []
for f in json.load(open(sys.argv[1]))['features']:
    g = f['geometry']
    for l in [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']:
        l = [p[:2] for p in l]; w = max(p[0] for p in l) - min(p[0] for p in l); h = max(p[1] for p in l) - min(p[1] for p in l)
        if max(w, h) < .06: continue
        q = thin(l, .006); out.append(struct.pack('<H', len(q)) + b''.join(struct.pack('<hh', round(x * 182), round(y * 182)) for x, y in q))
b = b''.join(out); json.dump({'source': 'Natural Earth 1:10m coastline', 'license': 'Public domain', 'd': base64.b64encode(b).decode()}, open(os.path.dirname(os.path.abspath(__file__)) + '/../data/coast.json', 'w')); print(len(out), 'lines', len(b), 'bytes')
