#!/usr/bin/env python3
"""Builds data/k/*.json (reference tables of the encyclopedia).

    python3 -I tools/build_knowledge.py [file ...]

Raw sources (override the folders with SKY_RAW and SKY_RAW_EXTRA):
  SKY_RAW       dl        stellarium, d3-celestial, HYG
  SKY_RAW_EXTRA dl-extra  git clone https://github.com/mattiaverga/OpenNGC
                                       git clone https://github.com/akjmicro/wds-tools
                                       kstars/{asteroids,comets}.dat from KDE/kstars master kstars/data
Everything typed by hand in this file was checked against the source named next to it on 2026-12-27.
Hebrew names of lunar features other than the well known ones are translations or transliterations.
"""
import configparser, csv, datetime, gzip, json, math, os, re, sys
from pathlib import Path

RAW = Path(os.environ.get('SKY_RAW', 'dl'))
EXTRA = Path(os.environ.get('SKY_RAW_EXTRA', 'dl-extra'))
ST = RAW / 'st/stellarium'
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data/k'
RETRIEVED = '2026-12-27'
ST_SRC = 'Stellarium (https://github.com/Stellarium/stellarium, commit 0fba920)'
GPL = 'GPL-2.0-or-later (Stellarium data files)'


def num(v, nd=None):
    """Number without trailing noise, None when empty."""
    if v is None or v == '':
        return None
    v = float(v)
    if not math.isfinite(v):
        return None
    if nd is not None:
        v = round(v, nd)
    return int(v) if v == int(v) and abs(v) < 1e15 else v


def sig(v, n):
    return None if v is None or v == '' else num(float('%.*g' % (n, float(v))))


def sexa(s, hours=False):
    """'05h34m31.9s', '-62d20m32s' or '05:34:31.9' -> degrees."""
    s = s.strip()
    neg = s.startswith('-')
    p = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', s)]
    v = sum(x / 60 ** i for i, x in enumerate(p[:3]))
    return (-v if neg else v) * (15 if hours else 1)


def write(name, source, license_, data_date, cols, rows, **extra):
    head = dict(source=source, license=license_, retrieved=RETRIEVED, dataDate=data_date, **extra, cols=cols)
    for r in rows:
        assert len(r) == len(cols), (name, len(r), len(cols), r)
    dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    text = dump(head)[:-1] + ',"rows":[\n' + ',\n'.join(dump(r) for r in rows) + '\n]}\n'
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(text, encoding='utf-8')
    print(f'{name:18}{len(rows):6} rows {len(text.encode()):9} bytes')


def table(text):
    """Hand-written table: one record per line, fields separated by |, empty = None."""
    out = []
    for line in text.strip().splitlines():
        line = line.strip()
        if line and not line.startswith('#'):
            out.append([x.strip() or None for x in line.split('|')])
    return out


def hyg():
    if not hasattr(hyg, 'rows'):
        with open(RAW / 'hyg/hyg/CURRENT/hygdata_v41.csv', encoding='utf-8') as f:
            hyg.rows = [r for r in csv.DictReader(f) if r['id'] != '0' and float(r['mag']) <= 10.5]
        for r in hyg.rows:
            r['_ra'], r['_de'], r['_m'] = float(r['ra']) * 15, float(r['dec']), float(r['mag'])
    return hyg.rows


GREEK = dict(zip('Alp Bet Gam Del Eps Zet Eta The Iot Kap Lam Mu Nu Xi Omi Pi Rho Sig Tau Ups Phi Chi Psi Ome'.split(),
                 'αβγδεζηθικλμνξοπρστυφχψω'))


def star_name(r):
    if r['proper']:
        return r['proper']
    b = r['bayer']
    if b:
        g, _, n = b.partition('-')
        return GREEK.get(g, g) + (n or '') + ' ' + r['con']
    if r['flam']:
        return r['flam'] + ' ' + r['con']
    return 'HD ' + r['hd'] if r['hd'] else 'HIP ' + r['hip']


def sep_deg(ra1, de1, ra2, de2):
    a, b, c, d = map(math.radians, (ra1, de1, ra2, de2))
    h = math.sin((d - b) / 2) ** 2 + math.cos(b) * math.cos(d) * math.sin((c - a) / 2) ** 2
    return math.degrees(2 * math.asin(min(1, math.sqrt(h))))


