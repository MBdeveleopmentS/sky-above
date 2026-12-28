"""Every poster: words inside the picture and the safe area, none over another, codes that scan, and the share screen itself. Usage: python3 test/share_ui.py [port]"""
import sys,threading,http.server,functools,os,base64,io,json
D=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,D)
import net_mock,cv2,zxingcpp,numpy as np
from playwright.sync_api import sync_playwright
PORT=int(sys.argv[1]) if len(sys.argv)>1 else 8126
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',PORT),functools.partial(Q,directory=D+'/..'));threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=open(D+'/app_ui.py').read().split('MOCK=r"""')[1].split('"""')[0]
URL='https://raw.githubusercontent.com/MBdeveleopmentS/sky-above/updates/sky-above.apk';ok=bad=0
def T(n,v,extra=''):
    global ok,bad
    if v: ok+=1
    else: bad+=1;print('FAIL',n,extra)
FIND="""window.SUBJ=async()=>{for(let i=0;i<60&&!Sky.sats.length;i++)await Sky.wait(100);const L=['Saturn','Jupiter','Mars','Venus','Uranus','Neptune','Pluto','Sun','Moon'].map(i=>Sky.bodies[i]).filter(Boolean);for(const q of ['Betelgeuse','Sirius','Vega','Alcyone','M42','M31','M57','M13','M51'])L.push(Sky.find(q)[0]);const c=Sky.objs.filter(o=>o.k==='con');L.push(c.find(o=>o.id==='Ori'),c.sort((a,b)=>b.he.length-a.he.length)[0],[...Sky.dso].sort((a,b)=>Sky.name(b).length-Sky.name(a).length)[0],Sky.sats.find(s=>s.id==='ISS'),Sky.sats.find(s=>s.id!=='ISS'),Sky.minors[0]);const E=await Ev.range(Date.now(),Date.now()+400*864e5),seen={};for(const e of E)if(!seen[e.type]){seen[e.type]=1;L.push(e)}L.push([...E].sort((a,b)=>b.he.length-a.he.length)[0]);return window.LL=L.filter(Boolean)}"""
ONE="""async i=>{const s=LL[i],P=await Poster.prepare(s),R=[];for(const lang of ['he','en'])for(const ratio in Poster.SIZE)for(const kind of Poster.KINDS)for(const url of ['',Share.link()]){const n=Poster.facts(s,lang).length;for(let f=0;f<(url?1:n);f++){Poster.trace=[];const bg=['auto','dark','light'][(i+f+(url?1:0))%3];const c=Poster.draw(P,{kind,ratio,lang,bg,fact:url?undefined:f,url,place:true});R.push([lang,ratio,kind,!!url,f,c.width,c.height,Poster.trace])}}Poster.trace=null;return [Poster.speaking('en',()=>Sky.name(s)||s.en),R,Poster.facts(s,'he').map(f=>f.text),Poster.facts(s,'en').map(f=>f.text)]}"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    c=b.new_context(viewport={'width':400,'height':820},device_scale_factor=1,has_touch=True,timezone_id='Asia/Jerusalem',locale='he-IL');pg=c.new_page();net_mock.install(pg);err=[];pg.on('pageerror',lambda e:err.append(str(e)))
    pg.add_init_script("""localStorage.setItem('sky.lang','"he"');localStorage.setItem('sky.open','"off"');localStorage.setItem('sky.place',JSON.stringify({name:'תל אביב',en:'Tel Aviv',lat:32.0853,lon:34.7818,tz:'Asia/Jerusalem',alt:null,source:'city'}))""");pg.add_init_script(MOCK)
    pg.add_init_script("window.SENT=[];const w=()=>{if(window.Native){Native.shareImage=(...a)=>SENT.push(['image',...a]);Native.shareText=(...a)=>SENT.push(['text',...a]);Native.copyText=(...a)=>SENT.push(['copy',...a])}};w()")
    pg.goto(f'http://127.0.0.1:{PORT}/index.html');pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);pg.wait_for_timeout(1500);pg.evaluate(FIND);n=pg.evaluate('SUBJ().then(l=>l.length)');posters=0;show='-v' in sys.argv
    for i in range(n):
        name,R,he,en=pg.evaluate(ONE,i)
        if show: print('·',name,'|',' / '.join(he),'|',' / '.join(en))
        T('facts '+name,he and en and not any(w in x for x in he+en for w in ('NaN','undefined','null','<')),(he,en))
        for lang,ratio,kind,qr,f,W,H,tr in R:
            posters+=1;k=f'{name} {lang} {ratio} {kind} qr={qr} fact={f}';out=[t[0] for t in tr if t[1]<18 or t[3]>W-18 or t[2]<18 or t[4]>H-18];T('inside '+k,not out,out)
            if ratio=='9:16': o=[t[0] for t in tr if t[2]<200 or t[4]>H-160];T('safe area '+k,not o,o)
            hit=[(a[0][:20],z[0][:20]) for x,a in enumerate(tr) for z in tr[x+1:] if min(a[3],z[3])-max(a[1],z[1])>3 and min(a[4],z[4])-max(a[2],z[2])>5];T('clear '+k,not hit,hit)
    # codes are read back from the finished JPEG
    read=lambda m:next((x.text for x in zxingcpp.read_barcodes(m)),'')
    for i in (0,8,9,13):
        for kind in ('immersive','album','editorial','minimal','personal'):
            for ratio in ('9:16','4:5','1:1','16:9'):
                j=pg.evaluate("async([i,kind,ratio])=>{const P=(window.PP??={})[i]??=await Poster.prepare(LL[i]);return Poster.draw(P,{kind,ratio,lang:'en',bg:'auto',url:Share.link(),place:false}).toDataURL('image/jpeg',.94)}",[i,kind,ratio]);raw=base64.b64decode(j.split(',')[1]);m=cv2.imdecode(np.frombuffer(raw,'uint8'),1);r=read(m);T(f'scan {i} {kind} {ratio}',r==URL,r);T('no exif',b'Exif' not in raw[:4000])
                h,w=m.shape[:2];r2=read(cv2.resize(m,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA));T(f'scan smaller {i} {kind} {ratio}',r2==URL,r2)
    # the screen
    ev=pg.evaluate;click=lambda a:ev(f"document.querySelector('.shr [data-a={a}]').click()");ready=lambda:pg.wait_for_function('Share.cur&&Share.cur.ready&&!document.querySelector(".shr footer button:disabled")',timeout=60000)
    ev("UI.go(objectSheet,[Sky.bodies.Saturn])");pg.wait_for_timeout(900);deep=ev('UI.deep');ev("[...document.querySelectorAll('[data-a=share]')].find(b=>b.offsetWidth).click()");ready();T('five designs',ev("document.querySelectorAll('.srl .ok').length")==5);T('starts with the full picture',ev("Share.cur.S.kind")=='immersive');T('place is off',ev("Share.cur.S.place")is False)
    T('message',URL in ev('Share.cur.text') and 'שבתאי' in ev('Share.cur.text') and 'תל אביב' not in ev('Share.cur.text'));click('share');pg.wait_for_function('SENT.length');s=ev('SENT.pop()');T('native share',s[0]=='image' and s[1]=='sky-above-saturn-9x16.jpg' and s[2]=='image/jpeg' and URL in s[4] and s[5]=='שבתאי',s[:3]);im=cv2.imdecode(np.frombuffer(base64.b64decode(s[3]),'uint8'),1);T('export size',im.shape[:2]==(1920,1080),im.shape)
    same=ev("(()=>{const c=document.querySelector('.srl canvas');return c.toDataURL('image/jpeg',.94).split(',')[1]})()");pre=cv2.imdecode(np.frombuffer(base64.b64decode(same),'uint8'),1);T('preview is the export',np.abs(pre.astype(int)-im).mean()<.6)
    click('msg');pg.wait_for_timeout(300);pg.fill('.stx','שלום\n'+URL);ev('UI.back()');pg.wait_for_timeout(300);T('back closes the text first',ev("!!document.querySelector('.shr')"));click('lang');pg.wait_for_timeout(100);ready();T('own words are kept',ev('Share.cur.text').startswith('שלום'));click('share');pg.wait_for_function('SENT.length');T('own words are sent',ev('SENT.pop()[4]').startswith('שלום'))
    click('link');pg.wait_for_timeout(300);pg.click('.ovs .cpy');T('copy link',ev('SENT.pop()')==['copy',URL]);pg.wait_for_timeout(400);click('link');pg.wait_for_timeout(300);pg.click('.ovs .snd');s=ev('SENT.pop()');T('send link alone',s[0]=='text' and URL in s[1],s);pg.wait_for_timeout(400)
    for r,(w,h) in enumerate(((1080,1920),(1080,1350),(1080,1080),(1920,1080))):
        click('ratio');pg.wait_for_timeout(250);pg.locator('.ovs .opt').nth(r).click();pg.wait_for_timeout(500);ready();T(f'size {w}x{h}',ev("(()=>{const c=document.querySelector('.srl canvas'),b=c.getBoundingClientRect(),v=document.querySelector('.srl').getBoundingClientRect();return c.width+'x'+c.height+(Math.abs(b.width/b.height-c.width/c.height)<.02)+(b.height<=v.height)})()")==f'{w}x{h}truetrue')
    ev("(()=>{const r=document.querySelector('.srl');r.style.scrollBehavior='auto';r.scrollTo({left:-9999})})()");pg.wait_for_timeout(500);T('swipe to the last',ev('Share.cur.S.kind')=='personal');T('place button only there',ev("!!document.querySelector('.shr [data-a=place]')"));ev('UI.back()');pg.wait_for_timeout(500);T('back closes',ev("!document.querySelector('.shr')&&UI.deep")==deep)
    ev("Share.open(Sky.bodies.Moon)");ready();T('remembers the choice',ev("Share.cur.S.kind+Share.cur.S.ratio")=='personal16:9',ev("[Share.cur.S,Sky.store.get('share')]"));T('place still off',ev("Share.cur.S.place")is False);pg.keyboard.press('Escape');pg.wait_for_timeout(400);T('escape closes',ev("!document.querySelector('.shr')"))
    c.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url or r.request.url.startswith(('data:','blob:')) else r.abort());ev("Share.open(Sky.find('M42')[0])");ready();T('offline',ev("document.querySelectorAll('.srl .ok').length")==5);ev('Share.cur.drop()')
    T('no errors',not err,err[:3]);b.close()
print(f'{posters} posters; passed {ok} failed {bad}');sys.exit(bad>0)
