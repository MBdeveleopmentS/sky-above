# Behaviour of explore3d.js in a real browser: input, picking, drawn positions, overlaps, sizes, release. python3 test/explore3d_ui.py
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from explore3d_shot import *
bad = []
def check(name, v, note=''):
    print('ok ' if v else 'BAD', name, note); v or bad.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_context(viewport={'width': 360, 'height': 640}, has_touch=True, timezone_id='Asia/Jerusalem').new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and '404' not in m.text and 'ERR_' not in m.text else None)
    pg.goto(f'http://127.0.0.1:{PORT}/test/explore3d.html'); ev = pg.evaluate
    ev(f"window.picked=[];Explore3D.open(box,{{now:()=>{T0},onPick:(id,t)=>picked.push(id)}})"); pg.wait_for_timeout(3000)
    ev("window.V=()=>Explore3D._.made[Explore3D._.S.root.dataset.mode].test;0")
    # every planet drawn where Astronomy.HelioVector puts it, projected independently
    worst = ev("""()=>{const v=V(),c=v.cam,S=Explore3D._.S,e=c.eye,f=[0,1,2].map(i=>c.target[i]-e[i]),n=Math.hypot(...f),F=f.map(x=>x/n);let r=[F[1],-F[0],0];const m=Math.hypot(...r);r=r.map(x=>x/m);const u=[r[1]*F[2]-r[2]*F[1],r[2]*F[0]-r[0]*F[2],r[0]*F[1]-r[1]*F[0]];let w=0,k=0;
      for(const id of ['Mercury','Venus','Earth','Mars','Jupiter']){const q=v.screen[id];if(!q)continue;const t=Astronomy.MakeTime(new Date(v.sim.t)),h=Astronomy.RotateVector(Astronomy.Rotation_EQJ_ECL(),Astronomy.HelioVector(id,t)),d=[h.x-e[0],h.y-e[1],h.z-e[2]],D=(a)=>a[0]*d[0]+a[1]*d[1]+a[2]*d[2];k++;w=Math.max(w,Math.hypot(S.cx+D(r)/D(F)*c.f-q.x,S.cy-D(u)/D(F)*c.f-q.y))}return [w,k]}"""); check('drawn positions', worst[0] < .01 and worst[1] >= 4, worst)
    t0 = ev("V().sim.t"); pg.click('[data-rate="1"]'); pg.wait_for_timeout(1500); check('day per second', ev("V().sim.t") - t0 > 4e7); pg.click('[data-act=back]'); t1 = ev("V().sim.t"); pg.wait_for_timeout(800); check('reverse', ev("V().sim.t") < t1)
    pg.click('[data-act=run]'); pg.wait_for_timeout(300); n = ev("Explore3D._.S.frames"); pg.wait_for_timeout(1500); check('no frames while stopped', ev("Explore3D._.S.frames") - n <= 1)
    pg.click('[data-act=now]'); pg.wait_for_timeout(400); check('no simulation mark now', not pg.is_visible('.x3-sim')); check('now', abs(ev("V().sim.t-Date.now()")) < 1500)
    q = ev("(()=>{const q=V().screen.Mars;return [q.x,q.y]})()"); pg.touchscreen.tap(*q); pg.wait_for_timeout(2500); check('tap picks Mars', 'מאדים' in pg.inner_text('.x3-info h2'), pg.inner_text('.x3-info table').replace('\n', ' '))
    pg.click('[data-act=pick]'); check('onPick', ev("picked") == ['Mars'], ev("picked"))
    y = ev("V().cam.yaw"); pg.mouse.move(180, 220); pg.mouse.down(); pg.mouse.move(240, 230, steps=5); pg.mouse.up(); check('drag turns', abs(ev("V().cam.yaw") - y) > .1)
    d = ev("V().cam.dist"); pg.mouse.wheel(0, 300); pg.wait_for_timeout(100); check('wheel zooms', ev("V().cam.dist") > d)
    layout = """()=>{const r=Explore3D._?Explore3D._.S:Earth3D._.S,o=[];for(const b of r.root.querySelectorAll('button')){const q=b.getBoundingClientRect();if(q.width&&(q.height<43.5||q.width<43.5))o.push(b.textContent+' '+q.width+'x'+q.height)}
      for(const e of r.root.querySelectorAll('*'))if(e.childNodes.length&&[...e.childNodes].some(n=>n.nodeType==3&&n.data.trim())&&parseFloat(getComputedStyle(e).fontSize)<13)o.push('small text '+e.textContent);
      if(r.root.scrollWidth>r.root.clientWidth)o.push('wide');const h=r.labels.hits;h.forEach((a,i)=>h.slice(i+1).forEach(b=>{if(a.x0<b.x1&&a.x1>b.x0&&a.y0<b.y1&&a.y1>b.y0)o.push('labels '+a.id+' '+b.id)}));
      for(const e of r.root.querySelectorAll('.x3-clock>*,.x3-tabs>*,.x3-time>*')){const n=e.nextElementSibling;if(!n)continue;const a=e.getBoundingClientRect(),b=n.getBoundingClientRect();if(a.width&&b.width&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>.6)o.push('overlap '+e.textContent)}return o}"""
    for m in ['system', 'sizes', 'stars', 'galaxy']:
        pg.click(f'[data-mode={m}]'); pg.wait_for_timeout(1500); r = ev(layout); check('layout 360 ' + m, not r, r)
    pg.click('[data-mode=sizes]'); pg.wait_for_timeout(300); pg.click('[data-step="1"]'); pg.wait_for_timeout(2500); s = ev("""()=>{const t=V(),l=t.list,a=l.find(b=>b.id==='Earth'),b=l.find(b=>b.id==='Jupiter');return [b.r/a.r,document.querySelector('.x3-info h2').textContent,t.view.x-b.x]}"""); check('sizes step to Jupiter', abs(s[0] - 11.209) < .01 and abs(s[2]) < 1, s)
    # release: a browser keeps about 16 contexts, so 24 rounds would break if close() leaked
    ev("Explore3D.close()"); check('closed', ev("box.children.length") == 0)
    ev("""async()=>{for(let i=0;i<24;i++){(i%2?Explore3D:Earth3D).open(box,{now:Date.now});await new Promise(r=>setTimeout(r,60));(i%2?Explore3D:Earth3D).close()}}"""); check('24 rounds of open and close', ev("box.children.length") == 0)
    ev(f"Earth3D.open(box,{{now:()=>{T0},obs:{{lat:32,lon:35}},sats:{SATS},onPick:id=>picked.push(id),onClose(){{Earth3D.close()}}}})"); pg.wait_for_timeout(2500); r = ev(layout); check('layout 360 globe', not r, r)
    sub = ev("""()=>{const c=Earth3D._.cam,s=Earth3D._.sun;return [s.lat,s.lon,c.yaw]}"""); print('   sub-solar', sub)
    pg.click('[data-sat="25544"]'); pg.wait_for_timeout(1800); check('satellite card', 'ISS' in pg.inner_text('.x3-info')); r = ev(layout); check('layout 360 globe, satellite', not r, r); pg.click('.x3-close'); check('onClose', ev("box.children.length") == 0)
    # reduced motion: moves are instant
    c2 = b.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce').new_page(); c2.goto(f'http://127.0.0.1:{PORT}/test/explore3d.html'); c2.evaluate(f"Explore3D.open(box,{{time:{T0},focus:'Saturn'}})"); c2.wait_for_timeout(1200); check('reduced motion', c2.evaluate("Explore3D._.made.system.test.cam.move===null")); r = c2.evaluate(layout); check('layout 1200', not r, r)
    c2.evaluate("Explore3D._.S.r.gl.getExtension('WEBGL_lose_context').loseContext()"); c2.wait_for_timeout(300); e = c2.evaluate("(async()=>{Explore3D.close();Explore3D.open(box,{time:Date.now()});await new Promise(r=>setTimeout(r,500));const g=Explore3D._.S.r.gl,x=g.getExtension('WEBGL_lose_context');x.loseContext();await new Promise(r=>setTimeout(r,300));x.restoreContext();await new Promise(r=>setTimeout(r,1500));const n=Explore3D._.S.r.gl;return [n.isContextLost(),n.getError(),Explore3D._.S.r.texture('jupiter.jpg').ok]})()"); check('context restored', e[0] is False and e[1] == 0, e)
    check('no page errors', not errs, errs); b.close()
print('FAILED' if bad else 'all passed', bad); sys.exit(bool(bad))
