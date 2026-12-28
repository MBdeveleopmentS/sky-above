"""Widgets and rain alerts, page side: what Android is given, the page with the previews, and every switch of the rain alert. Chrome, invented Android bridge."""
import os,re,json,base64,sys
D=os.path.dirname(os.path.abspath(__file__));src=open(D+'/settings_ui.py').read().split('with sync_playwright()')[0].replace('8125','8131');exec(compile(src,'settings_ui','exec'))
SHOT=os.environ.get('SHOT');PREV=D+'/../android/app/src/main/res/drawable%s-nodpi/w_%s.webp'
KINDS=['forecast','days','rain','tonight','sky','moon','article','station','event']
def bridge(lang):
    P={k:base64.b64encode(open(PREV%('-iw' if lang=='he' else '',k),'rb').read()).decode() for k in KINDS}
    return """window.__wd=[];window.__pin=[];window.__pv=0;window.__feed=[];window.__look=[];window.__got=0;window.__rw=[];window.__rs={on:false,can:true,free:false,state:'ok'};window.__P=%s;Object.assign(window.Native,{http:(id,u)=>/open-meteo|rainviewer/.test(u)?fetch(u).then(async r=>{const a=new Uint8Array(await r.arrayBuffer()),pic=(r.headers.get('content-type')||'').startsWith('image/');let s='';if(pic)for(const c of a)s+=String.fromCharCode(c);__native('http',{id,status:r.status,b64:pic,body:pic?btoa(s):new TextDecoder().decode(a)})},()=>__native('http',{id,status:0,body:''})):__native('http',{id,status:0,body:''}),widgetData:j=>{__wd.push(j);setTimeout(()=>window.__native('widgets',{ready:true}),50)},widgetFeed:(k,j)=>__feed.push([k,JSON.parse(j)]),widgetLook:l=>{__look.push(l);setTimeout(()=>window.__native('widgets',{ready:true}),30)},widgetGot:()=>__got,widgetLoad:()=>{window.__load=1},widgetPreview:(k,w,h)=>{__pv++;return __P[k]||''},canPin:()=>true,pinWidget:k=>{__pin.push(k);return k!='moon'},rainWatch:j=>{const c=JSON.parse(j);__rw.push(c);__rs.on=c.on},rainState:()=>JSON.stringify(__rs),batterySettings:()=>__calls.push('battery'),canNotify:()=>true,notifyPermission:()=>__calls.push('ask')});"""%json.dumps(P)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=start(b);page(pg,'alerts');ok('no rain row without Android',pg.query_selector('[data-r=rW]') is None);pg.evaluate("UI.go(settings,[],true)");ok('no widgets topic without Android',pg.query_selector('[data-r=widg]') is None);pg.context.close()
    base=EXTRA
    for lang in('he','en'):
        EXTRA=base+bridge(lang);pg=start(b,lang);he=lang=='he'
        # the data arrives by itself, and is whole
        pg.wait_for_function('__wd.length>0',timeout=40000);d=json.loads(pg.evaluate('__wd[0]'))
        ok('two weeks',len(d['sun'])>=13 and len(d['moon'])>100 and len(d['rs'])>=25);ok('nights',len(d['night'])>=6 and all(n['l'] for n in d['night']));ok('bodies',[x['id'] for x in d['bodies']][0]=='Sun' and all(len(x['r'])==32 for x in d['bodies'] if x['id']!='Moon'))
        ok('articles',len(d['art'])>=40 and all(a['x'] and a['im'] and a['n'] for a in d['art']));ok('stars',len(d['stars'])>1500 and len(d['lines'])>100);ok('events',len(d['events'])>3 and d['events']==sorted(d['events'],key=lambda e:e['t']))
        root=ROOT;miss=[i['im'][0] for i in d['art']+[o for n in d['night'] for o in n['l']] if i['im'] and not os.path.isfile(root+'/'+i['im'][0])];ok('every picture exists',not miss,miss[:5])
        txt=json.dumps(d,ensure_ascii=False);ok('no markup in names','<' not in txt and '\u2066' not in txt);ok('language',bool(re.search('[א-ת]',d['night'][0]['l'][0]['n']))==he)
        for o in d['art'][:40]+d['events'][:3]: ok('id fits a link',re.fullmatch(r"[\w%.!~*'()-]+",o['id']) is not None,o['id'])
        # links from widgets
        pg.evaluate("__native('link',{url:'skyabove://object/%s'})"%d['art'][0]['id']);pg.wait_for_timeout(700);ok('article link opens the object',pg.evaluate('UI.cur')=='object',pg.evaluate('UI.cur'))
        pg.evaluate("__native('link',{url:'skyabove://view/station'})");pg.wait_for_timeout(700);ok('station link',pg.evaluate('UI.cur') =='sat',pg.evaluate('[UI.cur,UI.tab,Sky.sats.length]'))
        pg.evaluate("__native('link',{url:'skyabove://event/%s'})"%d['events'][0]['id']);pg.wait_for_timeout(2500);ok('event link',pg.evaluate('UI.cur')=='event',pg.evaluate('UI.cur'))
        # the page
        pg.evaluate("UI.go(settings,[],true)");pg.wait_for_timeout(200);pg.click('[data-r=widg]');pg.wait_for_function("document.querySelectorAll('.wv img').length==9",timeout=5000);ok('asks for a fresh forecast',pg.evaluate('window.__load')==1);ok('nine kinds, a button each',len(pg.query_selector_all('[data-w]'))==9)
        if SHOT: pg.wait_for_timeout(300);pg.screenshot(path=f'{SHOT}/widgets-{lang}.png')
        pg.click('[data-w=sky]');ok('adds',pg.evaluate('__pin')==['sky']);pg.click('[data-w=moon]');pg.wait_for_timeout(200);ok('says when it cannot',('לחיצה ארוכה' if he else 'Long-press') in pg.inner_text('body'))
        for l in('light','glass','auto','dark','light'):
            v=pg.evaluate('__pv');pick(pg,'wG',l);pg.wait_for_function(f'__pv>{v}',timeout=3000);ok('background '+l,pg.evaluate('__look.at(-1)')==l and st(pg,'wLook')==l)
        ok('background is named',('לבן' if he else 'White') in pg.inner_text('[data-r=wG]'))
        # what the page shows is what the widgets get
        pg.evaluate("tab('weather')");pg.wait_for_function("__feed.some(x=>x[0]=='weather')&&__feed.some(x=>x[0]=='rain')",timeout=9000);f=pg.evaluate("__feed.filter(x=>x[0]=='weather').at(-1)[1]");h=f['hourly'];ok('forecast handed over',f['forLat']==32.0853 and f['got']>1e12 and len(h['time'])==len(h['temperature_2m'])==len(h['nm']) and max(h['nm'])>=5 and len(f['daily']['time'])>=6,list(f))
        shown=pg.evaluate("(async()=>{const w=await weather();return w.data.hourly.temperature_2m.join()})()");ok('same numbers',shown==','.join(str(int(x)) if x==int(x) else str(x) for x in h['temperature_2m']))
        q=pg.evaluate("__feed.filter(x=>x[0]=='rain').at(-1)[1]");ok('radar handed over',q['state'] in('ok','none') and (q['state']!='ok' or len(q['bars'])==18),q)
        k=pg.evaluate('__feed.length');pg.evaluate("__got=Date.now()+12e4;weather()");pg.wait_for_function(f'__feed.length>{k}',timeout=5000);ok('a newer forecast in the widgets makes the page fetch',True);pg.evaluate('__got=0')
        pg.evaluate("UI.go(settings,[],true)");pg.fill('#sQ','ווידג' if he else 'widget');pg.wait_for_timeout(150);ok('search finds widgets',len(pg.query_selector_all('#sL [data-r]'))>=9);pg.fill('#sQ','גשם' if he else 'rain');pg.wait_for_timeout(150);ok('search finds rain',len(pg.query_selector_all('#sL [data-r]'))>=1);pg.fill('#sQ','')
        # the rain alert is off until it is wanted
        ok('off by default',pg.evaluate('__rw.every(x=>!x.on)') and pg.evaluate('__rw.length')>0)
        page(pg,'alerts');ok('off: one row',pg.query_selector('[data-r=rW]') is not None and pg.query_selector('[data-r=rN]') is None)
        pg.click('label[data-r=rW]');pg.wait_for_selector('[data-r=rN]');c=pg.evaluate('__rw.at(-1)');ok('on, with place and quiet hours',c['on'] and c['lat']==32.0853 and [c['from'],c['to']]==[0,6] and c['lang']==lang and c['off']==[] and c['tz']=='Asia/Jerusalem',c);ok('events stay off',st(pg,'alerts')['on'] is False)
        if SHOT: pg.screenshot(path=f'{SHOT}/rain-{lang}.png')
        pg.click('[data-r=rB]');ok('battery page','battery' in pg.evaluate('__calls'));pg.click('label[data-r=rN]');pg.wait_for_timeout(400);c=pg.evaluate('__rw.at(-1)');ok('also at night',c['from']==c['to'])
        pg.click('label[data-r=aH]');pg.wait_for_timeout(500);c=pg.evaluate('__rw.at(-1)');ok('Shabbats of two months',8<=len(c['off'])<=10 and all(24*36e5<y-x<100*36e5 for x,y in c['off']),c['off'][:2])
        pg.evaluate("__rs.free=true;__rs.can=false;UI.again()");pg.wait_for_timeout(200);ok('blocked is said, battery is not',pg.query_selector('[data-r=rP]') is not None and pg.query_selector('[data-r=rB]') is None);pg.evaluate("__rs.can=true;__rs.state='none';UI.again()");pg.wait_for_timeout(200);ok('no radar is said',('אין כאן כיסוי' if he else 'No rain radar') in pg.inner_text('#body'))
        load(pg);pg.wait_for_function('__rw.length>0',timeout=20000);ok('still on after a restart',pg.evaluate('__rw.length>0&&__rw.at(-1).on'));page(pg,'alerts');pg.click('label[data-r=rW]');pg.wait_for_timeout(500);ok('off again',pg.evaluate('__rw.at(-1).on') is False)
        ok('no page errors',not pg.errs,pg.errs);pg.context.close()
    b.close()
print(n,'checks,',bad,'bad');sys.exit(bad>0)
