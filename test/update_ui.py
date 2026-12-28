"""What the user sees of an update: rows in About, the note when it was downloaded, the question when Android needs a confirmation. Chrome, invented Android bridge."""
import os,re,json
D=os.path.dirname(os.path.abspath(__file__));src=open(D+'/settings_ui.py').read().split('with sync_playwright()')[0].replace('8125','8129');exec(compile(src,'settings_ui','exec'))
UPD="""window.__upd={on:true,auto:true,wifi:false,state:'idle',version:'',code:0,percent:0,notes:'{}',ask:false};window.__uc=[];Object.assign(window.Native,{updateState:()=>JSON.stringify(window.__upd),updateCheck:()=>__uc.push('check'),updateInstall:()=>__uc.push('install'),updateConfig:(a,w)=>{__uc.push('cfg');__upd.auto=a;__upd.wifi=w},updateHold:v=>{window.__hold=v}});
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
        # downloaded, Android will install it by itself: one note, not over a settings page
        pg.evaluate("__say({state:'ready',ask:false})");pg.wait_for_timeout(2300);ok('no note over settings',not pg.evaluate("document.body.innerText").count('תותקן אחרי' if lang=='he' else 'will install after'))
        pg.evaluate("tab('home')");pg.wait_for_function("document.body.innerText.includes('%s')"%('תותקן אחרי' if lang=='he' else 'will install after'),timeout=6000);ok('note at home',pg.query_selector('.ovr') is None)
        if SHOT: pg.screenshot(path=f'{SHOT}/toast-{lang}.png')
        # Android needs a confirmation: a sheet, once
        N=json.dumps({'he':['תיקון ראשון','<b>x</b>'],'en':['First fix','<b>x</b>']});pg.evaluate("n=>__say({state:'ready',ask:true,notes:n})",N);pg.wait_for_selector('.ovr.in',timeout=5000);pg.wait_for_timeout(400);x=pg.inner_text('.ovr')
        ok('sheet','4.2.1' in x and ('תיקון ראשון' if lang=='he' else 'First fix') in x,x);ok('notes are text',pg.query_selector('.ovr b') is None or '<b>' in x)
        if SHOT: pg.screenshot(path=f'{SHOT}/sheet-{lang}.png')
        pg.click('.ovr .keepit');pg.wait_for_timeout(400);ok('later',pg.query_selector('.ovr') is None and 'install' not in pg.evaluate('__uc'));pg.evaluate("__say({})");pg.wait_for_timeout(2500);ok('asked once',pg.query_selector('.ovr') is None)
        page(pg,'about');pg.click('[data-r=upd]');pg.wait_for_selector('.ovr.in');pg.wait_for_timeout(350);pg.click('.ovr .yes');pg.wait_for_timeout(300);ok('install',pg.evaluate('__uc').count('install')==1)
        pg.evaluate("__native('update',{state:'notInstalled',version:'4.2.1',percent:100,notes:'{}',ask:true,byHand:true})");ok('says it failed',('לא הותקן' if lang=='he' else 'not installed') in pg.evaluate('document.body.innerText'))
        # never installs while something is unfinished
        pg.evaluate("tab('home')");pg.wait_for_timeout(300);ok('home: free',pg.evaluate('__hold') is False);pg.evaluate("UI.go(()=>UI.show('entry','<textarea></textarea>'),[])");ok('writing: held',pg.evaluate('__hold') is True);pg.evaluate("tab('home')");pg.wait_for_timeout(200);ok('free again',pg.evaluate('__hold') is False)
        page(pg,'priv');ok('no page errors',not pg.errs,pg.errs);pg.context.close()
    # ready before the page was
    EXTRA=base+UPD+"Object.assign(__upd,{state:'ready',version:'4.2.1',code:13,ask:true});";pg=start(b);pg.wait_for_selector('.ovr.in',timeout=9000);ok('waiting version is offered at opening',True);pg.context.close();b.close()
print(n,'checks,',bad,'bad');sys.exit(bad>0)
