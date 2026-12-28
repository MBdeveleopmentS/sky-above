"""The forecast tab with an invented radar and forecast, the rain line on the home page, and a picture at the head of every object page. Chrome."""
import os,sys,json,threading,functools,http.server
D=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,D)
import net_mock,radar_mock
from playwright.sync_api import sync_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8131),functools.partial(Q,directory=os.environ.get('SKY_WWW',D+'/..')));threading.Thread(target=srv.serve_forever,daemon=True).start()
n=bad=0
def ok(name,v,info=''):
    global n,bad
    n+=1
    if not v: bad+=1;print('FAIL',name,info)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    def start(lang,mode,native=False):
        radar_mock.mode['v']=mode;c=b.new_context(viewport={'width':390,'height':844},has_touch=True,timezone_id='Asia/Jerusalem',locale='he-IL');g=c.new_page();g.log=[];net_mock.install(g,g.log);g.errs=[];g.on('pageerror',lambda e:g.errs.append(str(e)))
        g.add_init_script(f"localStorage.setItem('sky.lang','\"{lang}\"');localStorage.setItem('sky.open','\"off\"');localStorage.setItem('sky.place',JSON.stringify({{name:'תל אביב',en:'Tel Aviv',lat:32.08123,lon:34.78456,alt:20,source:'city'}}));")
        if native: g.add_init_script("""window.Native={info:()=>JSON.stringify({sdk:34,insets:{top:0,bottom:0},sensors:{},cameras:[]}),http:(id,u)=>fetch(u).then(async r=>{const t=r.headers.get('content-type')||'',a=new Uint8Array(await r.arrayBuffer()),pic=t.startsWith('image/');let s='';if(pic)for(const c of a)s+=String.fromCharCode(c);__native('http',{id,status:r.status,b64:pic,body:pic?btoa(s):new TextDecoder().decode(a)})},()=>__native('http',{id,status:0,body:''}))};window.Native=new Proxy(window.Native,{get:(t,k)=>k in t?t[k]:()=>'{}'});""")
        g.goto('http://127.0.0.1:8131/index.html');g.wait_for_function('window.sky&&sky.isReady()',timeout=60000);g.wait_for_timeout(700);return g
    def fc(g): g.click('#bar [data-t=weather]');g.wait_for_function("document.querySelector('#wP')&&!/בודק|Checking/.test($('wP').textContent)",timeout=20000);g.wait_for_timeout(300)
    for lang in('he','en'):
        g=start(lang,'coming');t=lambda s:g.inner_text(s);he=lang=='he';ok('six tabs',g.evaluate("document.querySelectorAll('#bar button').length")==6)
        g.wait_for_selector('#dRn:not([hidden])',timeout=15000);ok('home says rain is coming',('בעוד' if he else 'Rain in') in t('#dRn'),t('#dRn'))
        fc(g);h,s=t('#wH'),t('#wP');ok('headline',('גשם בעוד' if he else 'Rain in') in h and any(f'{m} ' in h for m in(20,25,30)),h);ok('length and chance',('למשך' if he else 'for about') in s and '%' in s,s)
        ok('bars',g.evaluate("[...document.querySelectorAll('.mb u')].map(x=>x.className?0:1).join('')").strip('0').count('1')>=3);ok('map drawn',g.evaluate("(()=>{const c=$('wC').getContext('2d').getImageData(0,0,1080,1080).data;let n=0;for(let i=0;i<c.length;i+=40)if(c[i+2]>150)n++;return n})()")>500)
        g.evaluate("$('wS').value=10;$('wS').oninput()");ok('hour ahead',('תחזית' if he else 'forecast') in t('#wT'),t('#wT'));a=t('#wT');g.click('#wPl');g.wait_for_timeout(2300);ok('plays',t('#wT')!=a);g.click('#wPl');g.wait_for_timeout(200);a=t('#wT');g.wait_for_timeout(1200);ok('pauses',t('#wT')==a)
        ok('24 hours',g.evaluate("document.querySelectorAll('.wh time').length")==24);ok('7 days',g.evaluate("document.querySelectorAll('.wd li').length")==7);ok('observing kept',len(t('.ob2'))>5 and g.evaluate("document.querySelectorAll('.hh:not(.wh) time').length")>6);ok('six models',g.evaluate("Math.max(...(document.body.innerText.match(/\\d+(?= מודלים| models)/)||[0]))")==6)
        ok('radar gets a rounded position',all('/32.1/34.8/' in u for u in g.log if 'tilecache' in u) and any('tilecache' in u for u in g.log));ok('no overflow',g.evaluate("document.documentElement.scrollWidth<=innerWidth+1"));g.evaluate("tab('home')");g.wait_for_timeout(300);ok('no errors',not g.errs,g.errs);g.context.close()
    # the radar is dry but the forecast has rain in the next hour: one sentence that holds both
    for lang in('he','en'):
        g=start(lang,'dry');g.evaluate("(()=>{const f=weather;window.__rainAt=Math.floor(Date.now()/36e5)*36e5+36e5;weather=async()=>{const w=await f();const h=w.data.hourly,i=h.time.findIndex(t=>t*1e3===__rainAt);for(const k of['precipitation_probability'])h[k][i+1]=64;h.precipitation[i+1]=1.2;h.wet&&(h.wet[i+1]=5);return w}})()");g.evaluate("tab('home')");g.wait_for_selector('#dRn:not([hidden])',timeout=15000);ok('home tells it',('אולי גשם סביב' if lang=='he' else 'Maybe rain around') in g.inner_text('#dRn'),g.inner_text('#dRn'))
        fc(g);x=g.inner_text('#wH')+' '+g.inner_text('#wP');ok('no contradiction',('לא צפוי גשם' not in x and 'אולי גשם סביב' in x and '64%' in x) if lang=='he' else ('No rain expected' not in x and 'Maybe rain around' in x and '64%' in x),x)
        k=g.evaluate("(()=>{window.__n=0;const s=UI.again;UI.again=()=>{__n++;s()};wxAt.h=0;Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))})()");g.wait_for_function('__n>0',timeout=8000);ok('coming back in another hour draws the page again',g.evaluate('__n')==1);ok('no errors',not g.errs,g.errs);g.context.close()
    for mode,he in(('raining','ייפסק'),('dry','לא צפוי גשם'),('none','אין כאן כיסוי'),('down','לא זמין')):
        g=start('he',mode);fc(g);x=g.inner_text('#wH')+' '+g.inner_text('#wP');ok(mode,he in x,x);ok(mode+' map',g.is_visible('#wM')==(mode in('raining','dry')));ok(mode+' errors',not g.errs,g.errs);g.context.close()
    g=start('he','coming',True);g.evaluate("tab('weather')");g.wait_for_function("document.querySelector('#wH')&&/בעוד/.test($('wH').textContent)",timeout=20000);ok('through Android (base64)',True)
    # every object has something to see at the head of its page
    r=g.evaluate("""async()=>{const L=Sky.objs.filter(o=>['dso','minor','jm','body','con'].includes(o.k)),out=[];for(const o of L){if(o.k==='minor'&&Math.random()>.25||o.k==='con'&&Math.random()>.15)continue;if(Vz.photoOf(o)){const p=Vz.photoOf(o);window.__im||={};__im[p.f]||=fetch(p.f).then(r=>r.ok);if(!await __im[p.f])out.push(o.id);UI.go(objectSheet,[o]);const e=$('dP');if(!e||!/url/.test(e.style.background))out.push(o.id+' head');continue}
      if(o.k==='con')continue;UI.go(objectSheet,[o]);let ok=false;for(let i=0;i<40&&!ok;i++){await Sky.wait(60);const c=document.querySelector('.lead canvas');if(!c)continue;const t=document.createElement('canvas');t.width=t.height=60;const x=t.getContext('2d');x.drawImage(c,0,0,60,60);const d=x.getImageData(0,0,60,60).data;let n=0;for(let k=0;k<d.length;k+=4)if(d[k]+d[k+1]+d[k+2]>120)n++;ok=n>3}if(!ok)out.push(o.id)}return out}""");ok('a picture on every object page',not r,r);ok('no errors',not g.errs,g.errs[:3]);b.close()
print(n,'checks,',bad,'bad');sys.exit(bad>0)
