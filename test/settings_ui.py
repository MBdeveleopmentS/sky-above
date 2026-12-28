"""Every control in Settings: does it change what it says, and is it still so after a restart? Chrome, invented Android bridge."""
import sys,os,json,re,threading,http.server,functools
D=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,D);import net_mock
from playwright.sync_api import sync_playwright
ROOT=os.environ.get('SKY_WWW') or os.path.dirname(D)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8125),functools.partial(Q,directory=ROOT));threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=open(D+'/app_ui.py').read().split('MOCK=r"""')[1].split('"""')[0]
EXTRA="""window.__perm={location:true,camera:false,notify:true};window.__calls=[];Object.assign(window.Native,{perms:()=>JSON.stringify(window.__perm),appSettings:()=>window.__calls.push('settings'),atRoot:v=>{window.__root=v}});"""
n=bad=0
def ok(name,c,x=''):
    global n,bad;n+=1
    if not c: bad+=1;print('FAIL',name,x)
def start(b,lang='he',w=384,h=832):
    c=b.new_context(viewport={'width':w,'height':h},has_touch=True,timezone_id='Asia/Jerusalem',locale='he-IL');pg=c.new_page();net_mock.install(pg);pg.errs=[];pg.on('pageerror',lambda e:pg.errs.append(str(e)))
    pg.add_init_script(f"""if(!localStorage.getItem('sky.lang'))localStorage.setItem('sky.lang','"{lang}"');if(!localStorage.getItem('sky.open'))localStorage.setItem('sky.open','"off"');if(!localStorage.getItem('sky.place'))localStorage.setItem('sky.place',JSON.stringify({{name:'תל אביב',en:'Tel Aviv',lat:32.0853,lon:34.7818,tz:'Asia/Jerusalem',alt:null,source:'city'}}))""");pg.add_init_script(MOCK+';'+EXTRA);load(pg,True);return pg
def load(pg,first=False):
    pg.goto('http://127.0.0.1:8125/index.html') if first else pg.reload();pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);pg.wait_for_timeout(1200)
