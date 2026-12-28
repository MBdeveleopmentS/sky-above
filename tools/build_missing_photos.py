"""Pictures for objects that had none: M84, M86, M87 (ESO/DSS2 Virgo field), M32, M110 (from the M31 photo), M43 (from the M42 photo), LMC, SMC, and Vesta's map.
Usage: build_missing_photos.py <Stellarium checkout>. Writes img/sheet6.jpg, img/lmc.jpg, img/smc.jpg, img/x3d_vesta.jpg, thumbnails and the entries in data/dso.json."""
import sys, json, math, os
import numpy as np
from PIL import Image
S = sys.argv[1]; R = os.path.dirname(os.path.abspath(__file__)) + '/..'; N = S + '/nebulae/default/'
J = json.load(open(R + '/data/dso.json', encoding='utf-8')); O = {o[0]: o for o in J['o']}
def rgb(f): return Image.open(f).convert('RGBA').convert('RGB')
def crop(im, w, ra, de, size, out=512):
    """Square of size degrees around ra, de from a picture with corners w (bottom left, bottom right, top right, top left). Returns it and its own corners."""
    A = np.array([[u, v, 1, u * v] for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))], float); c = math.cos(math.radians(de))
    P = np.array([[(a - ra) * c, d - de] for a, d in w]); M = np.linalg.solve(A, P); uv = lambda x, y: solve(M, x, y)
    def solve(M, x, y):
        p = np.array([.5, .5])
        for _ in range(12):
            f = np.array([1, 0, 0, 0]); u, v = p; e = np.array([u, v, 1, u * v]) @ M - (x, y); Jm = np.array([[M[0][k] + v * M[3][k], M[1][k] + u * M[3][k]] for k in (0, 1)]); p = p - np.linalg.solve(Jm, e)
        return p
    h = size / 2; W, H = im.size; q = [uv(x, y) for x, y in ((h, h), (h, -h), (-h, -h), (-h, h))]  # screen: top left is east and north
    quad = [k for u, v in q for k in (u * W, (1 - v) * H)]
    pic = im.transform((out, out), Image.QUAD, quad, Image.BICUBIC); d = lambda x, y: [round(ra + x / c, 4), round(de + y, 4)]
    return pic, [d(h, -h), d(-h, -h), d(-h, h), d(h, h)]
T = {t['imageUrl']: t for t in json.load(open(N + 'textures.json', encoding='utf-8'), strict=False)['subTiles']}
P = J['p'] = {}  # shown on the object's page, not laid on the map, where the big photo already covers them
sheet = Image.new('RGB', (2048, 2048))
for i, (k, f, size, credit) in enumerate([('M84', 'virgo_cluster.png', .3, 'ESO/Digitized Sky Survey 2'), ('M86', 'virgo_cluster.png', .36, 'ESO/Digitized Sky Survey 2'), ('M87', 'virgo_cluster.png', .34, 'ESO/Digitized Sky Survey 2'),
        ('M32', 'm31.png', .5, 'LEE ang HG731GZ'), ('M110', 'm31.png', .62, 'LEE ang HG731GZ'), ('M43', 'm42.png', .62, 'HG731GZ')]):
    p, _ = crop(rgb(N + f), T[f]['worldCoords'][0], O[k][6], O[k][7], size); x, y = i % 4 * 512, i // 4 * 512; sheet.paste(p, (x, y)); P[k] = [['sheet6.jpg', x, y, 512], credit]
sheet.save(R + '/img/sheet6.jpg', quality=88)
L = Image.new('RGB', (2048, 2048)); [L.paste(rgb(N + 'lmc_%02d.png' % (k + 1)), (k % 4 * 512, k // 4 * 512)) for k in range(16)]
L.crop((250, 100, 1950, 1800)).resize((1024, 1024), Image.LANCZOS).save(R + '/img/lmc.jpg', quality=88)
m = rgb(N + 'smc-ha.png'); m.save(R + '/img/smc.jpg', quality=88)
P['LMC'] = [['lmc.jpg', 0, 0, 1024], 'ESO/R. Gendler, Sun Shuwei']; P['SMC'] = [['smc.jpg', 0, 0, 1024], "Dylan O'Donnell"]
rgb(S + '/textures/vesta.png').save(R + '/img/x3d_vesta.jpg', quality=90)
json.dump(J, open(R + '/data/dso.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
