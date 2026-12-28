"""What the user sees of an update: rows in About, the note when it was downloaded, the question when Android needs a confirmation. Chrome, invented Android bridge."""
import os,re,json
D=os.path.dirname(os.path.abspath(__file__));src=open(D+'/settings_ui.py').read().split('with sync_playwright()')[0].replace('8125','8129');exec(compile(src,'settings_ui','exec'))
UPD="""window.__upd={on:true,auto:true,wifi:false,state:'idle',version:'',code:0,percent:0,notes:'{}',ask:false};window.__uc=[];Object.assign(window.Native,{updateState:()=>JSON.stringify(window.__upd),updateCheck:()=>__uc.push('check'),updateInstall:()=>__uc.push('install'),updateConfig:(a,w)=>{__uc.push('cfg');__upd.auto=a;__upd.wifi=w}});
window.__say=o=>{Object.assign(__upd,o);window.__native('update',{state:__upd.state,version:__upd.version,percent:__upd.percent,notes:__upd.notes,ask:__upd.ask,byHand:false})};"""
SHOT=os.environ.get('SHOT')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=start(b);page(pg,'about');ok('no rows without an updater (browser, Google Play)',pg.query_selector('[data-r=upd]') is None);pg.context.close()
    base=EXTRA;EXTRA=base+UPD
    for lang in('he','en'):
        pg=start(b,lang);page(pg,'about');t=lambda:pg.inner_text('[data-r=upd]')
        ok('rows',all(pg.query_selector(f'[data-r={x}]') for x in('upd','upA','upW')))
        pg.click('[data-r=upd]');ok('tap checks',pg.evaluate('__uc')==['check'])
        pg.evaluate("__say({state:'downloading',version:'4.2.1',percent:40})");ok('progress','4.2.1' in t() and '40%' in t(),t())
        pg.evaluate("__say({state:'current'})");ok('current',('הכי חדשה' if lang=='he' else 'latest') in t(),t())
        pg.click('label[data-r=upW]');ok('wifi',pg.evaluate('__upd.wifi') is True);pg.click('label[data-r=upA]');pg.wait_for_timeout(200);ok('auto off',pg.evaluate('__upd.auto') is False);ok('wifi greyed',pg.is_disabled('#upW'));pg.click('label[data-r=upA]');pg.wait_for_timeout(200)
        if SHOT: pg.screenshot(path=f'{SHOT}/about-{lang}.png')
        ins=lambda:pg.evaluate("__uc.filter(x=>x=='install').length")
        # waits while something is being written, then opens at once, and only once in an opening
        pg.evaluate("UI.go(()=>UI.show('entry','<textarea></textarea>'),[])");pg.evaluate("__say({state:'ready',ask:true})");pg.wait_for_timeout(1500);ok('not while writing',ins()==0)
        pg.evaluate("tab('home')");pg.wait_for_function("__uc.includes('install')",timeout=3000);ok('window opens by itself',ins()==1);ok('says what happens',('פותחים את האפליקציה שוב' if lang=='he' else 'open the app again') in pg.evaluate('document.body.innerText'))
        if SHOT: pg.screenshot(path=f'{SHOT}/toast-{lang}.png')
        pg.evaluate("__say({})");pg.wait_for_timeout(1200);ok('once',ins()==1)
        page(pg,'about');pg.click('[data-r=upd]');ok('About installs',ins()==2)
        pg.evaluate("__native('update',{state:'notInstalled',version:'4.2.1',percent:100,notes:'{}',ask:true,byHand:true})");ok('says it failed',('לא הותקן' if lang=='he' else 'not installed') in pg.evaluate('document.body.innerText'))
        page(pg,'priv');ok('no page errors',not pg.errs,pg.errs);pg.context.close()
    # downloaded at an earlier opening
    for ask in('true','false'):
        EXTRA=base+UPD+"Object.assign(__upd,{state:'ready',version:'4.2.9',code:19,ask:%s});"%ask;pg=start(b);pg.wait_for_timeout(5000);ok('at opening, ask='+ask,pg.evaluate("__uc.includes('install')")==(ask=='true'));pg.context.close()
    # on the map it opens too
    EXTRA=base+UPD;pg=start(b);pg.evaluate("tab('sky')");pg.wait_for_timeout(500);pg.evaluate("__say({state:'ready',version:'4.2.9',ask:true})");pg.wait_for_timeout(1500);ok('on the map',pg.evaluate("__uc.includes('install')"));pg.context.close();b.close()
print(n,'checks,',bad,'bad');sys.exit(bad>0)