st=lambda pg,k:pg.evaluate(f"(()=>{{try{{return JSON.parse(localStorage.getItem('sky.{k}'))}}catch{{return null}}}})()")
def page(pg,k): pg.evaluate(f"UI.go(settings,[],true);UI.go({'alertsSheet,[]' if k=='alerts' else f'settingsPage,[`{k}`]'})");pg.wait_for_timeout(250)
def pick(pg,row,val):
    pg.click(f'[data-r={row}]');pg.wait_for_selector('.ovr.in .opt');pg.wait_for_timeout(280);pg.click(f'.ovr .opt[data-k="{val}"]');pg.wait_for_timeout(550)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=start(b)
    # switches: each flips its own stored value, and stays after a restart
    SW={'look':{'motion':'motion','sfx':'scrollfx','blur':'blur'},'place':{'hap':'haptic','keep':'keep','voice':'voice'},'data':{'online':'online'}};want={}
    for k,m in SW.items():
        page(pg,k)
        for i,key in list(m.items())[::-1]:
            a=pg.is_checked('#'+i);pg.click(f'label[data-r={i}]');pg.wait_for_timeout(120);ok('switch '+i,pg.is_checked('#'+i)!=a);v=st(pg,key);want[key]=v;ok('stored '+i,v in((not a),'on' if not a else 'off'),v)
    page(pg,'map');o0=st(pg,'opt') or {};L=['lines','names','photos','sats','minor','ground','day','grid','eq','ecl','bounds'];cur=pg.evaluate("({...Sky.opt})")
    for l in L: pg.click(f'label[data-r=m_{l}]')
    o1=st(pg,'opt')
    for l in L: ok('layer '+l,o1[l]!=cur[l])
    pg.fill('#dens','1.5');ok('density',st(pg,'opt')['dens']==1.5)
    # one of several
    pick(pg,'mode','eye');ok('mode',pg.evaluate('Sky.opt.mode')=='eye');ok('mode shown','עין' in pg.inner_text('[data-r=mode]'));pick(pg,'glow',3);ok('darkness',st(pg,'opt')['dark']==3)
    page(pg,'look');pick(pg,'text','1.12');ok('text size',st(pg,'tz')==1.12 and pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--tz')")=='1.12');pick(pg,'theme','observatory');ok('theme',pg.evaluate('document.documentElement.dataset.theme')=='observatory');pick(pg,'gfx','low');ok('graphics',st(pg,'opt')['quality']=='low')
    ok('opening is off while motion is off',pg.is_disabled('[data-r=open]'));pg.click('label[data-r=motion]');pg.wait_for_timeout(200);pick(pg,'open','short');ok('opening',st(pg,'open')=='short');pick(pg,'open','off')
    pg.click('label[data-r=sys]');pg.wait_for_timeout(200);pg.fill('#bright','25');ok('brightness',st(pg,'bright')==25);pg.click('label[data-r=sys]');ok('brightness of the phone',st(pg,'bright')==0)
    page(pg,'general');pick(pg,'units','f');ok('units',st(pg,'degF') is True);pick(pg,'clock','12');ok('clock',st(pg,'h12') is True and pg.evaluate('H12') is True)
    page(pg,'alerts');pg.click('label[data-r=aO]');pg.wait_for_timeout(300);ok('alerts on',st(pg,'alerts')['on']);pick(pg,'aL',60);pick(pg,'aQ',23);pick(pg,'aR',7);pg.click('label[data-r=a_pairs]');pg.click('label[data-r=aH]');pg.fill('#aM','20');pg.dispatch_event('#aM','change');s=st(pg,'alerts');ok('alerts',s['lead']==60 and s['quiet']==[23,7] and not s['types']['pairs'] and s['holy'] and s['minAlt']==20,s)
    pg.evaluate("UI.go(settings,[],true)");pg.wait_for_timeout(200);pg.click('label[data-r=night]');ok('night vision',pg.is_visible('#red') and pg.evaluate('document.documentElement.dataset.theme')=='observatory');page(pg,'look');pick(pg,'theme','contrast');ok('night vision stays with a new theme',pg.is_visible('#red'))
    load(pg)
    for k in('scrollfx','blur','haptic','keep','voice','online'): ok('after restart '+k,st(pg,k)==want[k])
    ok('after restart red',pg.is_visible('#red'));ok('after restart theme',pg.evaluate('document.documentElement.dataset.theme')=='contrast');ok('after restart text',pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--tz')")=='1.12')
    page(pg,'map');ok('after restart rows show it',all(pg.is_checked('#m_'+l)==o1[l] for l in L) and 'עין' in pg.inner_text('[data-r=mode]'));page(pg,'alerts');ok('after restart alerts',st(pg,'alerts')['quiet']==[23,7] and '23:00' in pg.inner_text('[data-r=aQ]'))
    pg.evaluate("UI.go(settings,[],true)");pg.click('label[data-r=night]')
    # permissions
    page(pg,'priv');ok('permission state','לא מאושר' in pg.inner_text('[data-r=p_camera]') and 'מאושר' in pg.inner_text('[data-r=p_location]'));pg.click('[data-r=p_camera]');ok('opens the phone settings',pg.evaluate('__calls').count('settings')==1)
    # back: the sheet first, then the topic, then the list at the same place
    pg.evaluate("tab('profile')");pg.wait_for_timeout(600);pg.click('[data-k=set]');pg.wait_for_timeout(300);pg.evaluate("$('sheet').scrollTop=9999");pg.wait_for_timeout(100);y=pg.evaluate("$('sheet').scrollTop");pg.click('[data-r=about]');pg.wait_for_timeout(300);ok('topic',pg.evaluate('UI.cur')=='set-about');ok('back is visible',pg.is_visible('#back'))
    pg.evaluate('__back()');pg.wait_for_timeout(600);ok('list and place',pg.evaluate('UI.cur')=='settings' and abs(pg.evaluate("$('sheet').scrollTop")-y)<4,(y,pg.evaluate("$('sheet').scrollTop")))
    pg.click('[data-r=look]');pg.wait_for_timeout(250);pg.click('[data-r=text]');pg.wait_for_selector('.ovr.in');ok('chosen is marked',pg.get_attribute('.opt[data-k="1.12"]','aria-checked')=='true');pg.evaluate('__back()');pg.wait_for_timeout(350);ok('back closes the sheet only',pg.query_selector('.ovr') is None and pg.evaluate('UI.cur')=='set-look')
    pg.click('[data-r=text]');pg.wait_for_selector('.ovr.in');pg.wait_for_timeout(250);pg.mouse.click(190,60);pg.wait_for_timeout(350);ok('tap outside closes',pg.query_selector('.ovr') is None);pg.click('[data-r=text]');pg.wait_for_selector('.ovr.in');pg.keyboard.press('Escape');pg.wait_for_timeout(350);ok('Escape closes the sheet only',pg.query_selector('.ovr') is None and pg.evaluate('UI.cur')=='set-look')
    # deleting asks first
    page(pg,'data');pg.click('[data-r=wipe]');pg.wait_for_selector('.ovr.in');pg.wait_for_timeout(280);pg.click('.ovr .keepit');pg.wait_for_timeout(350);ok('cancel keeps everything',st(pg,'tz')==1.12)
    # search
    pg.evaluate("UI.go(settings,[],true)");pg.fill('#sQ','מצפן');ok('search',pg.locator('#sL .rw').count()>=1);pg.click('#sL .rw >> nth=0');pg.wait_for_timeout(700);ok('search opens the topic',pg.evaluate('UI.cur')=='set-place');pg.evaluate('UI.back()');pg.wait_for_timeout(300);ok('search is kept',pg.input_value('#sQ')=='מצפן');pg.fill('#sQ','קקקק');ok('nothing found says so','לא נמצאה' in pg.inner_text('#sL'));pg.fill('#sQ','')
    # leaving
    pg.evaluate("tab('home')");pg.wait_for_timeout(500);ok('Android knows this is the last page',pg.evaluate('__root') is True);pg.evaluate("UI.go(settings,[])");ok('and that this is not',pg.evaluate('__root') is False)
    # language: the page starts again in the other language, at the same topic
    page(pg,'general');pick_=pg.click('[data-r=lang]');pg.wait_for_selector('.ovr.in');pg.wait_for_timeout(280);pg.click('.opt[data-k=en]');pg.wait_for_timeout(1500);pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);pg.wait_for_timeout(2000);ok('English',pg.evaluate('document.documentElement.dir')=='ltr' and pg.evaluate('UI.cur')=='set-general',pg.evaluate('UI.cur'))
    # layout: nothing outside the page, rows tall enough
    for w,h,z,lang in((360,800,1.26,'he'),(390,844,1,'he'),(412,915,1,'en'),(432,960,1.12,'en')):
        q=start(b,lang,w,h);q.evaluate(f"Sky.store.set('tz',{z});applyLook()")
        for k in('general','look','map','place','cam','alerts','data','priv','about'):
            page(q,k);r=q.evaluate("""(()=>{const W=innerWidth,o=[];for(const e of document.querySelectorAll('#body b,#body small,#body input,#body h1,#body h3,#body output')){const r=e.getBoundingClientRect();if(r.width&&(r.left<0||r.right>W+.5))o.push('out '+e.textContent)}for(const e of document.querySelectorAll('.rw')){const r=e.getBoundingClientRect();if(r.height<48)o.push('low '+e.textContent)}return o})()""");ok(f'layout {k} {w} {z}',not r,r)
        ok('no errors',not q.errs,q.errs);q.context.close()
    # deleting deletes
    page(pg,'data');pg.click('[data-r=wipe]');pg.wait_for_selector('.ovr.in');pg.wait_for_timeout(280);pg.click('.ovr .bad');pg.wait_for_timeout(1500);pg.wait_for_function('window.sky&&sky.isReady()',timeout=60000);ok('delete all',st(pg,'tz') is None and st(pg,'alerts') is None);ok('no errors',not pg.errs,pg.errs);b.close()
print(n-bad,'passed,',bad,'failed');sys.exit(bad>0)
