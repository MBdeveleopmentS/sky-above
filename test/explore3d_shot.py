# Screenshots and checks of explore3d.js. Usage: python3 test/explore3d_shot.py [name ...]; pictures go to /tmp/x3d.
import sys, os, json, threading, http.server, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = '/tmp/x3d'; PORT = 8171
os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
T0 = 'Date.UTC(2026,11,27,14,0)'
SATS = """()=>{const tr=[];for(let i=-46;i<=92;i++){const u=(i*3.9+70)*Math.PI/180,inc=51.6*Math.PI/180;tr.push({lat:Math.asin(Math.sin(inc)*Math.sin(u))*57.29578,lon:((Math.atan2(Math.cos(inc)*Math.sin(u),Math.cos(u))*57.29578-60-i*.25+540)%360+360)%360-180,alt:420,future:i>0})}
const p=tr[46];return [{id:25544,name:'ISS',lat:p.lat,lon:p.lon,alt:420,track:tr},{id:1,name:'Test GEO',lat:0,lon:4,alt:35786,track:[]},{id:2,name:'Test LEO',lat:20,lon:50,alt:550,track:[]}]}"""
X = lambda o, js='': f"Explore3D.open(box,{{now:()=>{T0},{o}}});{js}"
T = "Explore3D._.made[Object.keys(Explore3D._.made)[0]].test"
SHOTS = {
  'sys': X(''), 'sys_all': X('', "document.querySelector('[data-wide=\"46\"]').click()"), 'sys_true': X('', "document.querySelector('[data-scale=\"1\"]').click()"),
  'jupiter': X('focus:"Jupiter"'), 'jupiter_true': X('', "document.querySelector('[data-scale=\"1\"]').click();document.querySelector('.x3-chips [data-id=Jupiter]').click()"),
  'saturn': X('focus:"Saturn"'), 'earth': X('focus:"Earth"'), 'moon_true': X('', "document.querySelector('[data-scale=\"1\"]').click();document.querySelector('.x3-chips [data-id=Moon]').click()"), 'year': X('', "document.querySelector('[data-rate=\"3\"]').click()"),
  'sun': X('focus:"Sun"'), 'io': X('focus:"io"'), 'pluto': X('focus:"Pluto"'),
  'sizes': X('mode:"sizes"'), 'sizes_sun': X('mode:"sizes",focus:"Sun"'), 'sizes_betel': X('mode:"sizes",focus:"Betelgeuse"'), 'sizes_saturn': X('mode:"sizes",focus:"Saturn"'),
  'stars': X('mode:"stars"'), 'stars_sel': X('mode:"stars",focus:"HIP32349"'), 'galaxy': X('mode:"galaxy"'), 'galaxy_top': X('mode:"galaxy"', "document.querySelector('[data-go=top]').click()"), 'galaxy_sun': X('mode:"galaxy"', "document.querySelector('[data-go=sun]').click()"),
  'globe': f"Earth3D.open(box,{{now:()=>{T0},obs:{{lat:32.08,lon:34.78,name:'תל אביב'}}}})",
  'globe_iss': f"Earth3D.open(box,{{now:()=>{T0},obs:{{lat:32.08,lon:34.78}},sats:{SATS},focus:25544,onPick(){{}},onClose(){{}}}})",
  'globe_near': f"Earth3D.open(box,{{now:()=>{T0},obs:{{lat:32.08,lon:34.78,name:'תל אביב'}}}});document.querySelector('[data-go=me]').click()",
  'globe_day': f"Earth3D.open(box,{{now:()=>{T0},obs:{{lat:32.08,lon:34.78}}}});document.querySelector('[data-show=grid]').click();document.querySelector('[data-go=day]').click()",
}
def main(names, w, h, touch, tag, lang='he'):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        c = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1.5 if touch else 1, has_touch=touch, timezone_id='Asia/Jerusalem', locale='he-IL')
        c.add_init_script(f"localStorage.setItem('sky.lang','\"{lang}\"')")
        for n in names:
            pg = c.new_page(); pg.on('console', lambda m: print(n, 'LOG', m.text[:600]) if m.type in ('error', 'warning') and '404' not in m.text and 'GPU stall' not in m.text else None); pg.on('pageerror', lambda e: print(n, 'ERR', e))
            pg.goto(f'http://127.0.0.1:{PORT}/test/explore3d.html'); pg.evaluate(SHOTS[n] + ';0'); pg.wait_for_timeout(4500)
            pg.evaluate("(Explore3D._||Earth3D._).S.ratio=1.5;(Explore3D._||Earth3D._).S.invalidate()"); pg.wait_for_timeout(700)
            pg.screenshot(path=f'{OUT}/{n}{tag}.png', timeout=90000); pg.close()
        b.close()
if __name__ == '__main__':
    a = sys.argv[1:]; desk = '-d' in a; small = '-s' in a; en = '-e' in a; names = [x for x in a if x[0] != '-'] or list(SHOTS)
    if desk: main(names, 1200, 800, False, '_d', 'en' if en else 'he')
    elif small: main(names, 360, 640, True, '_s', 'en' if en else 'he')
    else: main(names, 400, 820, True, '_e' if en else '', 'en' if en else 'he')
