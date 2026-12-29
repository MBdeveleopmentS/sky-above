"""Google Play listing pictures and PRIVACY.md, from the built Play edition (run android/build.sh first). Usage: shots.py <output folder>"""
import sys,os,threading,http.server,functools,datetime,re
from playwright.sync_api import sync_playwright
from PIL import Image
R=os.path.dirname(os.path.abspath(__file__))+'/../..';WWW=R+'/android/build/assets-play/www';OUT=sys.argv[1];sys.path.insert(0,R+'/test');import net_mock
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8147),functools.partial(Q,directory=WWW));threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=open(R+'/test/app_ui.py').read().split('MOCK=r"""')[1].split('"""')[0]
PLAY="{const f=()=>JSON.stringify({on:false,play:true,repo:'MBdeveleopmentS/sky-above'});if(window.Native)Native.updateState=f}"
READY="for(let i=0;i<100&&!Share.cur?.ready;i++)await Sky.wait(100);await Sky.wait(700)"
S=[('1-home',"tab('home');await Sky.wait(3500)"),
('2-sky-map',"tab('sky');Sky.view.az=122;Sky.view.alt=38;Sky.view.fov=62;await Sky.wait(3000)"),
('3-saturn',"UI.go(objectSheet,[Sky.bodies.Saturn]);await Sky.wait(3500)"),
('4-events',"tab('events');await Sky.wait(3000)"),
('5-share',"Share.open(Sky.bodies.Jupiter);"+READY+";document.querySelectorAll('.srl figure')[1].click();await Sky.wait(900);document.querySelectorAll('.srl figure')[2].click();await Sky.wait(1200)"),
('6-orion-nebula',"Share.cur&&Share.cur.drop();UI.go(objectSheet,[Sky.find('M42')[0]]);await Sky.wait(3500)"),
('7-solar-system',"openExplore('system');await Sky.wait(5000)")]
pol={}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    for l in('he','en'):
        os.makedirs(f'{OUT}/{l}',exist_ok=True);c=b.new_context(viewport={'width':432,'height':768},device_scale_factor=2.5,has_touch=True,timezone_id='Asia/Jerusalem',locale='he-IL' if l=='he' else 'en-GB');pg=c.new_page();net_mock.install(pg);pg.on('pageerror',lambda e:print('ERR',e))
        pg.add_init_script("""localStorage.setItem('sky.lang','"%s"');localStorage.setItem('sky.open','"off"');localStorage.setItem('sky.place',JSON.stringify({name:'תל אביב',en:'Tel Aviv',lat:32.0853,lon:34.7818,tz:'Asia/Jerusalem',alt:null,source:'city'}))"""%l);pg.add_init_script(MOCK);pg.add_init_script(PLAY)
        pg.clock.install(time=datetime.datetime.now(datetime.timezone.utc).replace(hour=18,minute=20))
        pg.goto('http://127.0.0.1:8147/index.html');pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);pg.wait_for_timeout(2500)
        T=pg.evaluate("Share.message(Sky.bodies.Saturn,LANG)");assert 'play.google.com/store/apps/details?id=app.sky.observatory' in T and 'githubusercontent' not in T,T
        for n,j in S:
            pg.evaluate("(async()=>{UI.close&&UI.close(true);%s;return null})()"%j);f=f'{OUT}/{l}/{n}.png';pg.screenshot(path=f);im=Image.open(f).convert('RGB');assert im.size==(1080,1920),im.size;im.save(f)
        pg.evaluate("document.querySelector('.x3 [data-a=close],.x3d .cl')?.click();UI.go(policyPage,[])");pg.wait_for_timeout(600)
        pol[l]=pg.evaluate("[...document.querySelectorAll('#sheet h3,#sheet p')].filter(e=>e.offsetParent!==null||1).map(e=>[e.tagName,e.innerText.trim()])")
        c.close()
    b.close()
E=lambda L:'\n\n'.join(('## ' if t=='H3' else '')+x for t,x in L if x)
open(R+'/PRIVACY.md','w').write(f"""# Sky Above: privacy policy

In force from 29 December 2026. App: Sky Above, `app.sky.observatory`. Developer: MBdeveleopmentS. [עברית](#hebrew)

{E(pol['en'])}

<a id="hebrew"></a>
<div dir="rtl">

# השמיים מעליך: מדיניות פרטיות

בתוקף מ-29 בדצמבר 2026. האפליקציה: השמיים מעליך, `app.sky.observatory`. המפתח: MBdeveleopmentS.

{E(pol['he'])}

</div>
""")
