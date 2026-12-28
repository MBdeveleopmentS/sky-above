"""Starts from nothing with every outside request refused, then opens the main screens."""
import sys,os,threading,http.server,functools
from playwright.sync_api import sync_playwright
ROOT=os.environ.get('SKY_WWW') or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8126),functools.partial(Q,directory=ROOT));threading.Thread(target=srv.serve_forever,daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']);c=b.new_context(viewport={'width':384,'height':832},has_touch=True,locale='he-IL',timezone_id='Asia/Jerusalem');pg=c.new_page();err=[];pg.on('pageerror',lambda e:err.append(str(e)))
    out=[];pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('http://127.0.0.1:8126','blob:','data:')) else (out.append(r.request.url.split('/')[2]),r.abort('internetdisconnected')))
    pg.goto('http://127.0.0.1:8126/index.html');pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);pg.wait_for_timeout(1500);bad=[]
    pg.evaluate("Motion.opening?.end();localStorage.setItem('sky.place',JSON.stringify({name:'תל אביב',en:'Tel Aviv',lat:32.0853,lon:34.7818,tz:'Asia/Jerusalem',alt:null,source:'city'}))")
    for js in("tab('home')","tab('sky')","tab('events')","tab('profile')","UI.go(weatherPage,[])","UI.go(objectSheet,[Sky.bodies.Saturn])","UI.go(settings,[])","UI.go(settingsPage,['data'])","UI.go(searchSheet,[])"):
        pg.evaluate(js+';null');pg.wait_for_timeout(1200);t=pg.inner_text('#body') if js!="tab('sky')" else 'x'*30
        if len(t.strip())<20 or 'undefined' in t or 'NaN' in t: bad.append((js,t[:80]))
    print('refused hosts:',sorted(set(out)));print('errors:',err,'bad screens:',bad);b.close();sys.exit(bool(err or bad))
