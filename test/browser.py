import sys,threading,http.server,functools
D=__import__('os').path.dirname(__import__('os').path.abspath(__file__));sys.path.insert(0,D)
import net_mock
from playwright.sync_api import sync_playwright
"""Opens the app in Chrome with invented network answers and runs steps in the page. Used by nav.py."""
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8124),functools.partial(Q,directory=D+'/..'));threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=open(D+'/app_ui.py').read().split('MOCK=r"""')[1].split('"""')[0]
def run(steps,mock=False,lang='he',w=400,h=820):
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        c=b.new_context(viewport={'width':w,'height':h},device_scale_factor=1.5,has_touch=True,timezone_id='Asia/Jerusalem',locale='he-IL',permissions=['camera']);pg=c.new_page();net_mock.install(pg)
        pg.on('pageerror',lambda e:print('ERR',e));pg.add_init_script(f"if(!localStorage.getItem('sky.lang'))localStorage.setItem('sky.lang','\"{lang}\"');if(!localStorage.getItem('sky.open'))localStorage.setItem('sky.open','\"off\"');if(!localStorage.getItem('sky.place'))localStorage.setItem('sky.place',JSON.stringify({{name:'תל אביב',en:'Tel Aviv',lat:32.0853,lon:34.7818,tz:'Asia/Jerusalem',alt:null,source:'city'}}))")
        if mock: pg.add_init_script(MOCK)
        pg.goto('http://127.0.0.1:8124/index.html');pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);pg.wait_for_timeout(2000)
        for js,wait,out in steps:
            r=pg.evaluate(js) if js else None
            if r is not None: print(r)
            pg.wait_for_timeout(wait)
            if out: pg.screenshot(path=f'/tmp/{out}.png',timeout=90000)
        b.close()
