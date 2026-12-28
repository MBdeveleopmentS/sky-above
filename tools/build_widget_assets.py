"""Fonts and weather icons for the home screen widgets, which are drawn by Java and cannot read the page's files. Needs fonttools, brotli, Playwright."""
import os, re
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.merge import Merger
from playwright.sync_api import sync_playwright
R = os.path.dirname(os.path.abspath(__file__)) + '/..'
for w in (400, 700):
    P = []
    for s in ('hebrew', 'latin'):
        f = TTFont(f'{R}/fonts/assistant-{s}-wght-normal.woff2'); f.flavor = None; f = instantiateVariableFont(f, {'wght': w})
        for t in ('GPOS', 'GSUB', 'GDEF', 'STAT', 'HVAR'):
            if t in f and t != 'GPOS': del f[t]
        P.append(f'/tmp/a-{s}-{w}.ttf'); f.save(P[-1])
    m = Merger().merge(P); m.save(f'{R}/fonts/widget-{w}.ttf'); print(w, os.path.getsize(f'{R}/fonts/widget-{w}.ttf'), len(m.getBestCmap()))
s = open(R + '/icons.js').read(); I = s[s.index('const ICONF = {'):]
os.makedirs(R + '/img/w', exist_ok=True)
PI = re.search(r'const PI = .*', s)[0]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome'); g = b.new_page(viewport={'width': 160, 'height': 160}); g.set_content('<body style="margin:0;background:transparent"><div id="d" style="width:144px;height:144px;color:#fff"></div>'); g.add_script_tag(content=s + ';window.F=ICONF;window.L=ICON')
    for n in ('w_sun', 'w_moon', 'w_part', 'w_partn', 'w_cloud', 'w_rain', 'w_fog', 'w_snow', 'w_storm'):
        ok = g.evaluate("n=>{const x=F[n]||L[n];if(!x)return false;d.innerHTML=x;const v=d.querySelector('svg');v.style.cssText='width:144px;height:144px;fill:currentColor';return true}", n)
        if ok: g.locator('#d').screenshot(path=f'{R}/img/w/{n[2:] if n[1] == "_" else n}.png', omit_background=True)
        else: print('no icon', n)
    b.close()
print(sorted(os.listdir(R + '/img/w')))