class Near:
    """Cone search in HYG through one-degree declination bins."""
    def __init__(self):
        self.bins = {}
        for r in hyg():
            self.bins.setdefault(int(r['_de'] // 1), []).append(r)

    def __call__(self, ra, de, radius):
        k = int(de // 1)
        for j in (k - 1, k, k + 1):
            for r in self.bins.get(j, ()):
                if abs(r['_de'] - de) < radius:
                    s = sep_deg(ra, de, r['_ra'], r['_de'])
                    if s < radius:
                        yield s, r


# ------------------------------------------------------------------ borders

def precession(jd1, jd2):
    """IAU 1976 precession matrix (Lieske) from the mean equator of jd1 to that of jd2."""
    T, t = (jd1 - 2451545) / 36525, (jd2 - jd1) / 36525
    base = 2306.2181 + 1.39656 * T - 0.000139 * T * T
    zeta = base * t + (0.30188 - 0.000344 * T) * t * t + 0.017998 * t ** 3
    z = base * t + (1.09468 + 0.000066 * T) * t * t + 0.018203 * t ** 3
    th = (2004.3109 - 0.85330 * T - 0.000217 * T * T) * t - (0.42665 + 0.000217 * T) * t * t - 0.041833 * t ** 3
    a, b, c = (math.radians(x / 3600) for x in (zeta, z, th))
    ca, sa, cb, sb, cc, sc = math.cos(a), math.sin(a), math.cos(b), math.sin(b), math.cos(c), math.sin(c)
    return [[ca * cb * cc - sa * sb, -sa * cb * cc - ca * sb, -cb * sc],
            [ca * sb * cc + sa * cb, -sa * sb * cc + ca * cb, -sb * sc],
            [ca * sc, -sa * sc, cc]]


def rotate(m, ra, de):
    a, d = math.radians(ra), math.radians(de)
    v = (math.cos(d) * math.cos(a), math.cos(d) * math.sin(a), math.sin(d))
    x, y, z = (sum(m[i][j] * v[j] for j in range(3)) for i in range(3))
    return math.degrees(math.atan2(y, x)) % 360, math.degrees(math.asin(max(-1, min(1, z))))


def borders():
    b1875 = 2405889.25855
    back, fwd = precession(2451545.0, b1875), precession(b1875, 2451545.0)
    src = json.load(open(RAW / 'd3-celestial/package/data/constellations.borders.json'))
    rows, worst = [], 0
    for f in src['features']:
        a, b = f['ids'].split(',')
        for line in f['geometry']['coordinates']:
            q = []
            for ra, de in line:
                r, d = rotate(back, ra % 360, de)
                if {a, b} == {'Cep', 'UMi'} and d > 87.5:
                    d = 88.0  # the digitised arc wanders by up to 0.45 deg from the IAU parallel here
                q.append([r, d])
            out = []
            for (r1, d1), (r2, d2) in zip(q, q[1:]):
                dr = (r2 - r1 + 180) % 360 - 180
                # every edge is a meridian or a parallel of B1875
                along_ra = abs(dr) * math.cos(math.radians((d1 + d2) / 2)) > abs(d2 - d1)
                off = abs(d2 - d1) if along_ra else abs(dr) * math.cos(math.radians((d1 + d2) / 2))
                worst = max(worst, off)
                if off > .02:
                    print('  tilted edge', a, b, round(r1, 3), round(d1, 3), round(r2, 3), round(d2, 3))
                # chords short enough to stay within 0.003 deg of a parallel; a meridian needs none, 10 deg pieces
                # only help those who interpolate in ra and dec
                step = min(5, math.sqrt(1.4 / max(.05, abs(math.tan(math.radians(d1)))))) if along_ra else 10
                n = max(1, math.ceil((abs(dr) * math.cos(math.radians(d1)) if along_ra else abs(d2 - d1)) / step))
                for i in range(n):
                    out.append((r1 + dr * i / n, d1 + (d2 - d1) * i / n))
            out.append(tuple(q[-1]))
            flat = []
            for r, d in out:
                x, y = rotate(fwd, r % 360, d)
                flat += [round(x, 3) % 360, round(y, 3)]
            rows.append([a, b, [num(v) for v in flat]])
    write('borders.json', 'd3-celestial constellations.borders.json (https://github.com/ofrohn/d3-celestial), '
          'IAU boundaries of Delporte 1930 as digitised by Davenhall & Leggett (CDS VI/49); edges resampled along '
          'the B1875 meridians and parallels and precessed to J2000',
          'BSD-3-Clause (d3-celestial); boundaries are IAU definitions', '1930 (IAU), J2000 polylines',
          ['con1', 'con2', 'radec'], rows, originEquinox='B1875.0', equinox='J2000.0',
          maxEdgeTiltDeg=round(worst, 4), units='degrees, radec = [ra,dec,ra,dec,...]')


# --------------------------------------------------------------------- ngc

HE_DSO = {  # accepted or directly translated Hebrew names
    'M1': 'ערפילית הסרטן', 'M6': 'צביר הפרפר', 'M7': 'צביר תלמי', 'M8': 'ערפילית הלגונה', 'M11': 'צביר ברווז הבר',
    'M13': 'הצביר הגדול בהרקולס', 'M16': 'ערפילית הנשר', 'M17': 'ערפילית האומגה', 'M20': 'הערפילית המשולשת',
    'M24': 'ענן הכוכבים בקשת', 'M27': 'ערפילית המשקולת', 'M31': 'גלקסיית אנדרומדה', 'M33': 'גלקסיית המשולש',
    'M42': 'ערפילית אוריון', 'M43': 'ערפילית דה מראן', 'M44': 'צביר הכוורת', 'M45': 'כימה (הפליאדות)',
    'M51': 'גלקסיית המערבולת', 'M57': 'ערפילית הטבעת', 'M63': 'גלקסיית החמנייה', 'M64': 'גלקסיית העין השחורה',
    'M76': 'ערפילית המשקולת הקטנה', 'M81': 'גלקסיית בודה', 'M82': 'גלקסיית הסיגר', 'M83': 'השבשבת הדרומית',
    'M97': 'ערפילית הינשוף', 'M101': 'גלקסיית השבשבת', 'M104': 'גלקסיית הסומבררו',
    'NGC 104': '47 טוקאן', 'NGC 253': 'גלקסיית הפסל', 'NGC 281': 'ערפילית פקמן', 'NGC 457': 'צביר הינשוף',
    'NGC 869': 'הצביר הכפול בפרסאוס', 'NGC 884': 'הצביר הכפול בפרסאוס', 'NGC 1499': 'ערפילית קליפורניה',
    'NGC 2070': 'ערפילית הטרנטולה', 'NGC 2237': 'ערפילית הרוזטה', 'NGC 2264': 'צביר עץ חג המולד',
    'NGC 2392': 'ערפילית האסקימו', 'NGC 3242': 'רוח הרפאים של צדק', 'NGC 3372': 'ערפילית השדרית',
    'NGC 4038': 'גלקסיות האנטנות', 'NGC 4039': 'גלקסיות האנטנות', 'NGC 4565': 'גלקסיית המחט',
    'NGC 4631': 'גלקסיית הלווייתן', 'NGC 4755': 'צביר קופסת התכשיטים', 'NGC 5128': 'קנטאורוס A',
    'NGC 5139': 'אומגה קנטאורי', 'NGC 6302': 'ערפילית הפרפר', 'NGC 6334': 'ערפילית כף החתול',
    'NGC 6543': 'ערפילית עין החתול', 'NGC 6826': 'הערפילית המהבהבת', 'NGC 6888': 'ערפילית הסהר',
    'NGC 6946': 'גלקסיית הזיקוקים', 'NGC 6960': 'ערפילית הצעיף (מערב)', 'NGC 6992': 'ערפילית הצעיף (מזרח)',
    'NGC 7000': 'ערפילית צפון אמריקה', 'NGC 7009': 'ערפילית שבתאי', 'NGC 7023': 'ערפילית האירוס',
    'NGC 7293': 'ערפילית הלוליין', 'NGC 7635': 'ערפילית הבועה', 'NGC 7662': 'כדור השלג הכחול',
    'NGC 7789': 'השושנה של קרוליין', 'IC 434': 'ערפילית ראש הסוס', 'IC 405': 'ערפילית הכוכב הבוער',
    'IC 1396': 'ערפילית חדק הפיל', 'IC 1805': 'ערפילית הלב', 'IC 1848': 'ערפילית הנשמה',
    'IC 5070': 'ערפילית השקנאי', 'IC 5146': 'ערפילית הפקעת', 'NGC 1909': 'ערפילית ראש המכשפה',
    'LMC': 'הענן המגלני הגדול', 'NGC 292': 'הענן המגלני הקטן', 'Mel 25': 'היאדות', 'B 33': 'ערפילית ראש הסוס',
    'C 99': 'שק הפחם', 'Cr 399': 'צביר מתלה המעילים', 'C 9': 'ערפילית המערה'}
MESSIER_EN = {'M11': 'Wild Duck Cluster', 'M13': 'Great Hercules Cluster', 'M17': 'Omega Nebula', 'M42': 'Orion Nebula', 'M43': "De Mairan's Nebula",
              'M44': 'Beehive Cluster', 'M76': 'Little Dumbbell Nebula', 'M77': 'Squid Galaxy', 'M87': 'Virgo A', 'M101': 'Pinwheel Galaxy',
              'M6': 'Butterfly Cluster', 'M7': "Ptolemy's Cluster", 'M24': 'Sagittarius Star Cloud', 'M40': 'Winnecke 4',
              'M73': 'Asterism of four stars', 'M102': 'Spindle Galaxy', 'M83': 'Southern Pinwheel Galaxy'}


def ngc():
    base = EXTRA / 'OpenNGC/database_files'
    recs = []
    for f in ('NGC.csv', 'addendum.csv'):
        with open(base / f, encoding='utf-8') as h:
            recs += list(csv.DictReader(h, delimiter=';'))
    messier = {o[0]: o for o in json.load(open(ROOT / 'data/dso.json'))['o']}
    fixed = {'OCl': 'oc', 'GCl': 'gc', 'PN': 'pn', 'Neb': 'bn', 'HII': 'en', 'EmN': 'en', 'RfN': 'rn', 'SNR': 'snr',
             'Cl+N': 'sfr', '*Ass': 'pos', 'DrkN': 'dn', 'GPair': 'g', 'GTrpl': 'g', 'GGroup': 'g'}
    alias = {'ESO056-115': 'LMC', 'Mel022': 'M45', 'M040': 'M40', 'B033': 'B 33', 'C041': 'Mel 25', 'C009': 'C 9',
             'C014': 'C 14', 'C099': 'C 99', 'Cl399': 'Cr 399'}
    rows, seen = [], set()
    for r in recs:
        m = 'M%d' % int(r['M']) if r['M'] else None
        t = r['Type']
        if t == 'Dup' or not r['RA'] or (t not in fixed and t != 'G' and not m):
            continue
        n = r['Name']
        g = re.match(r'(NGC|IC)0*(\d+)(.*)$', n)
        cat = f'{g[1]} {g[2]}{g[3]}' if g else alias.get(n) or re.sub(r'^([A-Z]+[a-z]*)0*(\d)', r'\1 \2', n)
        v, b = num(r['V-Mag'], 1), num(r['B-Mag'], 1)
        mag, band = (v, 'V') if v is not None else (b, 'B') if b is not None else (None, None)
        extended = t in ('HII', 'EmN', 'RfN', 'SNR', 'Cl+N', 'Neb', 'DrkN')
        common = r['Common names'].split(',')[0] or None
        if not m:
            if mag is None and not (extended or common or t == 'OCl'):
                continue
            if mag is not None and mag > (13.05 if band == 'V' else 13.6) and not common:
                continue
        if t == 'G':
            h = r['Hubble']
            code = ('sd' if h.startswith('d') else 'e' if h.startswith('E') and not h.startswith('E-S') else
                    's0' if h.startswith(('S0', 'E-S')) else 'i' if h.startswith('I') else 's' if h.startswith('S') else 'g')
        else:
            code = fixed.get(t, 'pos')
        if m and m in messier:
            code = messier[m][3]
            if mag is None:
                mag, band = messier[m][4], 'V'
        ident = m or cat
        if ident in seen:
            continue
        seen.add(ident)
        alt = cat if m and cat != m else None
        en = MESSIER_EN.get(ident) or common
        if m and not en:
            en = messier[m][2].replace('´', "'") or None
        rows.append([ident, alt, code, num(sexa(r['RA'], True), 4), num(sexa(r['Dec']), 4), mag, band,
                     num(r['MajAx']), num(r['MinAx']), num(r['PosAng']) if r['PosAng'] and float(r['PosAng']) <= 180 else None, en, HE_DSO.get(ident) or HE_DSO.get(cat)])
    for m in ('M102',):  # a duplicate of M101 in OpenNGC; most atlases use NGC 5866
        src = next(r for r in rows if r[0] == 'NGC 5866')
        src[0], src[1], src[10] = m, 'NGC 5866', MESSIER_EN[m]
    key = lambda r: ((0, int(r[0][1:])) if re.match(r'M\d+$', r[0]) else (1, r[0].split()[0], int(re.search(r'\d+', r[0] + '0')[0])))
    order = {'NGC': 1, 'IC': 2}
    rows.sort(key=lambda r: (0, int(r[0][1:])) if re.match(r'M\d+$', r[0]) else
              (order.get(r[0].split()[0], 3), int((re.search(r'\d+', r[0]) or ['0'])[0]), r[0]))
    write('ngc.json', 'OpenNGC (https://github.com/mattiaverga/OpenNGC, commit d839b00); type codes and missing magnitudes '
          'of Messier objects from data/dso.json; Hebrew names added here', 'CC-BY-SA-4.0', '2026-12-13',
          ['id', 'alt', 'type', 'ra', 'dec', 'mag', 'band', 'maj', 'min', 'pa', 'en', 'he'], rows,
          units='degrees J2000, arcminutes', note='band B: only a blue magnitude is catalogued, the visual one is about 0.5-1 brighter. '
          'M102 is taken as NGC 5866 (its identity is disputed). mag null: not catalogued')


# ----------------------------------------------------------------- showers
# IMO Meteor Shower Calendar 2027 working list values override Stellarium's where they differ.
SHOWER_HE = table('''
ANT|מקור אנטי-הליוס|Antihelion Source
QUA|קוודרנטידים|Quadrantids
GUM|גמא אורסה-מינורידים|γ-Ursae Minorids
ACE|אלפא קנטאורידים|α-Centaurids
GNO|גמא נורמידים|γ-Normids
LYR|לירידים|April Lyrids
PPU|פי פופידים|π-Puppids
ETA|אטא אקוואריידים|η-Aquariids
ELY|אטא לירידים|η-Lyrids
TAH|טאו הרקולידים|τ-Herculids
ARI|אריאטידים (מטר יום)|Daytime Arietids
JBO|בואטידים של יוני|June Bootids
JPE|פגסידים של יולי|July Pegasids
GDR|גמא דרקונידים של יולי|July γ-Draconids
PAU|פיסציס אוסטרינידים|Piscis Austrinids
SDA|דלתא אקוואריידים דרומיים|Southern δ-Aquariids
CAP|אלפא קפריקורנידים|α-Capricornids
ERI|אטא ארידנידים|η-Eridanids
PER|פרסאידים|Perseids
KCG|קאפא ציגנידים|κ-Cygnids
NIA|יוטא אקוואריידים צפוניים|Northern ι-Aquariids
AUR|אוריגידים|Aurigids
SPE|אפסילון פרסאידים של ספטמבר|September ε-Perseids
DSX|סקסטנטידים (מטר יום)|Daytime Sextantids
OCT|קמלופרדלידים של אוקטובר|October Camelopardalids
DAU|דלתא אוריגידים|October δ-Aurigids
DRA|דרקונידים|Draconids
EGE|אפסילון גמינידים|ε-Geminids
ORI|אוריונידים|Orionids
LMI|ליאונידים מינוריים|Leonis Minorids
STA|טאורידים דרומיים|Southern Taurids
NTA|טאורידים צפוניים|Northern Taurids
AND|אנדרומדידים|Andromedids
LEO|ליאונידים|Leonids
AMO|אלפא מונוצרוטידים|α-Monocerotids
NOO|אוריונידים של נובמבר|November Orionids
PHO|פניקידים|Phoenicids
PUP|פופידים-ולידים|Puppid-Velids
MON|מונוצרוטידים|December Monocerotids
HYD|סיגמא הידרידים|σ-Hydrids
GEM|גמינידים|Geminids
COM|קומה ברניקידים|Comae Berenicids
DLM|ליאונידים מינוריים של דצמבר|December Leonis Minorids
URS|אורסידים|Ursids
''')
# code: (solar longitude of maximum, ra, dec, speed, r, zhr)
IMO27 = dict(QUA=(283.15, 230, 49, 41, 2.1, 80), ACE=(319.4, 211, -58, 58, 2.0, 6), LYR=(32.32, 271, 34, 49, 2.1, 18),
             ETA=(45.5, 338, -1, 66, 2.4, 50), PER=(140.0, 48, 58, 59, 2.2, 110), SDA=(128, 340, -16, 41, 2.5, 25),
             ORI=(208, 95, 16, 66, 2.5, 20), LEO=(235.27, 152, 22, 71, 2.5, 15), GEM=(262.2, 112, 33, 35, 2.6, 150),
             URS=(270.7, 217, 76, 33, 2.8, 10), ELY=(50.0, 291, 43, 43, 3.0, 3), CAP=(128, 307, -10, 23, 2.5, 5),
             ERI=(135, 41, -11, 64, 3.0, 3), KCG=(144, 286, 59, 23, 3.0, 3), AUR=(158.6, 91, 39, 66, 2.5, 6),
             SPE=(166.7, 48, 40, 64, 2.5, 8), STA=(223, 52, 15, 27, 2.3, 7), NTA=(230, 58, 22, 29, 2.3, 5),
             DRA=(195.4, 263, 56, 20, 2.6, 5), OCT=(192.58, 164, 79, 47, 2.5, 5), EGE=(205, 102, 27, 70, 3.0, 3),
             LMI=(211, 162, 37, 62, 3.0, 2), AMO=(239.32, 117, 1, 65, 2.4, None), HYD=(257, 125, 2, 58, 3.0, 7),
             MON=(257, 100, 8, 41, 3.0, 3), PUP=(255, 123, -45, 44, 2.9, 10), PHO=(249.5, 8, -27, 15, 2.8, None),
             NOO=(246, 91, 16, 43, 3.0, 3), COM=(271, 164, 29, 65, 3.0, 3), JBO=(90.3, 221, 48, 18, 2.2, None),
             JPE=(108.0, 347, 11, 63, 3.0, 3), GUM=(298, 228, 67, 31, 3.0, 3), ARI=(76.7, 43, 24, 38, 2.8, 30),
             DSX=(188, 156, -2, 32, 2.5, 5))
# activity from the IMO dates of the major showers (calendar dates 2027 turned into J2000 solar longitudes)
IMO27_DATES = dict(GEM=((12, 4), (12, 20)), PER=((7, 17), (8, 24)), QUA=((12, 28), (1, 12)), ETA=((4, 19), (5, 28)),
                   SDA=((7, 12), (8, 23)), ORI=((10, 2), (11, 7)), LYR=((4, 14), (4, 30)), LEO=((11, 6), (11, 30)),
                   PUP=((12, 1), (12, 15)), URS=((12, 17), (12, 26)))
MAJOR = 'QUA LYR ETA SDA PER ORI LEO GEM URS'.split()
PARENT_HE = {'Comet 1P/Halley': 'שביט האלי', 'Comet 109P/Swift-Tuttle': 'שביט סוויפט-טאטל',
             'Comet 55P/Tempel-Tuttle': 'שביט טמפל-טאטל', 'Comet 2P/Encke': 'שביט אנקה', 'Comet 8P/Tuttle': 'שביט טאטל',
             'Comet C/1861 G1 (Thatcher)': 'שביט תאצ׳ר (C/1861 G1)', 'Comet 96P/Machholz': 'שביט מקהולץ',
             'Minor planet (3200) Phaethon': 'האסטרואיד פאתון (3200)', 'Comet 21P/Giacobini-Zinner': 'שביט ג׳קוביני-צינר',
             'Minor planet 2003 EH1 and Comet C/1490 Y1': 'האסטרואיד 2003 EH1, אולי שריד של שביט משנת 1490',
             'Comet 3D/Biela': 'שביט ביאלה, שהתפורר במאה ה-19', 'Comet 169P/NEAT': 'השביט 169P/NEAT',
             'Comet 73P/Schwassmann-Wachmann 3': 'שביט שוואסמן-ואכמן 3', 'Comet 7P/Pons-Winnecke': 'שביט פונס-וינקה',
             'Comet 26P/Grigg-Skjellerup': 'שביט גריג-שיילרופ', 'Comet 289P/Blanpain': 'שביט בלאנפן',
             'Comet C/1911 N1 (Kiess)': 'שביט קיס (C/1911 N1)'}


def sun_lon(y, m, d):
    """Apparent-free solar longitude, J2000 equinox, 0h UT (0.01 deg)."""
    n = (datetime.date(y, m, d) - datetime.date(2000, 1, 1)).days - 0.5
    g = math.radians(357.528 + 0.9856003 * n)
    return (280.460 + 0.9856474 * n + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g) - 1.397 * n / 36525) % 360


def showers():
    src = json.load(open(ST / 'plugins/MeteorShowers/resources/MeteorShowers.json'))['showers']
    rows = []
    for code, he, en in SHOWER_HE:
        s = src[code]
        a = next(x for x in s['activity'] if x['year'] == 'generic')
        peak, ra, de, v, r = a['peak'], s['radiantAlpha'], s['radiantDelta'], s.get('speed'), s['pidx']
        zhr = a['zhr'] if a['zhr'] > 0 else None
        in_imo = code in IMO27
        if in_imo:
            peak, ra, de, v, r, zhr = IMO27[code]
        start, end = a['start'], a['finish']
        if code in IMO27_DATES:
            (m1, d1), (m2, d2) = IMO27_DATES[code]
            start, end = round(sun_lon(2027, m1, d1)), round(sun_lon(2027, m2, d2) + 1)
        var = a.get('variable')
        par = s.get('parentObj')
        if code == 'ORI':
            par = 'Comet 1P/Halley'
        if code == 'ANT':  # no single maximum; the radiant stays near the antisolar point
            peak = ra = de = None
        rows.append([code, num(s.get('IAUNo')), he, en, start % 360 if code != 'ANT' else 0, end % 360 if code != 'ANT' else 360,
                     peak, ra, de, None if code == 'ANT' else s['driftAlpha'], None if code == 'ANT' else s['driftDelta'],
                     zhr, var, r, v, par, PARENT_HE.get(par), 1 if code in MAJOR else 0, 1 if in_imo else 0])
    rows.sort(key=lambda r: ((r[6] if r[6] is not None else -1) + 80) % 360)
    write('showers.json', ST_SRC + ' MeteorShowers.json; maxima, radiants, speeds, r and ZHR cross-checked with and taken from the '
          'International Meteor Organization Meteor Shower Calendar 2027 (https://imo.net/files/meteor-shower/cal2027.pdf) where imo=1',
          GPL + '; IMO values cited as facts', '2027 calendar',
          ['code', 'iau', 'he', 'en', 'start', 'end', 'peak', 'ra', 'dec', 'dra', 'ddec', 'zhr', 'variable', 'r', 'v', 'parent',
           'parentHe', 'major', 'imo'], rows,
          units='solar longitude, radiant in degrees J2000; drift in degrees per day; v in km/s; ZHR per hour',
          note='zhr null: variable, see the range in "variable". Radiant is for the peak. The IMO now counts DLM as part of COM. Antihelion radiant: about 12 degrees east of the antisolar point')


# ------------------------------------------------------------------- minor
# Osculating elements at JD 2461406.5 TDB from the JPL Horizons API, read on 2026-12-27.
# name, he, e, q, i, node, peri, tp, M1, K1
HORIZONS = table('''
1P/Halley|שביט האלי|.9680424485647220|.5707583497817867|162.2014398838388|59.18613586844406|112.0875821821484|2474036.696122243|5.5|8
2P/Encke|שביט אנקה|.8473326421483641|.3385808130444314|11.34782188373442|334.0194848470184|187.2890321332738|2461446.727001307|16|4.5
7P/Pons-Winnecke|שביט פונס-וינקה|.6598811268036736|1.133312104832883|21.83027779805420|92.56727182970275|174.5255873140869|2461643.453065644|16|4.5
12P/Pons-Brooks|שביט פונס-ברוקס|.9547973191805695|.7821202697562336|74.13393718871710|255.8700349581842|199.0432512635065|2460421.723336885|5|15
13P/Olbers|שביט אולברס|.9307371031659339|1.175407656022645|44.64324387247334|85.83379491150400|64.44891685099465|2460491.779189268|6.7|18.5
21P/Giacobini-Zinner|שביט ג׳קוביני-צינר|.7112879897429984|1.007137242686131|32.09640629515319|195.2435731772917|172.9345245537918|2460759.840054760|13.2|8.25
29P/Schwassmann-Wachmann 1|שביט שוואסמן-ואכמן 1|.04290069091967722|5.798144942678140|9.354744779164372|312.3976383368679|51.09163649689407|2464034.207585711|10.1|4.5
45P/Honda-Mrkos-Pajdusakova|שביט הונדה-מרקוס-פאידושאקובה|.8172814521158214|.5584068533039181|4.323522612795355|87.66602709644239|327.9620459952005|2461648.483341970|13.7|22
46P/Wirtanen|שביט ורטאנן|.6583279743973427|1.056933840904714|11.74535090503644|82.16860007177755|356.3694600491082|2460449.481231753|16.6|4.75
55P/Tempel-Tuttle|שביט טמפל-טאטל|.9055879586224401|.9751806144834180|162.4691967350478|235.3919883336652|172.5561125463198|2463010.612064393|10|25
67P/Churyumov-Gerasimenko|שביט צ׳וריומוב-גרסימנקו|.6494276056523288|1.212623595452266|3.865840856276864|36.28224317005672|22.24162722019653|2461871.086684311|12.9|7.5
81P/Wild 2|שביט וילד 2|.5382566420367815|1.592895404698367|3.238993839601461|136.1131621917101|41.56434066552309|2462270.960720625|9.8|12.5
103P/Hartley 2|שביט הארטלי 2|.6929594347837382|1.067525779678378|13.59638657041547|219.7646871377003|181.3324979290872|2460229.394615569|16|4.5
104P/Kowal 2|שביט קובל 2|.6656725610315588|1.072406885034795|5.699192431727121|207.1361220749379|227.3544557207456|2461691.100903887|14.6|12.75
332P/Ikeya-Murakami|שביט איקיה-מורקמי|.4896752552211100|1.573908109643072|9.386602632580175|3.758492927722138|152.2516900500966|2461415.748657640|5.2|22
255P/Levy|שביט לוי|.7120345676362350|.8470433410646629|13.40371661761771|275.6278440485145|186.0730642617465|2461674.261244279|11.5|38
6P/d'Arrest|שביט דארסט|.6128612953804764|1.353531380296728|19.50849295009326|138.9619081576351|178.0656828986683|2461861.928770107|15.9|8.5
19P/Borrelly|שביט בורלי|.6373729282108078|1.308725667074547|29.29854705289458|74.21215072498148|352.0202546832355|2462117.246905009|9.9|14
41P/Tuttle-Giacobini-Kresak|שביט טאטל-ג׳קוביני-קרסאק|.6600995536358453|1.049415128823347|9.216541001099190|140.9784730279792|62.20432989812782|2461817.090978242|16.9|4.5
62P/Tsuchinshan 1|שביט צוצ׳ינשאן 1|.6245872673664185|1.265683699552911|4.734543781591772|68.64401096032675|47.38150719456331|2460303.963743832|13.3|14.75
96P/Machholz 1|שביט מקהולץ 1|.9617330921217550|.1159718374209756|57.53929742920720|93.94380134778045|14.75322547718932|2461903.564856186|13.7|8.75
C/2023 A3 (Tsuchinshan-ATLAS)|שביט צוצ׳ינשאן-אטלס|1.000192147962161|.3911504241083256|139.0948270641092|21.70117246437103|308.5987943159097|2460581.370327791|8.9|5.5
C/2025 A6 (Lemmon)|שביט למון|.9955810925761572|.5297438451335542|143.6636749803752|108.0999574807402|132.9516017424617|2460988.013193215|10.4|8.75
''')
# number, e, q, i, node, peri, tp, M, a, H, G, radius km
HORIZONS_NEO = table('''
99942|.1911679321062081|.7459980414715803|3.341120906475269|203.8920060581896|126.6820166426651|2461366.469653058|44.54248468088122|.9223151146988616|19.09|.24|.170
101955|.2036540185234255|.8966316145548268|6.032997943398133|1.965022122021072|66.40309069932489|2461549.044010312|242.4061350154999|1.125932239768830|20.21|-.031|.241
3200|.8896702750590227|.1402719808021630|22.31088132803311|265.0923851377714|322.3029478493373|2461285.616678692|83.10992038832467|1.271388838114151|14.38|.15|3.125
162173|.1910296478030765|.9634169247051695|5.866327746557924|251.2880356413757|211.6139089727603|2461593.000052925|218.5638147028815|1.190917469458324|19.55|.15|.448
25143|.2800924156654876|.9532649964097726|1.620925017086432|69.07428701601626|162.8288874741823|2461493.196977905|303.9206866823479|1.324149122961356|19.26|.15|.165
4179|.6245216647246689|.9548987649092994|.4480844093910584|125.3602510013648|277.8634824045285|2460683.941389954|175.5975622638961|2.543152760622234|15.29|.1|2.7
65803|.3830744637224747|1.013409469627339|3.413777440019298|72.98446363042788|319.5786524797149|2461412.278636937|357.2947888618625|1.642677130439700|18.11|.15|.390
1566|.8270105131983051|.1864879409614884|22.80040677077681|87.94726496224962|31.44825800173803|2461235.497795022|150.5772006218015|1.078030488495912|16.53|.15|.500
3753|.5149290698705922|.4840043574875338|19.80235219774096|126.1876332916077|43.88486161912828|2461380.366825770|25.84224283606084|.9978012027197972|15.42|.15|1.0355
469219|.1021134803456023|.8984386440641258|7.805119244106286|65.54937426983737|304.1718417063463|2461318.767042110|86.39057946656420|1.000614915579689|24.31|.15|
''')
# JPL magnitudes of these periodic comets describe the faint inner coma; the British Astronomical Association
# (J. Shanklin, preds27.pdf and preds28.pdf, https://people.ast.cam.ac.uk/~jds/) gives the total visual law H1, K1.
BAA = {'2P': (11.5, 15), '45P': (13.5, 20), '7P': (10.7, 10), '255P': (9.0, 10), '104P': (9.6, 9.9), '332P': (9.0, 10),
       '67P': (11.0, 10), '19P': (7.1, 11.7), '96P': (11.3, 9.9), '41P': (10.0, 40)}
HORIZONS_PLUTO = dict(e=.2482757112622026, a=39.34904035725733, i=17.17398457136564, node=110.3345965990040, peri=113.0346775638198, M=54.72363950482000)
DWARFS = table('''
134340|פלוטו|Pluto
1|קרס|Ceres
136199|אריס|Eris
136108|האומאה|Haumea
136472|מאקמאקה|Makemake
225088|גונגגונג|Gonggong
50000|קוואואר|Quaoar
90377|סדנה|Sedna
90482|אורקוס|Orcus
''')
AST_HE = {2: 'פאלאס', 3: 'יונו', 4: 'וסטה', 5: 'אסטראיה', 6: 'הבה', 7: 'איריס', 8: 'פלורה', 9: 'מטיס', 10: 'היגיאה',
          11: 'פרתנופה', 12: 'ויקטוריה', 13: 'אגריה', 14: 'אירנה', 15: 'אאונומיה', 16: 'פסיכה', 18: 'מלפומנה',
          19: 'פורטונה', 20: 'מסליה', 21: 'לוטטיה', 22: 'קליופה', 27: 'אאוטרפה', 29: 'אמפיטריטה', 216: 'קלאופטרה',
          243: 'אידה', 253: 'מתילדה', 324: 'במברגה', 349: 'דמבובסקה', 511: 'דווידה', 704: 'אינטראמניה', 951: 'גספרה',
          433: 'ארוס', 1036: 'גנימד (אסטרואיד)', 1566: 'איקרוס', 3200: 'פאתון', 25143: 'איטוקאווה', 101955: 'בנו',
          162173: 'ריוגו', 99942: 'אפופיס', 3753: 'קרויתנה', 469219: 'קמואואלווה', 4179: 'טוטאטיס', 65803: 'דידימוס'}
NEO = [433, 1036]
NEO_NAME = {99942: 'Apophis', 101955: 'Bennu', 3200: 'Phaethon', 162173: 'Ryugu', 25143: 'Itokawa', 4179: 'Toutatis', 65803: 'Didymos', 1566: 'Icarus',
            3753: 'Cruithne', 469219: 'Kamoʻoalewa'}
COMET_HE = {'10P/Tempel': 'שביט טמפל 2', '24P/Schaumasse': 'שביט שומאס', '88P/Howell': 'שביט האוול', '161P/Hartley-IRAS': 'שביט הארטלי-IRAS',
            '169P/NEAT': 'השביט 169P/NEAT', '141P/Machholz': 'שביט מקהולץ 2', '78P/Gehrels': 'שביט גרלס 2',
            'Hale-Bopp': 'שביט הייל-בופ', 'Hyakutake': 'שביט היאקוטאקה', 'McNaught': 'שביט מקנוט', 'West': 'שביט וסט',
            'NEOWISE': 'שביט ניאו-וייז', 'Ikeya-Seki': 'שביט איקיה-סקי', 'Bennett': 'שביט בנט', 'Arend-Roland': 'שביט ארנד-רולאן',
            'Lovejoy': 'שביט לאבג׳וי', 'C/2026 C1 (Tsuchinshan)': 'שביט צוצ׳ינשאן (C/2026 C1)', 'Borisov': 'שביט בוריסוב',
            '`Oumuamua': 'אומואמואה'}
HISTORIC = {'C_1995O1': 'C/1995 O1 (Hale-Bopp)', 'C_1996B2': 'C/1996 B2 (Hyakutake)', 'C_2006P1': 'C/2006 P1 (McNaught)',
            'C_1975V1': 'C/1975 V1 (West)', 'c2020f3(neowise)': 'C/2020 F3 (NEOWISE)', 'C_1965S1': 'C/1965 S1 (Ikeya-Seki)',
            'C_1969Y1': 'C/1969 Y1 (Bennett)', 'C_1956R1': 'C/1956 R1 (Arend-Roland)', 'c2011w3(lovejoy)': 'C/2011 W3 (Lovejoy)',
            '2I_Borisov': '2I/Borisov', '1I_Oumuamua': '1I/ʻOumuamua'}
KST_COMETS = '4P 8P 9P 22P 26P 38P 109P 153P'.split()
KST_COMET_HE = {'4P': 'שביט פיי', '6P': 'שביט דארסט', '8P': 'שביט טאטל', '9P': 'שביט טמפל 1', '19P': 'שביט בורלי',
                '22P': 'שביט קופף', '26P': 'שביט גריג-שיילרופ', '38P': 'שביט סטפן-אוטרמה', '41P': 'שביט טאטל-ג׳קוביני-קרסאק',
                '62P': 'שביט צוצ׳ינשאן 1', '96P': 'שביט מקהולץ 1', '109P': 'שביט סוויפט-טאטל', '153P': 'שביט איקיה-ג׳אנג'}
NOW_JD = 2461402.0  # 2026-12-27


def ini(path):
    c = configparser.ConfigParser(strict=False, interpolation=None)
    c.read(path, encoding='utf-8')
    return c


def minor():
    cols = ['kind', 'id', 'he', 'en', 'epoch', 'e', 'q', 'a', 'i', 'node', 'peri', 'M', 'tp', 'H', 'G', 'M1', 'k1',
            'diam', 'rot', 'stale', 'note', 'src']
    K = json.load(open(EXTRA / 'kstars/asteroids.dat'))
    ast = {}
    for r in K['data']:
        d = dict(zip(K['fields'], r))
        g = re.match(r'\s*(\d+) (.*?)(?: \(|$)', d['full_name'])
        if g:
            ast[int(g[1])] = dict(d, name=g[2])
    st = ini(ST / 'data/ssystem_minor.ini')
    st_ast = {int(st[s]['minor_planet_number']): st[s] for s in st.sections()
              if st[s].get('minor_planet_number') and 'orbit_SemiMajorAxis' in st[s]}
    rows = []

    def stale(epoch):
        return 1 if abs(epoch - NOW_JD) > 730 else 0

    def asteroid(kind, n, he, en=None):
        d = ast.get(n)
        if d and d['epoch_mjd'] == '61000':
            rows.append([kind, n, he, en or d['name'], 2461000.5, sig(d['e'], 9), sig(d['q'], 9), sig(d['a'], 10), sig(d['i'], 9),
                         sig(d['om'], 9), sig(d['w'], 9), sig(d['ma'], 9), None, num(d['H']), num(d['G']), None, None,
                         sig(d['diameter'], 4), sig(d['rot_per'], 6), 0, None, 'jpl'])
            return
        o = st_ast[n]
        ep, a, e = float(o['orbit_Epoch']), float(o['orbit_SemiMajorAxis']), float(o['orbit_Eccentricity'])
        extra = d or {}
        rows.append([kind, n, he, en or o.get('name') or o.get('iau_designation'), ep, e, sig(a * (1 - e), 8), a,
                     num(o['orbit_Inclination']), num(o['orbit_AscendingNode']), num(o['orbit_ArgOfPericenter']),
                     num(o['orbit_MeanAnomaly']), None, num(o['absolute_magnitude']), num(o.get('slope_parameter', .15)), None, None,
                     sig(extra.get('diameter'), 4), sig(extra.get('rot_per'), 6), stale(ep), None, 'stellarium'])

    for n, he, en in DWARFS:
        n = int(n)
        if n == 134340:
            p, d = HORIZONS_PLUTO, ast[n]
            rows.append(['dwarf', n, he, en, 2461406.5, sig(p['e'], 9), sig(p['a'] * (1 - p['e']), 9), sig(p['a'], 9), sig(p['i'], 9),
                         sig(p['node'], 9), sig(p['peri'], 9), sig(p['M'], 9), None, num(d['H']), num(d['G']) or .15, None, None,
                         sig(d['diameter'], 4), sig(d['rot_per'], 6), 0, 'barycentre of Pluto and Charon', 'horizons'])
        else:
            asteroid('dwarf', n, he, en)
    dwarf = {int(d[0]) for d in DWARFS}
    main = [(float(d['H']) + 5 * math.log10(float(d['a']) * (float(d['a']) - 1)), n) for n, d in ast.items()
            if d['H'] and d['class'] in ('MBA', 'IMB', 'OMB') and n not in dwarf and d['epoch_mjd'] == '61000']
    for _, n in sorted(main)[:150]:
        asteroid('asteroid', n, AST_HE.get(n))
    for n in NEO:
        asteroid('neo', n, AST_HE.get(n))
    for h in HORIZONS_NEO:
        n, (e, q, i, node, peri, tp, M, a, H, G) = int(h[0]), map(float, h[1:11])
        assert abs(q - a * (1 - e)) < 1e-9 and abs(((2461406.5 - tp) * .9856076686 / a ** 1.5 - M + 180) % 360 - 180) < 1e-4, n
        rows.append(['neo', n, AST_HE[n], NEO_NAME[n], 2461406.5, sig(e, 9), sig(q, 9), sig(a, 10), sig(i, 9), sig(node, 9), sig(peri, 9), sig(M, 9), None,
                     H, G, None, None, num(float(h[11]) * 2, 3) if h[11] else None, None, 0, None, 'horizons'])
    notes = {99942: 'elements lose validity at the close Earth passage of 2029-04-13', 65803: 'binary asteroid, moon Dimorphos hit by DART in 2022'}
    for r in rows:
        r[20] = notes.get(r[1], r[20])

    done = set()

    def comet(ident, he, ep, e, q, i, node, peri, tp, m1, k1, src, note=None, st_=None):
        done.add(ident)
        baa = BAA.get(ident.split('/')[0])
        if baa:
            m1, k1 = baa
            note = 'M1 and k1 from the BAA comet section'
        rows.append(['comet', ident, he, ident, num(ep), sig(e, 10), sig(q, 10), None, sig(i, 9), sig(node, 9), sig(peri, 9), None,
                     num(tp, 5), None, None, num(m1), num(k1), None, None, stale(ep) if st_ is None else st_, note, src])

    for n, he, e, q, i, node, peri, tp, m1, k1 in HORIZONS:
        comet(n, he, 2461406.5, e, q, i, node, peri, tp, m1, k1, 'horizons')
    comet('3I/ATLAS', '3I/ATLAS', 2461340.5, 6.123467394525528, 1.351998619400212, 175.2403121571192, 323.0251782090054,
          128.7969426041922, 2460977.9417958809, 11.8, 7.5, 'horizons', 'interstellar comet')
    numbers = {d.split('/')[0] for d in done if d[0].isdigit()}
    for s in st.sections():
        o = st[s]
        if o.get('type') not in ('comet', 'interstellar object'):
            continue
        g = lambda k: float(o[k])
        name = HISTORIC.get(s) or re.sub(r' \(2026\)$', '', o['name'])
        q, H, n = g('orbit_PericenterDistance'), g('absolute_magnitude'), float(o.get('slope_parameter', 4))
        if s not in HISTORIC:
            if '(2026)' not in s and not s.startswith('c2026'):
                continue
            if name.split('/')[0] in numbers or re.match(r'141P-', name) or '(maps)' in s:
                continue  # C/2026 A1 (MAPS) disintegrated at perihelion in April 2026
            best = H + 2.5 * n * math.log10(q) + 5 * math.log10(max(abs(q - 1), .3))
            if best > 12.5:
                continue
        he = COMET_HE.get(name) or COMET_HE.get(o['name']) or COMET_HE.get(re.sub(r'.*\((.*)\)', r'\1', name))
        # Stellarium: m = H + 5 log(delta) + 2.5 n log(r), so k1 = 2.5 n in the JPL convention
        comet(name, he, g('orbit_Epoch'), g('orbit_Eccentricity'), q, g('orbit_Inclination'), g('orbit_AscendingNode'),
              g('orbit_ArgOfPericenter'), g('orbit_TimeAtPericenter'), H, 2.5 * n, 'stellarium',
              'historic apparition' if s in HISTORIC else None, 1 if s in HISTORIC else None)
    C = json.load(open(EXTRA / 'kstars/comets.dat'))
    for r in C['data']:
        d = dict(zip(C['fields'], r))
        name = d['full_name'].strip()
        p = name.split('/')[0]
        if p in KST_COMETS and p not in numbers and d.get('M1') and p not in {x.split('/')[0] for x in done}:
            k1 = {'4P': None}.get(p)
            comet(name, KST_COMET_HE[p], float(d['epoch.mjd']) + 2400000.5, d['e'], d['q'], d['i'], d['om'], d['w'], d['tp'], d['M1'],
                  10, 'jpl', 'k1 is not in the source, 10 assumed')
    write('minor.json', 'JPL Horizons API (https://ssd.jpl.nasa.gov/horizons/, src=horizons); JPL Small-Body Database as distributed with KStars '
          '(https://github.com/KDE/kstars kstars/data, src=jpl); ' + ST_SRC + ' ssystem_minor.ini, MPC elements (src=stellarium)',
          'JPL: public domain (US government); ' + GPL, 'epoch of every row', cols, rows,
          units='JD TT, degrees (ecliptic J2000), au, diam km, rot h; comets: m = M1 + 5 log10(delta) + k1 log10(r)',
          orbitMinor='Orbit.minor takes {name:en,e,q,i,node,peri,tp,M1,k1} for comets and {name:en,e,q,i,node,peri,a,M,epoch,H,G} for the rest',
          note='stale=1: elements more than two years from 2026-12-27 or a past apparition; do not use them for finding the object now')


# -------------------------------------------------------- doubles, variables

DOUBLE_TIPS = table('''
# hip | he | en | he colours and difficulty | en
95947|אלביראו|Albireo|זהוב ליד כחול. מופרד כבר בטלסקופ הקטן ביותר.|Gold beside blue. Splits in the smallest telescope.
65378|מיזר|Mizar|זוג לבן וקל, ובאותו שדה גם אלקור.|An easy white pair, with Alcor in the same field.
9640|אלמך|Almach|זהוב וכחול־ירקרק. הגדלה 50 מספיקה.|Gold and blue-green. A power of 50 is enough.
63125|קור קרולי|Cor Caroli|זוג רחב וקל, לבן עם נגיעה כחלחלה.|A wide, easy pair, white with a hint of blue.
36850|קסטור|Castor|שני כוכבים לבנים צמודים. המרווח גדל משנה לשנה.|Two close white stars. The gap grows every year.
50583|אלגיבה|Algieba|שני ענקים זהובים צמודים. הגדלה 100 ומעלה.|Two golden giants close together. Use a power of 100 or more.
72105|איזר|Izar|כתום וכחול, צמודים מאוד. צריך לילה יציב והגדלה גבוהה.|Orange and blue, very tight. Needs steady air and high power.
61941|פורימה|Porrima|תאומים צהובים־לבנים. קרובים, ומתרחקים לאט עד סוף המאה.|Yellow-white twins, close and slowly widening through the century.
24436|ריגל|Rigel|המלווה חלש פי 400 ונבלע בזוהר. טלסקופ 100 מ״מ ולילה יציב.|The companion is 400 times fainter and hides in the glare. Try a 100 mm telescope in steady air.
80763|אנטארס|Antares|מלווה ירקרק־כחול צמוד לענק האדום. מהאתגרים הקשים.|A close bluish companion beside the red giant. One of the hard ones.
11767|כוכב הצפון|Polaris|מלווה חלש במרחק 18 שניות קשת. טלסקופ 60 מ״מ מספיק.|A faint companion 18 arcseconds away. A 60 mm telescope will do.
78820|אקרב|Acrab|זוג לבן־כחול קל בצבת העקרב.|An easy blue-white pair in the scorpion's claw.
32349|סיריוס|Sirius|סיריוס B קשה מאוד בגלל הזוהר. עכשיו הוא רחוק יחסית ולכן אלה שנים טובות לנסות.|Sirius B is very hard because of the glare. It is now near its widest, so these are good years to try.
3821|אטא קסיופאה|Eta Cassiopeiae|כוכב דמוי שמש צהוב ומלווה אדמדם.|A yellow Sun-like star with a reddish companion.
84345|ראס אלג׳תי|Rasalgethi|ענק כתום־אדום ומלווה שנראה ירקרק.|An orange-red giant with a companion that looks greenish.
91919|אפסילון נבל 1|Epsilon1 Lyrae|"הכפול הכפול": כל אחד משני הכוכבים מתפצל שוב בהגדלה 150.|The Double Double: each of the two stars splits again at a power of 150.
91926|אפסילון נבל 2|Epsilon2 Lyrae|החצי השני של "הכפול הכפול".|The other half of the Double Double.
25930|מינטקה|Mintaka|מלווה חלש ורחב, נראה גם במשקפת גדולה יציבה.|A wide faint companion, visible even in large steady binoculars.
26727|אלניטק|Alnitak|מלווה צמוד. טלסקופ 100 מ״מ והגדלה גבוהה.|A close companion. Use 100 mm and high power.
26241|יוטא אוריון|Iota Orionis|בקצה החרב של אוריון, מעט מדרום לערפילית.|At the tip of Orion's sword, just south of the nebula.
8832|מסארטים|Mesarthim|תאומים לבנים כמעט זהים.|Nearly identical white twins.
104214|61 ברבור|61 Cygni|שני ננסים כתומים, במרחק 11.4 שנות אור בלבד.|Two orange dwarfs only 11.4 light years away.
''')


def wds():
    path = EXTRA / 'wds-tools/raw_data/wds_summ_con.txt'
    f = lambda s, bad=(): None if not s.strip() or s.strip() in ('.', '-1') else float(s)
    with open(path, encoding='latin-1') as h:
        for l in h:
            if len(l) < 125 or not re.match(r'\d{5}[+-]\d{4}', l):
                continue
            try:
                m1, m2 = f(l[58:63]), f(l[64:69])
                if m1 is None or m2 is None or m1 > 6.5:
                    continue
                co = l[112:130]
                ra = (int(co[:2]) + int(co[2:4]) / 60 + float(co[4:9]) / 3600) * 15
                de = (int(co[10:12]) + int(co[12:14]) / 60 + float(co[14:18]) / 3600) * (-1 if co[9] == '-' else 1)
                yield dict(wds=l[:10], disc=re.sub(r'\s+', ' ', l[10:17]).strip(), comp=l[17:22].strip() or 'AB', year=int(l[28:32]),
                           n=int(l[33:37]), pa=f(l[42:45]), sep=f(l[52:57]), m1=m1, m2=m2, notes=l[107:111], ra=ra, de=de)
            except ValueError:
                continue


def doubles():
    near = Near()
    tips = {int(t[0]): t for t in DOUBLE_TIPS}
    rows, used = [], set()
    for d in wds():
        flags = d['notes']
        phys = 1 if any(c in flags for c in 'OTV') else 0 if any(c in flags for c in 'LSUXY') else None
        best = [(s, r) for s, r in near(d['ra'], d['de'], .012) if r['hip'] and abs(r['_m'] - d['m1']) < 1.3]
        if not best or d['sep'] is None:
            continue
        r = min(best, key=lambda x: (x[0] > .004, x[1]['_m']))[1]
        hip = int(r['hip'])
        tip = tips.get(hip)
        dm = d['m2'] - d['m1']
        ok = 1.5 <= d['sep'] <= 180 and d['m2'] <= 9 and d['n'] >= 25 and dm <= (3 if d['sep'] < 3 else 6)
        if not ok and not (tip and d['n'] >= 25 and d['m2'] < 9.5 and d['sep'] >= 1.4):
            continue
        if d['comp'] not in ('AB', 'A', 'AC', 'AB,C', 'Aa,Ab', 'AB,D', 'AD', 'Aa,B', 'A,BC', 'AB,CD', 'BC', 'Aa,C', 'A,Bab', 'Aa,Bab') and not (d['comp'] == 'CD' and tip):
            continue
        k = (hip, d['comp'])
        if k in used:
            continue
        used.add(k)
        rows.append([hip, star_name(r), d['wds'], d['disc'], d['comp'], d['m1'], d['m2'], d['sep'], num(d['pa']), d['year'], d['n'], phys,
                     tip[1] if tip else None, tip[3] if tip else None, tip[4] if tip else None])
    missing = set(tips) - {r[0] for r in rows}
    if missing:
        print('  tips without a WDS row:', sorted(missing))
    rows.sort(key=lambda r: (r[0], r[4]))
    write('doubles.json', 'Washington Double Star Catalog, US Naval Observatory (summary file as mirrored in https://github.com/akjmicro/wds-tools); '
          'HIP numbers and names by position from HYG v4.1', 'WDS: public domain with attribution to USNO; HYG: CC-BY-SA-4.0', '2023-12-11 (WDS snapshot)',
          ['hip', 'name', 'wds', 'disc', 'comp', 'm1', 'm2', 'sep', 'pa', 'epoch', 'nobs', 'phys', 'he', 'tipHe', 'tipEn'], rows,
          units='sep arcsec, pa degrees (north through east) at the year in epoch',
          note='phys 1: physical by orbit, parallax or motion; 0: the WDS notes say the motions or distances do not match (for very bright stars this can be a measuring problem); null: not established')


def variables():
    byhip = {int(r['hip']): r for r in hyg() if r['hip']}
    rows = []
    with gzip.open(ST / 'stars/hip_gaia3/gcvs.cat', 'rt', encoding='utf-8', errors='replace') as h:
        for l in h:
            if l.startswith('#'):
                continue
            p = l.rstrip('\n').split('\t')
            if not p[0].isdigit() or int(p[0]) > 130000:
                continue
            hip, name, typ, mx, fl, mn, mn2, band, ep, per, _, sp = (p + [''] * 12)[:12]
            if not mx or fl != '0' or not mn or typ in ('CST', 'CST:'):
                continue
            mx, mn = float(mx), float(mn)
            amp = mn - mx
            if band not in ('V', '') or not ((mx <= 6 and amp >= .25) or (mx <= 8.5 and amp >= 2.5)):
                continue
            r = byhip.get(int(hip))
            ep = float(ep) + 2400000 if ep else None
            rows.append([int(hip), r['proper'] if r and r['proper'] else None, name, typ.rstrip(':'), mx, mn, band or None,
                         num(ep), num(per), sp or None])
    rows.sort(key=lambda r: r[0])
    write('variables.json', ST_SRC + ' gcvs.cat, from the General Catalogue of Variable Stars 5.1 (https://www.sai.msu.su/gcvs/gcvs/)',
          'GCVS: free with citation (Samus et al. 2017, ARep 61, 80); ' + GPL, '2026-07-20',
          ['hip', 'proper', 'name', 'type', 'max', 'min', 'band', 'epoch', 'period', 'spect'], rows,
          units='epoch JD, period days',
          note='epoch: maximum light, but mid-eclipse (minimum) for eclipsing types E, EA, EB, EW. Period of semiregular stars is only typical')


# -------------------------------------------- exoplanets, pulsars, holes, SNe

def exoplanets():
    near = Near()
    src = json.load(open(ST / 'plugins/Exoplanets/resources/exoplanets.json'))['stars']
    he = {'α Tau': 'אלדברן', 'β Gem': 'פולוקס', 'ε Eri': 'אפסילון ארידנוס', 'Proxima Centauri': 'פרוקסימה קנטאורי',
          "Barnard's Star": 'הכוכב של ברנרד', 'τ Cet': 'טאו לווייתן', '51 Peg': '51 פגסוס', 'υ And': 'אופסילון אנדרומדה',
          'β Pic': 'בטא כן הציור', 'α Ari': 'המל', 'γ Leo A': 'אלגיבה', 'γ Cep A': 'אראי'}
    rows = []
    for name, s in src.items():
        extra = name in ('Proxima Centauri', "Barnard's Star", 'TRAPPIST-1')
        if s.get('Vmag', 99) > 9 and not extra:
            continue
        ra, de = sexa(s['RA'], True), sexa(s['DE'])
        c = [(abs(r['_m'] - s.get('Vmag', r['_m'])) + sep * 100, r) for sep, r in near(ra, de, .03 if not extra else .06) if r['hip']]
        c = [x for x in c if abs(x[1]['_m'] - s.get('Vmag', x[1]['_m'])) < 1.2]
        hip = int(min(c, key=lambda x: x[0])[1]['hip']) if c else None
        if hip is None:
            g = re.search(r'HIP (\d+)', name + ' ' + (s.get('starAltNames') or ''))
            hd = re.search(r'HD (\d+)', name + ' ' + (s.get('starAltNames') or ''))
            hit = [r for r in hyg() if hd and r['hd'] == hd[1] and r['hip'] and sep_deg(ra, de, r['_ra'], r['_de']) < .2]
            hip = int(g[1]) if g else int(hit[0]['hip']) if hit else 42527 if name == 'π2 UMa' else {'Proxima Centauri': 70890, "Barnard's Star": 87937}.get(name)
        if name == 'α Tau':
            pass
        planets = [[p.get('planetName'), sig(p.get('period'), 7), sig(p.get('mass'), 4), sig(p.get('radius'), 4),
                    sig(p.get('semiAxis'), 4), sig(p.get('eccentricity'), 3), p.get('discovered'), p.get('detectionMethod')]
                   for p in s['exoplanets']]
        rows.append([hip, name, he.get(name), num(ra, 4), num(de, 4), s.get('Vmag'), num(s['distance'] * 3.26156, 1) if s.get('distance') else None,
                     s.get('stype'), 1 if name == 'α Tau' else 0, planets])
    rows.sort(key=lambda r: (r[5] if r[5] is not None else 99))
    write('exoplanets.json', ST_SRC + ' exoplanets.json, compiled from the NASA Exoplanet Archive and the Extrasolar Planets Encyclopaedia', GPL,
          '2026 (file of the Stellarium commit of 2026-12-27)', ['hip', 'name', 'he', 'ra', 'dec', 'mag', 'ly', 'spect', 'disputed', 'planets'], rows,
          planetCols=['letter', 'period', 'mass', 'radius', 'a', 'ecc', 'year', 'method'],
          units='period days; mass and radius in Jupiter units (mass is usually the minimum mass, M sin i); a in au; ly light years',
          note='Aldebaran b is doubtful: later work (2019, 2025) attributes the signal to the star. Pollux b is also questioned')


PULSARS = table('''
# jname | he | en | note he | note en
J0534+2200|פולסר הסרטן|Crab Pulsar|נוצר בסופרנובה שנראתה בשנת 1054, בלב ערפילית הסרטן. מסתובב כ-30 פעם בשנייה.|Born in the supernova seen in 1054, inside the Crab Nebula. Spins about 30 times a second.
J0835-4510|פולסר המפרשים|Vela Pulsar|מקור קרינת הגמא הקבוע הבהיר בשמיים. סיבובו "מזנק" מדי כמה שנים.|The brightest steady gamma-ray source in the sky. Its spin jumps every few years.
J0633+1746|גמינגה|Geminga|פולסר קרוב, חזק בקרינת גמא וכמעט שקט ברדיו.|A nearby pulsar, strong in gamma rays and almost silent in radio.
J1921+2153|הפולסר הראשון, CP 1919|First pulsar, CP 1919|הפולסר הראשון שהתגלה: ג׳וסלין בל, 1967.|The first pulsar discovered, by Jocelyn Bell in 1967.
J1915+1606|פולסר האלס-טיילור|Hulse-Taylor pulsar|זוג כוכבי נייטרונים שמתקרבים זה לזה. ראיה עקיפה ראשונה לגלי כבידה, פרס נובל 1993.|Two neutron stars spiralling together. First indirect evidence of gravitational waves, Nobel Prize 1993.
J1300+1240|PSR B1257+12|PSR B1257+12|סביבו התגלו ב-1992 כוכבי הלכת הראשונים מחוץ למערכת השמש.|The first planets outside the Solar System were found around it in 1992.
J1939+2134|פולסר המילישנייה הראשון|First millisecond pulsar|מסתובב 642 פעמים בשנייה. התגלה ב-1982.|Spins 642 times a second. Found in 1982.
J1959+2048|האלמנה השחורה|Black Widow Pulsar|קרינתו מאדה בהדרגה את הכוכב שמקיף אותו.|Its radiation is slowly evaporating the companion star.
J0737-3039A|הפולסר הכפול|Double Pulsar|המערכת הראשונה שבה התגלו שני פולסרים שמקיפים זה את זה.|The first system found with two pulsars orbiting each other.
J0437-4715|PSR J0437-4715|PSR J0437-4715|פולסר המילישנייה הקרוב והבהיר ביותר ברדיו.|The nearest and brightest millisecond pulsar in radio.
J0332+5434|PSR B0329+54|PSR B0329+54|הפולסר הבהיר ביותר ברדיו בשמי הצפון.|The brightest radio pulsar of the northern sky.
J0953+0755
J1136+1551
J1239+2453
J0826+2637
J0528+2200
J0358+5413
J0659+1414
J0108-1431
J2144-3933||| אחד הפולסרים האיטיים: סיבוב אחד ב-8.5 שניות.|One of the slowest radio pulsars: one turn in 8.5 seconds.
J0205+6449
J0540-6919|||פולסר צעיר בענן המגלני הגדול.|A young pulsar in the Large Magellanic Cloud.
J0537-6910
J1513-5908
J1124-5916
J1833-1034
J2229+6114
J0007+7303
J2021+3651
J2225+6535|פולסר הגיטרה|Guitar Nebula pulsar|נע במהירות גבוהה ומשאיר שובל בצורת גיטרה.|Races through space and leaves a guitar-shaped wake.
J1809-2332
J1826-1334
J0030+0451|||כוכב הנייטרונים הראשון שמסתו ורדיוסו נמדדו יחד בטלסקופ NICER.|The first neutron star whose mass and radius were measured together by NICER.
J0740+6620|||מכוכבי הנייטרונים המסיביים שנמדדו, כשתי מסות שמש.|Among the most massive neutron stars measured, about two solar masses.
J0348+0432
J1614-2230
J1713+0747
J1909-3744
J1023+0038
J1744-1134
J0613-0200
''')


def pulsars():
    src = json.load(open(ST / 'plugins/Pulsars/resources/pulsars.json'))['pulsars']
    rows = []
    for t in PULSARS:
        t = t + [None] * (5 - len(t))
        p = src.get('PSR ' + t[0])
        if not p:
            print('  pulsar not in source:', t[0])
            continue
        per = p.get('period') or (1 / p['frequency'] if p.get('frequency') else None)
        dist = p.get('adistance') or p.get('distance')
        b = (p.get('bdesignation') or '').replace('PSR ', '') or None
        rows.append([t[0], b, t[1], t[2], num(sexa(p['RA'], True), 5), num(sexa(p['DE']), 5), sig(per, 10),
                     sig(dist * 3261.56, 3) if dist else None, 'measured' if p.get('adistance') or p.get('parallax') else 'model' if dist else None,
                     p.get('s1400'), 1 if (p.get('eccentricity') is not None or 'BINARY' in str(p.get('notes'))) else None, t[3], t[4]])
    for r in rows:
        r.pop(10)
    write('pulsars.json', ST_SRC + ' pulsars.json, from the ATNF Pulsar Catalogue v2.9.0 (http://www.atnf.csiro.au/research/pulsar/psrcat/)',
          GPL + '; ATNF catalogue cited: Manchester et al. 2005, AJ 129, 1993', 'ATNF v2.9.0',
          ['id', 'b', 'he', 'en', 'ra', 'dec', 'period', 'ly', 'dist', 's1400', 'noteHe', 'noteEn'], rows,
          units='period seconds, s1400 mJy', note='dist "model": distance from the electron density along the line of sight, often wrong by tens of percent. '
          'None of these can be seen through an amateur telescope')


HOLES = table('''
# id | he | en | status | ra | dec | mass low | mass high | ly | period days | mag | year | note he | note en | url
Sgr A*|קשת A*|Sagittarius A*|confirmed|17h45m40.0409s|-29d00m28.118s|4.285e6|4.309e6|26996|||1974|החור השחור במרכז שביל החלב. צולם על ידי טלסקופ אופק האירועים, והתמונה פורסמה ב-2022.|The black hole at the centre of the Milky Way. Imaged by the Event Horizon Telescope, released in 2022.|https://en.wikipedia.org/wiki/Sagittarius_A*
M87*|M87*|M87*|confirmed|12h30m49.42338s|+12d23m28.0439s|5.8e9|7.2e9|53500000||||החור השחור הראשון שצולם, באפריל 2019.|The first black hole ever imaged, in April 2019.|https://en.wikipedia.org/wiki/Messier_87
Cyg X-1|ברבור X-1|Cygnus X-1|confirmed|19h58m21.67574s|+35d12m05.7845s|12.8|23.4|7300|5.599829|8.9|1964|המועמד הראשון שהוכר כחור שחור. הכוכב הכחול שמקיף אותו, HDE 226868, נראה במשקפת טובה. המסה במחלוקת: 14 עד 21 מסות שמש.|The first widely accepted black hole. Its blue companion HDE 226868 can be seen in good binoculars. The mass is disputed: 14 to 21 solar masses.|https://en.wikipedia.org/wiki/Cygnus_X-1
Gaia BH1|גאיה BH1|Gaia BH1|confirmed|17h28m41.09661s|-00d34m51.5234s|9.17|9.72|1560|185.387|13.77|2022|החור השחור הקרוב ביותר הידוע. שקט לגמרי: התגלה רק מתנועת הכוכב שלידו.|The nearest known black hole. It is quiet and was found only through the motion of its companion.|https://en.wikipedia.org/wiki/Gaia_BH1
Gaia BH2|גאיה BH2|Gaia BH2|confirmed|13h50m16.748s|-59d14m20.33s|8.6|9.3|3800|1277|12.711|2023|חור שחור שקט שענק אדום מקיף אותו ב-3.5 שנים.|A quiet black hole circled by a red giant every 3.5 years.|https://en.wikipedia.org/wiki/Gaia_BH2
Gaia BH3|גאיה BH3|Gaia BH3|confirmed|19h39m18.71s|+14d55m54.0s|32.6|33.6|1936|4226||2024|החור השחור הכוכבי הכבד ביותר הידוע בשביל החלב, כ-33 מסות שמש.|The heaviest stellar black hole known in the Milky Way, about 33 solar masses.|https://en.wikipedia.org/wiki/Gaia_BH3
V404 Cyg|V404 ברבור|V404 Cygni|confirmed|20h24m03.82s|+33d52m02.0s|8.4|9.6|7800|6.47129|11.2-18.8|1989|מתפרץ מדי כמה עשורים. בהתפרצות של 2015 נראה בטלסקופים של חובבים.|Erupts every few decades. Amateurs saw it brighten in 2015.|https://en.wikipedia.org/wiki/V404_Cygni
V616 Mon|A0620-00|A0620-00|confirmed|06h22m44.542s|-00d20m44.29s|4.6|12.9|4700|0.323014|18.3|1986|אחד מהחורים השחורים הקרובים במערכות שפולטות קרני X. המרחק והמסה אינם ודאיים.|One of the nearest black holes in an X-ray binary. Distance and mass are uncertain.|https://en.wikipedia.org/wiki/A0620-00
GRS 1915+105|GRS 1915+105|GRS 1915+105|confirmed|19h15m11.6s|+10d56m44s|10.6|14.4|28000|||1992|"מיקרו-קוואזר" שזורק סילוני חומר כמעט במהירות האור.|A microquasar that throws out jets at almost the speed of light.|https://en.wikipedia.org/wiki/GRS_1915%2B105
V1033 Sco|GRO J1655-40|GRO J1655-40|confirmed|16h54m00.14s|-39d50m44.9s|6.8|7.24|10400|2.6|14.0-17.3|1994|מיקרו-קוואזר בעקרב. ייתכן שהוא קרוב הרבה יותר.|A microquasar in Scorpius. It may be much closer than listed.|https://en.wikipedia.org/wiki/GRO_J1655-40
KV UMa|XTE J1118+480|XTE J1118+480|confirmed|11h18m10.80s|+48d02m12.3s|6|8.1|5720|||2000|חור שחור בהילה של שביל החלב, רחוק ממישור הגלקסיה.|A black hole in the halo of the Milky Way, far from the disc.|https://en.wikipedia.org/wiki/XTE_J1118%2B480
V3721 Oph|MAXI J1820+070|MAXI J1820+070|confirmed|18h20m21.942s|+07d11m07.28s|5|10|9700|0.68549||2018|התפרצות בהירה ב-2018 אפשרה למדוד אותו היטב.|A bright outburst in 2018 allowed detailed measurements.|https://en.wikipedia.org/wiki/MAXI_J1820%2B070
OGLE-2011-BLG-0462|OGLE-2011-BLG-0462|OGLE-2011-BLG-0462|confirmed|17h51m40.21s|-29d53m26.5s|5.8|8.4|5150|||2022|חור שחור בודד, בלי כוכב מלווה. התגלה כשכופף את אורו של כוכב רחוק.|An isolated black hole with no companion, found when it bent the light of a distant star.|https://en.wikipedia.org/wiki/List_of_nearest_known_black_holes
LMC X-1|הענן המגלני הגדול X-1|LMC X-1|confirmed|05h39m38.8284s|-69d44m35.5315s|9.5|12.3|180000|3.90917|||חור שחור בגלקסיה אחרת, בענן המגלני הגדול.|A black hole in another galaxy, the Large Magellanic Cloud.|https://en.wikipedia.org/wiki/LMC_X-1
SS 433|SS 433|SS 433|candidate|19h11m49.56s|+04d58m57.8s|||18000|13.082|13.0-17.3|1977|כוכב מלווה מזין דיסק וסילונים שנעים ברבע ממהירות האור. רוב החוקרים מעריכים שזה חור שחור, אך המסה אינה מוסכמת.|A companion star feeds a disc and jets moving at a quarter of light speed. Probably a black hole, but the mass is not agreed.|https://en.wikipedia.org/wiki/SS_433
OJ 287|OJ 287|OJ 287|candidate|08h54m48.9s|+20d06m31s|||3500000000|4400|15.43||גלקסיה פעילה שאולי יש במרכזה שני חורים שחורים. הטענה שהראשי הוא בן 18 מיליארד מסות שמש שנויה במחלוקת מאז 2023.|An active galaxy that may hold two black holes. The claimed 18 billion solar mass primary has been disputed since 2023.|https://en.wikipedia.org/wiki/OJ_287
HR 6819|HR 6819|HR 6819|refuted|18h17m07.53s|-56d01m24.06s|||1100||5.4|2020|הוכרז ב-2020 כחור השחור הקרוב ביותר. ב-2022 התברר שאין שם חור שחור אלא שני כוכבים.|Announced in 2020 as the nearest black hole. In 2022 it turned out to be two ordinary stars.|https://en.wikipedia.org/wiki/HR_6819
''')


def blackholes():
    rows = []
    for r in HOLES:
        m = r[10]
        rows.append([r[0], r[1], r[2], r[3], num(sexa(r[4], True), 5), num(sexa(r[5]), 5), num(r[6]), num(r[7]), num(r[8]), num(r[9]),
                     None if m is None else m if '-' in m else num(m), num(r[11]), r[12], r[13], r[14]])
    write('blackholes.json', 'Wikipedia articles named in every row, read 2026-12-27', 'facts cited from CC-BY-SA-4.0 articles; texts written here', '2026-12',
          ['id', 'he', 'en', 'status', 'ra', 'dec', 'massLo', 'massHi', 'ly', 'period', 'mag', 'year', 'noteHe', 'noteEn', 'url'], rows,
          units='mass in solar masses (range of published values), period days, mag of the visible companion',
          note='status: confirmed, candidate or refuted')


SN_HE = {'185A': ('סופרנובה 185', 'נרשמה בסין כ"כוכב אורח" בשנת 185. הסופרנובה המתועדת העתיקה ביותר.', 'Recorded in China as a guest star in the year 185. The oldest recorded supernova.'),
         '1006A': ('סופרנובה 1006', 'האירוע הכוכבי הבהיר ביותר בתולדות הרישום. נראתה גם ביום.', 'The brightest stellar event in recorded history. Visible in daylight.'),
         '1054A': ('סופרנובה 1054', 'יצרה את ערפילית הסרטן. נראתה ביום במשך כשלושה שבועות.', 'Created the Crab Nebula. Seen in daylight for about three weeks.'),
         '1181A': ('סופרנובה 1181', 'תועדה בסין וביפן. בשנת 2021 זוהה השריד המשוער, הערפילית Pa 30.', 'Recorded in China and Japan. The probable remnant, the nebula Pa 30, was identified in 2021.'),
         '1572A': ('סופרנובה טיכו', 'טיכו ברהה הראה שהיא רחוקה מהירח, ולכן השמיים משתנים.', 'Tycho Brahe showed it lay beyond the Moon, so the heavens do change.'),
         '1604A': ('סופרנובה קפלר', 'האחרונה בשביל החלב שנראתה בעין בוודאות.', 'The last one in the Milky Way seen for certain with the naked eye.'),
         '1680A': ('קסיופאה A', 'השריד צעיר, כ-350 שנה, אבל אין תיעוד ברור של ההתפוצצות עצמה.', 'The remnant is only about 350 years old, but there is no clear record of the explosion.'),
         '1885A': ('S אנדרומדה', 'הסופרנובה הראשונה שנראתה בגלקסיה אחרת.', 'The first supernova seen in another galaxy.'),
         '1987A': ('סופרנובה 1987A', 'הקרובה ביותר מאז 1604, בענן המגלני הגדול. שעות לפני האור נקלטו ממנה ניטרינו.', 'The nearest since 1604, in the Large Magellanic Cloud. Its neutrinos arrived hours before the light.'),
         '1993J': ('סופרנובה 1993J', 'בגלקסיה M81.', 'In the galaxy M81.'), '2011fe': ('סופרנובה 2011fe', 'בגלקסיית השבשבת M101. נתפסה שעות אחרי ההתפוצצות.', 'In the Pinwheel Galaxy M101. Caught hours after it exploded.'),
         '2014j': ('סופרנובה 2014J', 'בגלקסיית הסיגר M82.', 'In the Cigar Galaxy M82.'), '2023ixf': ('סופרנובה 2023ixf', 'בגלקסיית השבשבת M101. נראתה בטלסקופים קטנים.', 'In the Pinwheel Galaxy M101. Visible in small telescopes.')}


def supernova():
    src = json.load(open(ST / 'plugins/Supernovae/resources/supernovae.json'))['supernova']
    rows = []
    for k, v in src.items():
        dec = sexa(v['delta'])
        if k == '1989B':
            dec = sexa('+13d00m19s')  # the source repeats the declination of SN 1987A; host NGC 3627 (M66) is at +13.0
        he, nh, ne = SN_HE.get(k, (None, None, None))
        y = re.match(r'\d+', k)[0]
        rows.append(['SN ' + (y if len(y) < 4 or int(y) < 1885 else k.replace('2014j', '2014J')), he, v.get('note'), v['type'], v['maxMagnitude'], num(v['peakJD'], 1),
                     num(sexa(v['alpha'], True), 4), num(dec, 4), num(v['distance'] * 1000) if v.get('distance') else None,
                     'Milky Way' if v.get('distance') and v['distance'] < 100 else None, nh, ne])
    rows.sort(key=lambda r: r[5])
    write('supernova.json', ST_SRC + ' supernovae.json', GPL, '2026 (file of the Stellarium commit of 2026-12-27)',
          ['id', 'he', 'en', 'type', 'mag', 'peak', 'ra', 'dec', 'ly', 'galaxy', 'noteHe', 'noteEn'], rows,
          units='peak JD', note='magnitudes and dates of the oldest events are reconstructions from chronicles. The 386 and 393 events are possible supernovae. '
          'Declination of SN 1989B corrected here (the source carries that of SN 1987A)')


# -------------------------------------------------------------------- moon
# name | he | tip he | tip en     (selection; coordinates and sizes come from the IAU nomenclature)
MOON_FEATURES = table('''
Mare Imbrium|ים הגשמים|אגן ענק מוקף הרים. טוב מיום 8 עד מלא.|A huge basin ringed by mountains. Good from day 8 to full.
Mare Serenitatis|ים הרוגע|חפש בצידו המזרחי רכס מפותל, "הרכס הנחשי".|Look for the winding wrinkle ridge on its eastern side.
Mare Tranquillitatis|ים השלווה|כאן נחתה אפולו 11. הגוון כחלחל מעט לעומת ים הרוגע הסמוך.|Apollo 11 landed here. Slightly bluer than the neighbouring Sea of Serenity.
Mare Crisium|ים המשברים|אליפסה כהה וסגורה ליד השפה המזרחית. נראה כבר בסהר דק, וגם בעין.|A closed dark oval near the eastern limb. Visible in a thin crescent, even to the eye.
Mare Fecunditatis|ים הפוריות
Mare Nectaris|ים הנקטר
Mare Nubium|ים העננים
Mare Humorum|ים הלחות
Mare Frigoris|ים הקור
Mare Vaporum|ים האדים
Mare Cognitum|הים הידוע
Mare Insularum|ים האיים
Mare Humboldtianum|ים הומבולדט|נראה רק כשהנדנוד של הירח חושף את השפה הצפון־מזרחית.|Visible only when libration tips the north-eastern limb toward us.
Mare Orientale|הים המזרחי|אגן טבעות ענק ממש מעבר לשפה המערבית. רק שוליו נראים, וגם זה בנדנוד טוב.|A giant ringed basin just past the western limb. Only its edge shows, at good libration.
Mare Smythii|ים סמית
Mare Marginis|ים השוליים
Mare Australe|הים הדרומי
Mare Moscoviense|ים מוסקבה
Mare Undarum
Mare Spumans
Mare Anguis
Mare Ingenii
Oceanus Procellarum|אוקיינוס הסערות|מישור הלבה הגדול בירח. מכסה את רוב הצד המערבי.|The largest lava plain on the Moon. It covers most of the western side.
Sinus Iridum|מפרץ הקשתות|ביום 10 פסגות הג׳ורה מוארות מעל רצפה חשוכה ונוצרת "ידית זהב".|Around day 10 the Jura peaks catch the light above a dark floor: the "golden handle".
Sinus Medii|מפרץ המרכז
Sinus Aestuum
Sinus Roris|מפרץ הטל
Sinus Asperitatis
Sinus Amoris
Palus Putredinis
Palus Somni
Palus Epidemiarum
Lacus Mortis|אגם המוות
Lacus Somniorum|אגם החלומות
Lacus Veris|אגם האביב
Montes Apenninus|הרי האפנינים|שרשרת ההרים המרשימה בירח, עד 5 ק״מ גובה. הזמן הטוב: יום 7 עד 9.|The most impressive range on the Moon, up to 5 km high. Best on days 7 to 9.
Montes Alpes|הרי האלפים
Montes Caucasus|הרי הקווקז
Montes Carpatus|הרי הקרפטים
Montes Jura|הרי הג׳ורה
Montes Haemus
Montes Taurus|הרי הטאורוס
Montes Pyrenaeus|הרי הפירנאים
Montes Riphaeus
Montes Cordillera|הרי הקורדיירה
Montes Rook|הרי רוק
Montes Teneriffe|הרי טנריף
Montes Recti
Montes Spitzbergen
Montes Harbinger
Montes Agricola
Montes Archimedes
Mons Pico|הר פיקו|פסגה בודדה דרומית לפלאטו. בזריחה היא מטילה צל ארוך וחד.|A lone peak south of Plato. At sunrise it throws a long sharp shadow.
Mons Piton|הר פיטון|הר בודד בים הגשמים, בהיר מאוד סמוך לקו האור.|A single mountain in Mare Imbrium, brilliant near the terminator.
Mons Hadley
Mons Hadley Delta
Mons Huygens|הר הויגנס|ההר הגבוה באפנינים, כ-5.5 ק״מ מעל המישור.|The highest of the Apennines, about 5.5 km above the plain.
Mons Rümker|הר רימקר|גבעה געשית רחבה ונמוכה. רואים אותה רק בתאורה נמוכה, יום 12 עד 13.|A broad low volcanic mound. Shows only in low light, days 12 to 13.
Mons Gruithuisen Gamma
Mons Gruithuisen Delta
Mons La Hire
Mont Blanc|מון בלאן
Mons Mouton|הר מוטון
Mons Bradley
Mons Wolff
Vallis Alpes|עמק האלפים|חתך ישר באורך כ-155 ק״מ דרך ההרים. טלסקופ 80 מ״מ מספיק.|A straight cut about 155 km long through the mountains. An 80 mm telescope is enough.
Vallis Schröteri|עמק שרטר|העמק המפותל הגדול בירח, יוצא ליד אריסטרכוס. יום 11 עד 12.|The largest winding valley on the Moon, starting beside Aristarchus. Days 11 to 12.
Vallis Rheita|עמק רייטה|שרשרת מכתשים שנראית כעמק ארוך. בולט בסהר של יום 4.|A chain of craters that looks like one long valley. Striking in the day 4 crescent.
Vallis Snellius
Rupes Recta|החומה הישרה|שבר באורך כ-115 ק״מ. קו שחור דק ביום 8, וקו לבן אחרי הירח המלא.|A fault about 115 km long. A thin black line on day 8, a white line after full Moon.
Rupes Altai|מצוק אלטאי|קשת המצוקים של שולי אגן הנקטר. יום 5 עד 6, וטובה במיוחד ביום 18 עד 19.|The curved scarp around the Nectaris basin. Days 5 to 6, and best on days 18 to 19.
Rupes Cauchy|מצוק קושי
Rupes Liebig
Promontorium Laplace|כף לפלס
Promontorium Heraclides|כף הרקלידס
Promontorium Agarum
Reiner Gamma|ריינר גמא|כתם בהיר ומפותל בלי שום תבליט. נוצר בגלל שדה מגנטי מקומי.|A bright swirl with no relief at all, linked to a local magnetic field.
Catena Davy|שרשרת דייווי|שורת מכתשים זעירים, אתגר לטלסקופ 200 מ״מ.|A row of tiny craters, a challenge for a 200 mm telescope.
Catena Abulfeda
Rima Hadley|נקיק האדלי|כאן נסעו אנשי אפולו 15. צר מאוד, דורש טלסקופ 150 מ״מ ולילה יציב.|Apollo 15 drove along it. Very narrow: 150 mm and steady air.
Rima Hyginus|נקיק היגינוס|קו שבור עם מכתש במרכזו. יום 7, טלסקופ 80 מ״מ.|A bent line with a crater in the middle. Day 7, an 80 mm telescope.
Rima Ariadaeus|נקיק אריאדאוס|תעלה ישרה באורך כ-250 ק״מ ליד היגינוס.|A straight trench about 250 km long near Hyginus.
Rimae Triesnecker|נקיקי טריסנקר|רשת סדקים עדינה. יום 7 והגדלה 150.|A delicate net of cracks. Day 7 at a power of 150.
Rimae Sirsalis|נקיק סירסליס|מהנקיקים הארוכים בירח.|One of the longest rilles on the Moon.
Rimae Hippalus
Rimae Gassendi
Rimae Bürg
Rima Cauchy
Rima Marius
Rimae Petavius
Rima Birt
Rimae Janssen
Tycho|טיכו|מכתש צעיר, כ-108 מיליון שנה. סביב הירח המלא קרניו נמתחות על פני חצי הדיסק.|A young crater, about 108 million years old. Near full Moon its rays reach across half the disc.
Copernicus|קופרניקוס|קירות מדורגים והר מרכזי. יום 9 עד 10 הוא הזמן הטוב.|Terraced walls and central peaks. Best on days 9 to 10.
Kepler|קפלר|קטן, עם מערכת קרניים בהירה.|Small, with a bright ray system.
Aristarchus|אריסטרכוס|הנקודה הבהירה ביותר בצד הקרוב. נראה לפעמים גם באור הארץ.|The brightest spot on the near side. Sometimes visible even in earthshine.
Plato|פלאטו|רצפה כהה וחלקה. נסה לספור בה מכתשונים.|A smooth dark floor. Try to count the craterlets on it.
Clavius|קלוויוס|מכתש ענק עם קשת של מכתשים קטנים בתוכו. יום 8 עד 9.|A huge crater with an arc of smaller ones inside. Days 8 to 9.
Ptolemaeus|תלמי|מישור רחב מוקף חומה, ראשון בשרשרת של שלושה. יום 7 עד 8.|A wide walled plain, first in a chain of three. Days 7 to 8.
Alphonsus|אלפונסוס|יש בו הר מרכזי וכתמים געשיים כהים. חברו של תלמי.|Has a central peak and dark volcanic patches. Neighbour of Ptolemaeus.
Arzachel|ארזחל|הדרומי והחד בשלישיית תלמי.|The southern and sharpest of the Ptolemaeus trio.
Theophilus|תאופילוס|עם קירילוס וקתרינה הוא יוצר שלישייה מרשימה ביום 5 עד 6.|With Cyrillus and Catharina it makes a fine trio on days 5 to 6.
Cyrillus|קירילוס
Catharina|קתרינה
Langrenus|לנגרנוס|גדול ומדורג, ליד השפה המזרחית. יום 3, וגם מיד אחרי הירח המלא.|Large and terraced near the eastern limb. Day 3, and again just after full Moon.
Petavius|פטביוס|סדק ישר נמתח מההר המרכזי אל הדופן. נראה בטלסקופ 60 מ״מ ביום 3 עד 4.|A straight crack runs from the central peak to the wall. A 60 mm telescope shows it on days 3 to 4.
Posidonius|פוסידוניוס|קירות כפולים ורשת סדקים. יום 5 עד 6.|Double walls and a web of cracks. Days 5 to 6.
Gassendi|גסנדי|על שפת ים הלחות, רצפה מלאה סדקים. יום 11.|On the shore of Mare Humorum, its floor is full of cracks. Day 11.
Archimedes|ארכימדס|רצפה חלקה שמולאה בלבה, מצפון לאפנינים. יום 8.|A smooth lava-filled floor north of the Apennines. Day 8.
Eratosthenes|ארטוסתנס|בקצה הרי האפנינים. כמעט נעלם בירח מלא.|At the end of the Apennines. Almost vanishes at full Moon.
Aristoteles|אריסטו|זוג יפה עם אאודוקסוס. יום 6.|A handsome pair with Eudoxus. Day 6.
Eudoxus|אאודוקסוס
Grimaldi|גרימלדי|אגן כהה ליד השפה המערבית. קל לראות אותו גם בירח מלא.|A dark basin near the western limb, easy even at full Moon.
Schickard|שיקארד|מכתש ענק עם רצפה בשני גוונים. יום 12 עד 13.|A giant crater with a two-toned floor. Days 12 to 13.
Messier|מסייה|שני מכתשים מוארכים ושני פסים בהירים כמו זנב של שביט.|Two stretched craters with two bright streaks like a comet's tail.
Proclus|פרוקלוס|קרניו חסרות בצד אחד, סימן לפגיעה בזווית נמוכה.|Its rays are missing on one side, the mark of a low-angle impact.
Wargentin|ורגנטין|מכתש שמולא בלבה עד השפה ונראה כמו במה. ליד שיקארד.|A crater filled with lava to the brim, like a raised stage. Beside Schickard.
Bailly|בייי
Schiller|שילר|מוארך כמו טביעת רגל. יום 11.|Stretched like a footprint. Day 11.
Linné|לינה|כתם בהיר קטן בים הרוגע. המכתש עצמו רק 2 ק״מ.|A small bright spot in Mare Serenitatis. The crater itself is only 2 km wide.
Autolycus|אוטוליקוס
Aristillus|אריסטילוס
Cassini|קסיני
Hipparchus|היפרכוס
Albategnius|אלבתאני
Walther|ולתר
Purbach|פורבאך
Regiomontanus|רגיומונטנוס
Maginus|מגינוס
Longomontanus|לונגומונטנוס
Stöfler|שטפלר
Maurolycus|מאורוליקוס
Janssen|ינסן
Hercules|הרקולס
Atlas|אטלס
Endymion|אנדימיון
Cleomedes|קלאומדס
Macrobius|מקרוביוס
Geminus|גמינוס
Messala
Gauss|גאוס
Vendelinus
Furnerius
Humboldt|הומבולדט
Piccolomini|פיקולומיני
Fracastorius|פרקסטוריוס
Fernelius
Werner
Aliacensis
Pitatus|פיטאטוס
Bullialdus|בוליאלדוס
Guericke
Fra Mauro|פרה מאורו
Bonpland
Parry
Reinhold
Lansberg
Encke
Marius|מריוס
Reiner
Hevelius|הווליוס
Cavalerius
Riccioli|ריצ׳ולי
Letronne
Billy
Hansteen
Mersenius
Byrgius
Vieta
Doppelmayer
Campanus
Mercator
Wilhelm
Hainzel
Phocylides
Nasmyth
Moretus
Newton|ניוטון
Scheiner
Blancanus
Gruemberger
Curtius
Zach
Manzinus
Timocharis
Lambert
Euler|אוילר
Pytheas
Delisle
Diophantus
Mairan
Sharp
Bianchini
Harpalus
Philolaus
Anaximander
Pythagoras|פיתגורס
J. Herschel
Goldschmidt
W. Bond
Archytas
Meton
Barrow
Bürg
Plana
Franklin
Cepheus
Römer
Le Monnier
Littrow
Vitruvius
Plinius|פליניוס
Dawes
Menelaus|מנלאוס
Manilius
Agrippa
Godin
Triesnecker
Bode
Pallas
Ukert
Julius Caesar|יוליוס קיסר
Arago
Lamont
Ross
Maskelyne
Moltke
Armstrong|ארמסטרונג|מכתש של 4 ק״מ ליד אתר אפולו 11. דרוש טלסקופ 200 מ״מ.|A 4 km crater near the Apollo 11 site. Needs a 200 mm telescope.
Aldrin|אלדרין
Collins|קולינס
Sabine
Ritter
Delambre
Taruntius
Picard
Peirce
Condorcet
Firmicus
Apollonius
Gutenberg
Goclenius
Magelhaens
Colombo
Santbech
Metius
Fabricius|פבריציוס
Rheita
Steinheil
Vlacq
Abulfeda|אבו אל-פידא
Descartes|דקארט
Kant|קאנט
Sacrobosco
Azophi
Apianus
Playfair
Heinsius
Birt|בירט
Thebit
Lalande
Mösting
Gambart
Hortensius
Krieger
Prinz
Herodotus
Gruithuisen
Tsiolkovskiy|ציולקובסקי
Korolev|קורוליוב
Apollo|אפולו
Hertzsprung|הרצשפרונג
Mendeleev|מנדלייב
Gagarin|גגארין
Schrödinger|שרדינגר
Von Kármán|פון קרמן
Shackleton|שקלטון
Einstein|איינשטיין
''')
LANDINGS = table('''
# id | he | en | kind | date UTC | lat | lon | note he | note en
Luna 9|לונה 9|Luna 9|lander|1966-02-03|7.08|-64.37|הנחיתה הרכה הראשונה בירח.|The first soft landing on the Moon.
Surveyor 1|סרוויור 1|Surveyor 1|lander|1966-06-02|-2.474|-43.339|הנחיתה הרכה האמריקאית הראשונה.|The first American soft landing.
Luna 13|לונה 13|Luna 13|lander|1966-12-24|18.87|-62.05|מדדה את צפיפות הקרקע.|Measured the density of the soil.
Surveyor 3|סרוויור 3|Surveyor 3|lander|1967-04-20|-3.015|-23.418|אנשי אפולו 12 הגיעו אליה ברגל והחזירו ממנה מצלמה.|The Apollo 12 crew walked to it and brought its camera home.
Surveyor 5|סרוויור 5|Surveyor 5|lander|1967-09-11|1.461|23.195|ניתוח כימי ראשון של קרקע הירח.|First chemical analysis of lunar soil.
Surveyor 6|סרוויור 6|Surveyor 6|lander|1967-11-10|0.474|-1.428|המריאה לשניות ונחתה שוב, 2.5 מטר משם.|Lifted off for a moment and landed again 2.5 metres away.
Surveyor 7|סרוויור 7|Surveyor 7|lander|1968-01-10|-40.980|-11.514|נחתה ליד המכתש טיכו.|Landed near the crater Tycho.
Apollo 11|אפולו 11|Apollo 11|crewed|1969-07-20|0.67416|23.47314|ניל ארמסטרונג ובאז אולדרין, בני האדם הראשונים על הירח.|Neil Armstrong and Buzz Aldrin, the first people on the Moon.
Apollo 12|אפולו 12|Apollo 12|crewed|1969-11-19|-3.0128|-23.4219|נחיתה מדויקת ליד סרוויור 3.|A precise landing next to Surveyor 3.
Luna 16|לונה 16|Luna 16|sample|1970-09-20|-0.68|56.30|החללית הרובוטית הראשונה שהחזירה דגימות מהירח.|The first robotic craft to bring back lunar samples.
Lunokhod 1|לונוחוד 1 (לונה 17)|Lunokhod 1 (Luna 17)|rover|1970-11-17|38.28|-35.00|הרכב הראשון שנסע על עולם אחר.|The first rover to drive on another world.
Apollo 14|אפולו 14|Apollo 14|crewed|1971-02-05|-3.64589|-17.47194|אלן שפרד ואדגר מיטשל ברמות פרה מאורו.|Alan Shepard and Edgar Mitchell in the Fra Mauro highlands.
Apollo 15|אפולו 15|Apollo 15|crewed|1971-07-30|26.13239|3.63330|הנסיעה הראשונה ברכב ירח, ליד נקיק האדלי.|The first drive of the lunar roving vehicle, by Hadley Rille.
Luna 20|לונה 20|Luna 20|sample|1972-02-21|3.57|56.50|החזירה דגימה מאזור הררי.|Returned a sample from the highlands.
Apollo 16|אפולו 16|Apollo 16|crewed|1972-04-21|-8.9734|15.5011|הנחיתה המאוישת היחידה ברמות המרכזיות.|The only crewed landing in the central highlands.
Apollo 17|אפולו 17|Apollo 17|crewed|1972-12-11|20.1911|30.7723|הנחיתה המאוישת האחרונה עד היום.|The last crewed landing so far.
Lunokhod 2|לונוחוד 2 (לונה 21)|Lunokhod 2 (Luna 21)|rover|1973-01-15|25.85|30.45|נסעה כ-39 ק״מ.|Drove about 39 km.
Luna 23|לונה 23|Luna 23|sample|1974-11-06|12.75|62.20|ניזוקה בנחיתה ולא החזירה דגימה.|Damaged on landing and returned no sample.
Luna 24|לונה 24|Luna 24|sample|1976-08-18|12.75|62.20|הדגימה הסובייטית האחרונה.|The last Soviet sample return.
Chang'e 3|צ׳אנג-אה 3|Chang'e 3|rover|2013-12-14|44.12|-19.52|הנחיתה הרכה הראשונה מאז 1976, עם הרכב יוטו.|The first soft landing since 1976, with the Yutu rover.
Chang'e 4|צ׳אנג-אה 4|Chang'e 4|rover|2019-01-03|-45.456|177.589|הנחיתה הראשונה בצד הרחוק של הירח.|The first landing on the far side of the Moon.
Beresheet|בראשית|Beresheet|crash|2019-04-11|32.5956|19.3496|החללית הישראלית הראשונה שהגיעה לירח. המנוע כבה בזמן הנחיתה והיא התרסקה.|The first Israeli spacecraft to reach the Moon. Its engine cut out during landing and it crashed.
Chang'e 5|צ׳אנג-אה 5|Chang'e 5|sample|2020-12-01|43.058|-51.916|החזירה 1.7 ק״ג של דגימות.|Returned 1.7 kg of samples.
Chandrayaan-3|צ׳אנדריאן 3|Chandrayaan-3|rover|2023-08-23|-69.373|32.319|הנחיתה הראשונה של הודו, באזור הדרומי.|India's first landing, in the southern polar region.
SLIM|SLIM|SLIM|lander|2024-01-19|-13.316|25.251|נחיתה יפנית מדויקת, אבל על הצד.|A pinpoint Japanese landing, but on its side.
IM-1|אודיסאוס (IM-1)|Odysseus (IM-1)|lander|2024-02-22|-80.13|1.44|הנחיתה הפרטית המוצלחת הראשונה. החללית נטתה על צידה.|The first successful private lander. It ended up tilted.
Chang'e 6|צ׳אנג-אה 6|Chang'e 6|sample|2024-06-01|-41.639|-153.985|החזירה את הדגימות הראשונות מהצד הרחוק.|Returned the first samples from the far side.
Blue Ghost M1|בלו גוסט 1|Blue Ghost Mission 1|lander|2025-03-02|18.562|61.810|נחיתה פרטית מוצלחת במלואה, בים המשברים.|A fully successful private landing in Mare Crisium.
IM-2|אתנה (IM-2)|Athena (IM-2)|lander|2025-03-06|-84.791|29.196|נחתה על הצד במכתש קטן ופעלה זמן קצר.|Landed on its side in a small crater and worked only briefly.
''')
KIND = {'AA': 'crater', 'ME': 'mare', 'OC': 'mare', 'SI': 'bay', 'PA': 'marsh', 'LC': 'lake', 'MO': 'mountain', 'VA': 'valley',
        'RU': 'scarp', 'PR': 'cape', 'AL': 'swirl', 'CA': 'chain', 'RI': 'rille'}


def moon():
    pat = re.compile(r'Moon\t(\d+)\t_\("(.*?)"(?:,"(.*?)")?\)\t(\w\w)\t(\S+)\t(\S+)\t(\S+)')
    feats = {}
    with gzip.open(ST / 'data/nomenclature.dat', 'rt', encoding='utf-8') as h:
        for l in h:
            m = pat.match(l)
            if m and m[4] in KIND:
                feats.setdefault(m[2], m)
    rows, seen = [], set()
    for t in MOON_FEATURES:
        t = t + [None] * (4 - len(t))
        m = feats.get(t[0])
        if not m or t[0] in seen:
            print('  no lunar feature', t[0])
            continue
        seen.add(t[0])
        lat, lon = float(m[5]), (float(m[6]) + 180) % 360 - 180
        # mean age at which the Sun rises there: the terminator crosses 12.19 degrees a day, 0 at first quarter
        age = round((90 - lon) / 12.19, 1) if abs(lon) <= 90 else None
        rows.append([t[0], t[1], KIND[m[4]], num(lat, 2), num(lon, 2), num(m[7], 1), age, t[2], t[3]])
    sites = [[r[0], r[1], r[2], r[3], r[4], num(r[5]), num(r[6]), r[7], r[8]] for r in LANDINGS]
    write('moon.json', 'IAU Gazetteer of Planetary Nomenclature (https://planetarynames.wr.usgs.gov) through ' + ST_SRC + ' nomenclature.dat. '
          'Landing sites: NASA NSSDC lunar_sites (Apollo, LRO coordinates), Wikipedia "List of artificial objects on the Moon", "IM-1", "Beresheet"',
          'IAU/USGS: public domain; ' + GPL + '; site coordinates cited as facts', '2026',
          ['name', 'he', 'kind', 'lat', 'lon', 'diam', 'sunAge', 'tipHe', 'tipEn'], rows,
          siteCols=['id', 'he', 'en', 'kind', 'date', 'lat', 'lon', 'noteHe', 'noteEn'], sites=sites,
          units='degrees, east longitude positive, km',
          note='sunAge: mean age of the Moon in days when the Sun rises on the feature; it looks best in the day or two after. Null on the far side. '
          'Hebrew names of the less known features are transliterations')


# ---------------------------------------------------------------- missions
# Heliocentric ICRF state at 2027-01-01 TDB (au, au/day), JPL Horizons; asymptotes: Bailer-Jones & Farnocchia 2019, arXiv:1912.03503
STATES = {
    'Voyager 1': ([-32.27297982113355, -165.7835044766208, 36.59225013336464], [-1.194816646505571e-3, -9.471116112201909e-3, 2.082342474389048e-3], (262.8760, 12.3199, 16.6048)),
    'Voyager 2': ([40.11361941555709, -61.29587917856030, -125.0015583469204], [2.427779606147776e-3, -2.349667530354184e-3, -8.141672615278581e-3], (316.2717, -67.5491, 14.8550)),
    'Pioneer 10': ([24.13626626053215, 125.7717241898962, 62.62092834829912], [7.088577000962004e-4, 6.096690555660826e-3, 3.022759463620102e-3], (83.4169, 26.2171, 11.3149)),
    'Pioneer 11': ([29.30153089325810, -113.4005410927589, -18.25622874200957], [2.331816616555810e-3, -5.907191380353588e-3, -1.031063531545037e-3], (291.8277, -9.2212, 10.4439)),
    'New Horizons': ([21.12912305683463, -58.66711572324139, -22.91032527061245], [3.063981145421120e-3, -6.726155327156026e-3, -2.606985031863515e-3], None)}
MISSIONS = table('''
# id | he | launch | status | verified | url | goal he | goal en | status he | status en | place
Voyager 1|וויאג׳ר 1|1977-09-05|active|2026-12-23|https://science.nasa.gov/blogs/voyager/2026/12/22/nasas-voyager-1-returns-science-data-to-earth-again/|חקרה את צדק ואת שבתאי. מאז 2012 היא מודדת את החלל הבין-כוכבי.|Explored Jupiter and Saturn. Since 2012 it has been measuring interstellar space.|העצם הרחוק ביותר ששלח האדם. ב-18 בנובמבר 2026 הגיעה למרחק יום אור מכדור הארץ. שידור הנתונים נפסק ב-14 בנובמבר וחזר ב-19 בדצמבר, והבדיקות נמשכות.|The most distant human-made object. It reached one light-day from Earth on 18 November 2026. Data stopped on 14 November and returned on 19 December; checks continue.|escape
Voyager 2|וויאג׳ר 2|1977-08-20|active|2026-12-21|https://science.nasa.gov/mission/voyager/where-are-voyager-1-and-voyager-2-now/|היחידה שביקרה אצל אורנוס ונפטון. חקרה גם את צדק ואת שבתאי.|The only craft to visit Uranus and Neptune. It also explored Jupiter and Saturn.|בחלל הבין-כוכבי מאז 2018. חלק מהמכשירים כובו כדי לחסוך בחשמל.|In interstellar space since 2018. Some instruments are off to save power.|escape
Pioneer 10|פיוניר 10|1972-03-03|ended|2026-12-07|https://en.wikipedia.org/wiki/List_of_artificial_objects_leaving_the_Solar_System|הראשונה שחצתה את חגורת האסטרואידים וחלפה ליד צדק.|The first to cross the asteroid belt and fly past Jupiter.|הקשר אבד בינואר 2003.|Contact was lost in January 2003.|escape
Pioneer 11|פיוניר 11|1973-04-06|ended|2026-12-07|https://en.wikipedia.org/wiki/List_of_artificial_objects_leaving_the_Solar_System|הראשונה שחלפה ליד שבתאי, ב-1979.|The first to fly past Saturn, in 1979.|הקשר אבד בנובמבר 1995.|Contact was lost in November 1995.|escape
New Horizons|ניו הורייזונס|2006-01-19|active|2026-07-07|https://science.nasa.gov/missions/new-horizons/nasas-new-horizons-spacecraft-wakes-from-hibernation-in-good-health/|חלפה ליד פלוטו ביולי 2015 וליד ארוקות׳ ב-2019.|Flew past Pluto in July 2015 and Arrokoth in 2019.|התעוררה ב-23 ביוני 2026 אחרי 321 ימי תרדמה, במצב תקין.|Woke on 23 June 2026 after 321 days of hibernation, in good health.|escape
Parker Solar Probe|פארקר|2018-08-12|active|2026-12-09|https://science.nasa.gov/blogs/parker-solar-probe/2026/12/09/nasas-parker-solar-probe-marks-30th-solar-encounter/|חוקרת את עטרת השמש מקרוב.|Studies the corona of the Sun from close up.|השלימה את ההתקרבות ה-30 ב-1 בדצמבר 2026, במרחק 6.1 מיליון ק״מ מפני השמש.|Completed its 30th close approach on 1 December 2026, 6.1 million km from the surface of the Sun.|sun
James Webb|טלסקופ החלל ג׳יימס ווב|2021-12-25|active|2026-12-25|https://science.nasa.gov/mission/webb/|טלסקופ חלל באינפרא-אדום, לגלקסיות ראשונות ולאטמוספרות של כוכבי לכת.|An infrared space telescope for early galaxies and planetary atmospheres.|פעיל. נמצא סביב הנקודה L2, כ-1.5 מיליון ק״מ מכדור הארץ.|Active. Orbits the L2 point, about 1.5 million km from Earth.|l2
Hubble|טלסקופ החלל האבל|1990-04-24|active|2026-12-24|https://science.nasa.gov/mission/hubble/hubble-news/|טלסקופ חלל באור נראה ובעל-סגול.|A space telescope for visible and ultraviolet light.|פעיל. מאז יוני 2024 הוא מתכוון בעזרת ג׳ירוסקופ אחד.|Active. Since June 2024 it has been pointing with a single gyroscope.|earth
Solar Orbiter|סולאר אורביטר|2020-02-10|active|2026-11-16|https://en.wikipedia.org/wiki/Solar_Orbiter|מצלמת את השמש מקרוב ואת קטביה מחוץ למישור המילקה.|Images the Sun from close up, and its poles from outside the ecliptic plane.|פעילה. מעבר נוסף ליד נוגה תוכנן ל-24 בדצמבר 2026; לא מצאנו אישור שהתבצע.|Active. Another Venus flyby was planned for 24 December 2026; no confirmation was found.|sun
BepiColombo|בפי-קולומבו|2018-10-20|active|2026-12-10|https://eos.org/research-and-developments/bepicolombo-arrives-at-mercury|שתי חלליות, אירופית ויפנית, לחקר כוכב חמה.|Two craft, European and Japanese, to study Mercury.|נכנסה למסלול סביב כוכב חמה ב-21 בנובמבר 2026. שתי החלליות נפרדו ב-9 בדצמבר.|Entered orbit around Mercury on 21 November 2026. The two craft separated on 9 December.|mercury
Hera|הרה|2024-10-07|active|2026-11-11|https://www.esa.int/articles/hera-spacecraft-in-rectangular-orbit-around-target-asteroids|בודקת את תוצאות הפגיעה המכוונת של DART באסטרואיד דימורפוס.|Examines the result of the deliberate DART impact on the asteroid Dimorphos.|הגיעה אל דידימוס ודימורפוס בסתיו 2026.|Reached Didymos and Dimorphos in autumn 2026.|asteroid
Perseverance|פרסווירנס|2020-07-30|active|2026-12-08|https://www.nasa.gov/missions/mars-2020-perseverance/perseverance-rover/nasas-mars-rovers-close-out-year-of-records-new-science/|מחפשת סימני חיים קדומים במכתש ג׳זרו ואוספת דגימות.|Looks for signs of ancient life in Jezero crater and collects samples.|פעילה. שוברת שיאי נסיעה: 45.2 ק״מ עד אוקטובר 2026.|Active, and holds the off-Earth driving record: 45.2 km by October 2026.|mars
Curiosity|קיוריוסיטי|2011-11-26|active|2026-12-08|https://www.nasa.gov/missions/mars-2020-perseverance/perseverance-rover/nasas-mars-rovers-close-out-year-of-records-new-science/|חוקרת את הר שארפ במכתש גייל.|Explores Mount Sharp in Gale crater.|פעילה, ממשיכה לטפס על ההר.|Active and still climbing the mountain.|mars
MRO|מארס ריקוניסנס אורביטר|2005-08-12|active|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|מצלמת את מאדים בהפרדה גבוהה ומעבירה נתונים מהרכבים.|Images Mars in high resolution and relays data from the rovers.|פעילה.|Active.|mars
Mars Express|מארס אקספרס|2003-06-02|active|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|חוקרת את האטמוספרה ואת הקרח של מאדים.|Studies the atmosphere and ice of Mars.|פעילה.|Active.|mars
ExoMars TGO|אקסומארס TGO|2016-03-14|active|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|מודדת גזים נדירים באטמוספרה של מאדים.|Measures trace gases in the atmosphere of Mars.|פעילה.|Active.|mars
Hope|אל-אמל (הופ)|2020-07-19|active|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|לוויין של איחוד האמירויות לחקר מזג האוויר במאדים.|An orbiter of the United Arab Emirates that studies Martian weather.|פעיל.|Active.|mars
Tianwen-1|טיאנוון 1|2020-07-23|active|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|מקפת סינית. הרכב ג׳ורונג נחת ב-2021 ונדם ב-2022.|A Chinese orbiter. Its rover Zhurong landed in 2021 and fell silent in 2022.|המקפת פעילה.|The orbiter is active.|mars
MAVEN|מייבן|2013-11-18|ended|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|חקרה איך מאדים איבד את האטמוספרה שלו.|Studied how Mars lost its atmosphere.|הקשר אבד בדצמבר 2025. ביוני 2026 נקבע שאי אפשר להשיבה.|Contact was lost in December 2025. In June 2026 it was declared unrecoverable.|mars
Mars Odyssey|מארס אודיסיי|2001-04-07|ended|2026-12-09|https://www.iflscience.com/rip-mars-odyssey-nasa-has-lost-a-second-mars-orbiter-this-year-85407|מיפתה את הקרח והמינרלים במאדים במשך יותר מ-24 שנה.|Mapped the ice and minerals of Mars for more than 24 years.|המשימה הסתיימה ב-7 בדצמבר 2026.|The mission ended on 7 December 2026.|mars
ESCAPADE|אסקפייד|2025-11-13|cruise|2026-11-10|https://rocketlabcorp.com/updates/the-burns-that-sent-rocket-lab-built-spacecraft-to-mars-and-nbsp/|שתי מקפות קטנות לחקר הרוח המגנטית סביב מאדים.|Two small orbiters to study the magnetic environment of Mars.|בדרך למאדים. הגעה צפויה בספטמבר 2027.|On the way to Mars, arrival expected in September 2027.|cruise
LRO|לונר ריקוניסנס אורביטר|2009-06-18|active|2026-08-19|https://science.nasa.gov/solar-system/moon/nasas-lro-images-falcon-9-crater-on-moon-learns-new-details/|ממפה את הירח בהפרדה של עד חצי מטר.|Maps the Moon at a resolution of up to half a metre.|פעילה.|Active.|moon
Danuri|דאנורי|2022-08-04|active|2026-08-03|https://www.koreatimes.co.kr/business/tech-science/20260803/koreas-danuri-orbiter-to-film-spacex-rockets-collision-with-moon|המקפת הראשונה של דרום קוריאה סביב הירח.|South Korea's first lunar orbiter.|פעילה.|Active.|moon
Chandrayaan-2|צ׳אנדריאן 2|2019-07-22|active|2026-12-21|https://en.wikipedia.org/wiki/List_of_missions_to_the_Moon|מקפת הודית שמצלמת את הירח בהפרדה גבוהה.|An Indian orbiter that images the Moon in high resolution.|רשומה כפעילה.|Listed as operational.|moon
Queqiao-2|צ׳ואצ׳יאו 2|2024-03-20|active|2026-12-21|https://en.wikipedia.org/wiki/List_of_missions_to_the_Moon|לוויין ממסר סיני לקשר עם הצד הרחוק של הירח.|A Chinese relay satellite for the far side of the Moon.|רשום כפעיל.|Listed as operational.|moon
CAPSTONE|קפסטון|2022-06-28|active|2026-07-06|https://www.nasa.gov/technology/space-comms/nasas-capstone-completes-extended-mission-testing-lunar-technologies/|לוויין קטן שבחן מסלול חדש סביב הירח.|A small satellite that tested a new orbit around the Moon.|המשימה של נאס״א הסתיימה ביוני 2026. החברה המפעילה ממשיכה להשתמש בו לניסויים.|NASA's mission ended in June 2026. The operating company keeps using it for tests.|moon
''')
NOPOS = {'sun': ('המסלול סביב השמש משתנה מהר ודורש אפמריס מעודכן.', 'It moves fast around the Sun and needs a current ephemeris.'),
         'l2': ('חג סביב הנקודה L2, קרוב לכיוון שמנוגד לשמש. אין כאן אפמריס מדויק.', 'It circles L2, close to the direction opposite the Sun. No exact ephemeris is bundled.'),
         'earth': ('לוויין של כדור הארץ. המיקום מחושב מנתוני TLE, ראה satnames.json.', 'An Earth satellite. Its position comes from TLE data, see satnames.json.'),
         'mercury': ('נמצאת בכוכב חמה. הצג את מיקום כוכב הלכת.', 'At Mercury. Show the position of the planet.'),
         'mars': ('נמצאת במאדים. הצג את מיקום כוכב הלכת.', 'At Mars. Show the position of the planet.'),
         'moon': ('חגה סביב הירח. הצג את מיקום הירח.', 'In lunar orbit. Show the position of the Moon.'),
         'asteroid': ('נמצאת ליד האסטרואיד דידימוס, שאינו בנתונים כאן.', 'At the asteroid Didymos, which is not in the data here.'),
         'cruise': ('בדרך. אין כאן אפמריס.', 'In transit. No ephemeris is bundled.')}


def missions():
    rows = []
    for m in MISSIONS:
        pos, why = None, (None, None)
        if m[10] == 'escape':
            p, v, asym = STATES[m[0]]
            r, sp = math.hypot(*p), math.hypot(*v)
            d = lambda w: [num(math.degrees(math.atan2(w[1], w[0])) % 360, 3), num(math.degrees(math.asin(w[2] / math.hypot(*w))), 3)]
            pos = dict(model='linear', approx=True, epoch=2461406.5, r=[num(x, 5) for x in p], v=[sig(x, 7) for x in v], dist=num(r, 3),
                       speed=num(sp * 365.25, 4), dirNow=d(p), asymptote=[asym[0], asym[1]] if asym else d(v),
                       vinf=num(asym[2] / 4.740470464, 4) if asym else None, asymptoteFrom='published' if asym else 'velocity')
        else:
            why = NOPOS[m[10]]
        rows.append([m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], pos, why[0], why[1]])
    write('missions.json', 'Status: the page in every row. States: JPL Horizons API (https://ssd.jpl.nasa.gov/horizons/). Asymptotes: Bailer-Jones & Farnocchia 2019, '
          'arXiv:1912.03503. Checked against https://heavens-above.com/SolarEscape.aspx (agrees within 0.06 au, except Pioneer 11: 1.4 au)', 'JPL: public domain; facts cited; texts written here', '2027-01-01 (states)',
          ['id', 'he', 'launch', 'status', 'verified', 'url', 'goalHe', 'goalEn', 'statusHe', 'statusEn', 'position', 'noPosHe', 'noPosEn'], rows,
          note='position: heliocentric ICRF, r in au at epoch (JD TDB), v in au/day. Use r + v*(jd-epoch); error below 0.1 au for ten years. '
          'dist au, speed au/yr, dirNow and asymptote [ra,dec] in degrees, vinf au/yr. verified: date of the page that states the status')


# ---------------------------------------------------------------- satnames

SAT_HE = {'25544': ('תחנת החלל הבינלאומית', 'ISS'), '48274': ('תחנת החלל הסינית טיאנגונג', 'Tiangong (CSS)'), '20580': ('טלסקופ החלל האבל', 'Hubble'),
          '27424': ('אקווה (נאס״א)', 'Aqua'), '25994': ('טרה (נאס״א)', 'Terra'), '16908': ('אג׳יסאי, כדור מראות יפני', 'Ajisai'),
          '27386': ('אנביסאט, לוויין אירופי מושבת', 'Envisat'), '25867': ('מצפה קרני ה-X צ׳נדרה', 'Chandra'),
          '27597': ('מידורי 2, לוויין יפני מושבת', 'Midori II'), '28931': ('דאיצ׳י, לוויין יפני מושבת', 'ALOS (Daichi)'),
          '694': ('שלב אטלס-קנטאור משנת 1963', 'Atlas Centaur 2')}
SAT_TYPE = [('SL-16 R/B', 'שלב עליון של משגר זניט'), ('SL-14 R/B', 'שלב עליון של משגר ציקלון'), ('SL-8 R/B', 'שלב עליון של משגר קוסמוס-3M'),
            ('SL-3 R/B', 'שלב עליון של משגר ווסטוק'), ('SL-12 R/B', 'שלב עליון של משגר פרוטון'), ('CZ-', 'שלב של משגר סיני, המצעד הארוך'), ('H-2A R/B', 'שלב עליון של משגר יפני H-2A'),
            ('ARIANE', 'שלב של משגר אריאן'), ('ATLAS CENTAUR', 'שלב אטלס-קנטאור'), ('THOR', 'שלב תור-אג׳נה'), ('COSMOS', 'לוויין קוסמוס סובייטי/רוסי'),
            ('OKEAN', 'לוויין ימי, אוקיאן'), ('RESURS', 'לוויין צילום רוסי'), ('COSMO-SKYMED', 'לוויין מכ״ם איטלקי'), ('ASTEX', 'לוויין ניסוי אמריקאי'), ('IDEFIX', 'שלב של משגר אריאן')]


def tle_sum(line):
    return sum(int(c) if c.isdigit() else c == '-' for c in line[:68]) % 10


def satnames():
    src = json.load(open(ST / 'plugins/Satellites/resources/satellites.json'))['satellites']
    ids = ['25544', '48274', '20580']
    vis = sorted((v['stdMag'], int(k)) for k, v in src.items() if 'visual' in v.get('groups', []) and v.get('stdMag') is not None and k not in ids)
    ids += [str(k) for _, k in vis[:40]] + [k for k in ('25994', '27386', '16908', '27424') if k in src]
    rows, tles = [], []
    for k in dict.fromkeys(ids):
        s = src[k]
        he, en = SAT_HE.get(k, (None, None))
        if not he:
            he = next((h for p, h in SAT_TYPE if p in s['name']), None)
            if he and 'COSMOS' in s['name']:
                he += ' ' + re.search(r'\d+', s['name'])[0]
        rows.append([int(k), he, en or s['name'], s['name'], s.get('stdMag'), s['tle1'][9:17].strip()])
        if k in ('25544', '48274', '20580'):
            # the file carries 00000 in place of the catalogue number; put it back and recompute the checksum
            assert tle_sum(s['tle1']) == int(s['tle1'][68]), k
            l = [x[:2] + k.rjust(5, '0') + x[7:68] for x in (s['tle1'], s['tle2'])]
            l = [x + str(tle_sum(x)) for x in l]
            yy, dd = int(l[0][18:20]), float(l[0][20:32])
            t = datetime.datetime(2000 + yy, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(days=dd - 1)
            tles.append([int(k), en, l[0], l[1], t.strftime('%Y-%m-%dT%H:%M:%SZ')])
    write('satnames.json', ST_SRC + ' satellites.json (magnitudes from Mike McCants and others, orbits from CelesTrak)', GPL, '2026-06-24',
          ['norad', 'he', 'en', 'catalog', 'stdMag', 'intl'], rows, tleCols=['norad', 'name', 'l1', 'l2', 'epoch'], tle=tles, tleOld=True,
          note='stdMag: magnitude at 1000 km range, half phase (McCants convention). TLEs are from 24 June 2026, half a year old: '
          'useless for pass times of ISS and CSS, only for a rough picture of the orbit. Fetch new ones from celestrak.org')


# ----------------------------------------------------------------- planets
# id|he|en|parent|req km|rmean km|mass kg|density g/cm3|gravity m/s2|escape km/s|rotation h (neg = retrograde)|solar day h|year d|tilt deg|temp C|temp kind|moons|a (au, or km for moons)|discovered|by|flag|src
PLANETS = table('''
Sun|השמש|Sun||695700|695700|1.9884e30|1.408|274.0|617.6|609.12|||7.25|5499|surface|||||measured|nssdcSun
Mercury|כוכב חמה|Mercury|Sun|2440.53|2439.4|3.30103e23|5.4289|3.70|4.25|1407.5088|4222.6|87.969|0.034|167|mean|0|0.387||||jplPhys
Venus|נוגה|Venus|Sun|6051.8|6051.8|4.86731e24|5.243|8.87|10.36|-5832.432|2802.0|224.701|177.4|464|mean|0|0.723||||jplPhys
Earth|כדור הארץ|Earth|Sun|6378.1366|6371.0084|5.97217e24|5.5134|9.80|11.19|23.93447|24.0|365.256|23.44|15|mean|1|1.000||||jplPhys
Moon|הירח|Moon|Earth|1738.1|1737.4|7.346e22|3.344|1.62|2.38|655.72|708.7|27.322|6.7|-20|mean|0|384400||||jplSat
Mars|מאדים|Mars|Sun|3396.19|3389.50|6.41691e23|3.9340|3.71|5.03|24.62296|24.66|686.980|25.2|-65|mean|2|1.524||||jplPhys
Jupiter|צדק|Jupiter|Sun|71492|69911|1.898125e27|1.3262|24.79|60.20|9.92496|9.9|4332.82|3.1|-110|1bar|115|5.203||||jplPhys
Saturn|שבתאי|Saturn|Sun|60268|58232|5.68317e26|0.6871|10.44|36.09|10.65624|10.7|10755.70|26.7|-140|1bar|293|9.537||||jplPhys
Uranus|אורנוס|Uranus|Sun|25559|25362|8.68099e25|1.270|8.87|21.38|-17.23992|17.2|30687.15|97.8|-195|1bar|29|19.19|1781-03-13|William Herschel||jplPhys
Neptune|נפטון|Neptune|Sun|24764|24622|1.024092e26|1.638|11.15|23.56|16.11|16.1|60190.03|28.3|-200|1bar|16|30.07|1846-09-23|Johann Galle, Urbain Le Verrier||jplPhys
Pluto|פלוטו|Pluto|Sun|1188.3|1188.3|1.30246e22|1.853|0.62|1.21|-153.2928|153.3|90553.02|119.5|-225|mean|5|39.48|1930-02-18|Clyde Tombaugh||jplPhys
Ceres|קרס|Ceres|Sun|482.1|469.7|9.38416e20|2.162|0.27|0.51|9.07417||1680||||0|2.77|1801-01-01|Giuseppe Piazzi||jplPhys
Eris|אריס|Eris|Sun||1163|1.638e22|2.49|0.81|1.37|||203649||||1|68.0|2005-01-05|Mike Brown, Chad Trujillo, David Rabinowitz|estimated|jplPhys
Haumea|האומאה|Haumea|Sun|870|715|4.006e21|2.6|0.35|0.78|3.9144||104027||||2|43.0|2004|Disputed: Ortiz et al. / Brown et al.|estimated|jplPhys
Makemake|מאקמאקה|Makemake|Sun|717|714|2.69e21|1.76|0.35|0.71|22.49||112329||||1|45.5|2005-03-31|Mike Brown, Chad Trujillo, David Rabinowitz|estimated|jplPhys
Gonggong|גונגגונג|Gonggong|Sun||615|1.75e21|1.74|0.31|0.62|22.4||199710||||1|66.9|2007-07-17|Megan Schwamb, Mike Brown, David Rabinowitz|estimated|wikiGonggong
Quaoar|קוואואר|Quaoar|Sun||557.85|1.212e21|1.751|0.26|0.54|17.68||103500||-229|mean|1|43.1|2002-06-04|Chad Trujillo, Mike Brown|estimated|wikiQuaoar
Sedna|סדנה|Sedna|Sun||497.5|||||10.273||4159000||-240|max|0|550|2003-11-14|Mike Brown, Chad Trujillo, David Rabinowitz|estimated|wikiSedna
Orcus|אורקוס|Orcus|Sun||455|5.48e20|1.4|0.18|0.40|||89556||||1|39.3|2004-02-17|Mike Brown, Chad Trujillo, David Rabinowitz|estimated|wikiOrcus
Phobos|פובוס|Phobos|Mars||11.08|GM 0.0007087|1.872|||||0.3187|||||9375|1877-08-18|Asaph Hall||jplSat
Deimos|דימוס|Deimos|Mars||6.2|GM 0.0000962|1.471|||||1.2625|||||23457|1877-08-12|Asaph Hall||jplSat
Io|איו|Io|Jupiter||1821.49|GM 5959.91547|3.5276|||||1.769138|||||421800|1610-01|Galileo Galilei||jplSat
Europa|אירופה|Europa|Jupiter||1560.80|GM 3202.71210|3.0130|||||3.551181|||||671100|1610-01|Galileo Galilei||jplSat
Ganymede|גנימד|Ganymede|Jupiter||2631.20|GM 9887.83275|1.9416|||||7.154553|||||1070400|1610-01|Galileo Galilei||jplSat
Callisto|קליסטו|Callisto|Jupiter||2410.30|GM 7179.28340|1.8340|||||16.689017|||||1882700|1610-01|Galileo Galilei||jplSat
Mimas|מימאס|Mimas|Saturn||198.20|GM 2.50349|1.1501|||||0.942422|||||186000|1789-09-17|William Herschel||jplSat
Enceladus|אנקלדוס|Enceladus|Saturn||252.10|GM 7.21037|1.6097|||||1.370218|||||238400|1789-08-28|William Herschel||jplSat
Tethys|תטיס|Tethys|Saturn||531.10|GM 41.21353|0.9840|||||1.887802|||||295000|1684-03|Giovanni Cassini||jplSat
Dione|דיונה|Dione|Saturn||561.40|GM 73.11607|1.4781|||||2.736916|||||377700|1684-03|Giovanni Cassini||jplSat
Rhea|ריאה|Rhea|Saturn||763.50|GM 153.94175|1.2372|||||4.517503|||||527200|1672-12-23|Giovanni Cassini||jplSat
Titan|טיטאן|Titan|Saturn||2574.76|GM 8978.13710|1.8814|||||15.945448||-179|surface||1221900|1655-03-25|Christiaan Huygens||jplSat
Hyperion|היפריון|Hyperion|Saturn||135.00|GM 0.37049|0.5386|||||21.276658|||||1481500|1848-09-16|William Bond, George Bond, William Lassell||jplSat
Iapetus|יאפטוס|Iapetus|Saturn||734.30|GM 120.51511|1.0887|||||79.331002|||||3561700|1671-10-25|Giovanni Cassini||jplSat
Phoebe|פויבה|Phoebe|Saturn||106.50|GM 0.55479|1.6428|||||-550.303910|||||12929400|1898-08|William Pickering||jplSat
Triton|טריטון|Triton|Neptune||1352.60|GM 1428.49546|2.0649|||||-5.8792|||||354800|1846-10-10|William Lassell||jplSat
Titania|טיטניה|Titania|Uranus||788.9|GM 226.9|1.653|||||8.705869|||||436298|1787-01-11|William Herschel||jplSat
Oberon|אוברון|Oberon|Uranus||761.4|GM 205.3|1.664|||||13.463237|||||583511|1787-01-11|William Herschel||jplSat
Charon|כארון|Charon|Pluto||606.0|GM 106.1|1.7|||||6.387222|||||19600|1978-06-22|James Christy||jplSat
''')
G_KM = 6.6743e-20  # km3 kg-1 s-2


def planets():
    rows = []
    for p in PLANETS:
        r = float(p[5])
        if p[6] and p[6].startswith('GM '):  # mass, surface gravity and escape speed follow from the JPL GM and radius
            gm = float(p[6][3:])
            p[6] = sig(gm / G_KM, 5)
            p[8], p[9] = sig(gm / r / r * 1000, 3), sig(math.sqrt(2 * gm / r), 3)
            p[10] = sig(float(p[12]) * 24, 7) if p[0] not in ('Hyperion', 'Phoebe') else {'Phoebe': 9.27}.get(p[0])
        rows.append([p[0], p[1], p[2], p[3]] + [num(x) for x in p[4:15]] + [p[15], num(p[16]), num(p[17]), p[18], p[19], p[20] or 'measured', p[21]])
    write('planets.json', 'JPL Planetary Physical Parameters (https://ssd.jpl.nasa.gov/planets/phys_par.html), JPL satellite parameters and elements '
          '(https://ssd.jpl.nasa.gov/sats/), NASA NSSDC fact sheets (https://nssdc.gsfc.nasa.gov/planetary/factsheet/), Wikipedia for the dwarf planets marked so',
          'JPL and NASA: public domain; Wikipedia: facts cited', '2026-12',
          ['id', 'he', 'en', 'parent', 'req', 'rmean', 'mass', 'density', 'g', 'vesc', 'rot', 'day', 'year', 'tilt', 'temp', 'tempKind', 'moons', 'a',
           'found', 'by', 'flag', 'src'], rows, moonsDate='2026-12-25', moonsSource='https://ssd.jpl.nasa.gov/sats/discovery.html',
          units='req equatorial and rmean mean radius km; mass kg; density g/cm3; g m/s2; vesc km/s; rot sidereal and day solar, hours, negative = retrograde; '
          'year orbital period in days, negative = retrograde; tilt degrees; temp Celsius; a au for planets, km for moons',
          note='g and vesc at the equator without the effect of rotation. src keys are in facts.js SOURCES. Moons of moon rows: g, vesc and mass follow from the JPL GM')


ALL = dict(borders=borders, ngc=ngc, showers=showers, minor=minor, moon=moon, doubles=doubles, variables=variables, exoplanets=exoplanets,
           pulsars=pulsars, blackholes=blackholes, supernova=supernova, missions=missions, satnames=satnames, planets=planets)

if __name__ == '__main__':
    for n in sys.argv[1:] or ALL:
        ALL[n.removesuffix('.json')]()
    print('total', sum(f.stat().st_size for f in OUT.glob('*.json')), 'bytes')
