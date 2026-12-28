// Two hand-written WebGL2 scenes, each with its own canvas and context, both released on close().
//   Explore3D  the solar system, sizes, the nearest stars, our place in the Galaxy
//   Earth3D    the Earth as it is lit now, with satellites
// Planet, Moon and moon positions come only from Astronomy Engine (global `Astronomy`); dwarf planets and
// comets come from `Orbit.minor` with the elements in data/k/minor.json, and are left out when either is missing.
//
// Images
//   img/earth_day.jpg    NASA Blue Marble Next Generation (Reto Stockli, NASA Earth Observatory; public domain),
//                        resized from the copy in the npm package three-globe.
//   img/earth_night.jpg  Two maps in one file, not a photograph. Red: city lights, separated from NASA Black Marble
//                        (Suomi NPP VIIRS, NASA Earth Observatory; public domain, same package). Green: land and
//                        sea from Natural Earth 1:50m (public domain, npm package world-atlas), used for coastlines.
//   img/x3d_{io,europa,ganymede,ceres}.jpg  processed by Oleg Pluton (Helleformer), CC BY 4.0, from Stellarium
//   img/x3d_pluto.jpg    Kexitt and Oleg Pluton, CC BY 4.0, from Stellarium
//   img/x3d_callisto.jpg John van Vliet from NASA PDS data, modified by RVS, CC BY-SA, from Stellarium
//   the other planets    see the main credits
(() => {
  'use strict';
  const A = () => globalThis.Astronomy;
  /* global T, LANG, BODY, STAR, JMOON, Orbit */
  const tr = (he, en) => (typeof T === 'function' ? T(he, en) : he);
  const english = () => typeof LANG === 'string' && LANG === 'en';
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const DEG = Math.PI / 180, TAU = 2 * Math.PI, DAY = 864e5;
  const AU = 149597870.7, C_KMS = 299792.458, LY_PER_PC = 3.261563777, R_SUN = 695700, R_EARTH = 6371;

  // ------------------------------------------------------------------ vectors (doubles)
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sphere = (lon, lat, r = 1) => [r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat)];
  const ease = x => (x < .5 ? 4 * x * x * x : 1 - Math.pow(2 - 2 * x, 3) / 2);

  // Everything heliocentric is drawn in J2000 ecliptic axes, so the planets lie in the plane z = 0.
  const EPS = 23.43928 * DEG, CE = Math.cos(EPS), SE = Math.sin(EPS);
  const toEcl = v => [v[0], CE * v[1] + SE * v[2], -SE * v[1] + CE * v[2]];
  const xyz = v => [v.x, v.y, v.z];

  // ------------------------------------------------------------------ numbers in words
  const num = (x, d = 0) => (x < 0 ? '\u200e−' : '') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const km = x => {
    if (x >= 1e9) return num(x / 1e9, 3) + tr(' מיליארד ק"מ', ' billion km');
    if (x >= 1e6) return num(x / 1e6, x < 1e8 ? 2 : 1) + tr(' מיליון ק"מ', ' million km');
    return num(x) + tr(' ק"מ', ' km');
  };
  const au = x => num(x, x < .1 ? 5 : x < 10 ? 3 : 2);
  const lightTime = d => {
    const s = d * AU / C_KMS;
    if (s < 60) return num(s, 1) + tr(' שנ׳', ' s');
    if (s < 3600) return Math.floor(s / 60) + tr(' דק׳ ', ' min ') + Math.floor(s % 60) + tr(' שנ׳', ' s');
    return Math.floor(s / 3600) + tr(' שע׳ ', ' h ') + Math.floor(s % 3600 / 60) + tr(' דק׳', ' min');
  };
  const coord = (lat, lon) => `${num(Math.abs(lat), 1)}° ${lat < 0 ? tr('דרום', 'S') : tr('צפון', 'N')}, ${num(Math.abs(lon), 1)}° ${lon < 0 ? tr('מערב', 'W') : tr('מזרח', 'E')}`;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // A number with a Latin unit or sign keeps its own order inside Hebrew text.
  const bdi = s => `<bdi>${esc(s)}</bdi>`;

  /** B-V colour index to a screen colour, softened like the eye sees it. Same curve as gfx.js. */
  function starColour(bv) {
    const x = clamp(bv, -.4, 2), t = 46 * (1 / (.92 * x + 1.7) + 1 / (.92 * x + .62));
    const r = t <= 66 ? 1 : 1.292936 * Math.pow(t - 60, -.1332);
    const g = t <= 66 ? .39008 * Math.log(t) - .63184 : 1.12989 * Math.pow(t - 60, -.0755);
    const b = t >= 66 ? 1 : .54321 * Math.log(Math.max(t - 10, 1)) - 1.19625;
    return [r, g, b].map(c => .1 + .9 * clamp(c, 0, 1));
  }

  // ================================================================== renderer
  // Camera space: x right, y up, z forward. Depth is logarithmic, so a 1,700 km moon and a 50 AU orbit share a frame.
  const GLSL = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes, uC, uN; uniform float uF; uniform int uOrtho;`;
  const PROJ = `
vec2 toPx(vec3 v){ return uOrtho==1 ? v.xy*uF : v.xy*uF/v.z; }
vec4 clipPx(vec2 p,float w){ return vec4((p*2./uRes+uC)*w,0.,w); }`;
  const DEPTH = `
void depth(float w){ gl_FragDepth=clamp(log2(max(w,uN.x)/uN.x)*uN.y,0.,.99999); }`;

  const BODY_V = `${GLSL}
uniform vec4 uPos[4]; uniform vec3 uP[4], uD[4]; out vec3 vp, vd;
void main(){ vp=uP[gl_VertexID]; vd=uD[gl_VertexID]; gl_Position=uPos[gl_VertexID]; }`;
  // kind: 0 planet, 1 airless body, 2 star, 3 planet with Saturn's rings, 4 Earth
  const BODY_F = `${GLSL}${DEPTH}
in vec3 vp, vd; out vec4 o;
uniform mat3 uB; uniform vec3 uL, uAxis, uTint; uniform float uK, uCz, uR, uDim, uAmb; uniform vec4 uEarth;
uniform int uKind, uHas; uniform sampler2D uTex, uTex2;
float line(float x,float w){ return 1.-smoothstep(w*.5,w*.5+1.,x); }
vec3 earth(vec3 n,vec2 t,vec2 gx,vec2 gy,float mu,vec3 d){
  vec3 day=textureGrad(uTex,t,gx,gy).rgb; float sq=sin(t.y*3.14159265); vec2 m=textureGrad(uTex2,t,gx*vec2(sq,1.),gy*vec2(sq,1.)).rg;
  float land=smoothstep(.35,.65,m.g), s=dot(n,uL), alt=degrees(asin(clamp(s,-1.,1.))), e=max(fwidth(alt)*.75,.12);
  day=pow(day,vec3(.86))*mix(vec3(1.25,1.22,1.15),vec3(1.18),land);
  float sun=smoothstep(-.9,10.,alt);
  // Twilight is drawn in steps at 0.8, 6, 12 and 18 degrees below the horizon.
  float civil=smoothstep(-6.-e,-6.+e,alt), naut=smoothstep(-12.-e,-12.+e,alt), astro=smoothstep(-18.-e,-18.+e,alt);
  float smoothTw=smoothstep(-18.,-.8,alt); smoothTw*=smoothTw;
  float level=mix(smoothTw*.30, .035*astro+.075*naut+.15*civil, uEarth.x);
  vec3 night=mix(vec3(.010,.017,.030),vec3(.030,.034,.040),land);
  vec3 c=night+day*level*vec3(.62,.72,1.)*(1.-sun)+day*sun*(.42+.58*pow(max(s,0.),.6));
  c+=vec3(1.,.78,.47)*pow(m.r,1.15)*1.5*(1.-smoothstep(-7.,-1.,alt));
  vec3 r=reflect(-uL,n); c+=vec3(1.,.93,.8)*.22*pow(max(dot(r,-d),0.),46.)*(1.-land)*sun;
  float px=max(length(vec2(dFdx(m.g),dFdy(m.g))),1e-4);
  c=mix(c,mix(vec3(.42,.49,.55),vec3(.86,.93,.96),sun),uEarth.y*line(abs(m.g-.5)/px,.6)*mix(.75,.32,sun)*smoothstep(.12,.4,mu));
  if(uEarth.z>0.){ vec2 w=(abs(gx)+abs(gy))*vec2(360.,180.); vec2 q=vec2(t.x*360.-180.,90.-t.y*180.);
    vec2 g=abs(fract(q/15.+.5)-.5)*15./max(w,1e-5); float keep=smoothstep(88.,74.,abs(q.y));
    float l=max(line(g.x,.4)*keep,line(g.y,.4)); l=max(l,line(abs(q.y)/max(w.y,1e-5),1.4)*1.3);
    c=mix(c,vec3(.80,.86,.90),l*.20*uEarth.z*smoothstep(.1,.45,mu)); }
  // air seen edge-on scatters blue where the Sun reaches it
  float air=pow(1.-mu,3.2)*uEarth.w; c=mix(c,vec3(.36,.60,.98)*(.02+smoothstep(-14.,18.,alt)),air*.62);
  return c;
}
void main(){
  vec3 d=normalize(vd), p=vp;
  // an oblate body is a unit sphere once space is stretched along its axis
  vec3 ps=p+uAxis*dot(p,uAxis)*uK, ds=d+uAxis*dot(d,uAxis)*uK;
  float a=dot(ds,ds), b=dot(ps,ds), h=b*b-a*(dot(ps,ps)-1.), fw=max(fwidth(h),1e-9);
  float cov=clamp(h/fw+.5,0.,1.), t=(-b-sqrt(max(h,0.)))/a, w=uCz+(p.z+t*d.z)*uR;
  vec4 c=vec4(0.); float wOut=w;
  if(uOrtho==0&&w<=0.) cov=0.;
  vec3 q=ps+t*ds, n=normalize(q+uAxis*dot(q,uAxis)*uK), sb=uB*q; float mu=clamp(-dot(n,d),0.,1.);
  vec2 uv=vec2(atan(sb.y,sb.x)/6.2831853+.5,.5-asin(clamp(sb.z,-1.,1.))/3.14159265);
  vec2 gx=dFdx(uv), gy=dFdy(uv); gx.x-=floor(gx.x+.5); gy.x-=floor(gy.x+.5);
  vec3 tex=uHas==1&&uKind!=4?textureGrad(uTex,uv,gx,gy).rgb:uTint, col;
  float l=dot(n,uL);
  if(uKind==2){ // limb darkening, linear law with u = 0.6
    float g=1.-.6*(1.-mu); col=(uHas==1?tex*.35+uTint*.74:uTint)*g*vec3(1.,mix(.9,1.,mu),mix(.78,1.,mu)); }
  else if(uKind==1){ float s=max(l,0.); col=tex*(1.7*s/(s+max(mu,.05)*.6+.02)+.012); }
  else if(uKind==4&&uHas==1) col=earth(n,uv,gx,gy,mu,d);
  else col=tex*(1.12*pow(max(l,0.),.75)+.010);
  col=max(col,uTint*uAmb); vec3 P=p+t*d;
  if(uKind==3){ float k=dot(uAxis,uL); if(abs(k)>.001){ float t0=-dot(P,uAxis)/k; if(t0>0.){ float u=(length(P+uL*t0)-1.239)/1.09; if(u>0.&&u<1.) col*=1.-.75*texture(uTex2,vec2(u,.5)).a; } } }
  c=vec4(col*cov,cov);
  if(uKind==3){ float k=dot(uAxis,d); if(abs(k)>1e-4){ float tr=-dot(p,uAxis)/k; vec3 Q=p+tr*d; float rr=length(Q), u=(rr-1.239)/1.09, wr=uCz+(p.z+tr*d.z)*uR;
    if(u>0.&&u<1.&&(uOrtho==1||wr>0.)){ vec4 g=texture(uTex2,vec2(u,.5)); g.a*=smoothstep(0.,fwidth(u)+.002,u)*smoothstep(0.,fwidth(u)+.002,1.-u);
      float s=dot(Q,uL); float shade=s<0.&&length(Q-uL*s)<1.?.10:1.; vec3 rc=min(g.rgb*1.35*shade,vec3(1.));
      if(tr<t||cov<=0.){ c=vec4(mix(c.rgb,rc,g.a),max(c.a,g.a)); if(g.a>.3) wOut=wr; } else c=vec4(c.rgb+rc*g.a*(1.-cov),max(c.a,g.a*(1.-cov))); } } }
  if(uKind==4&&uEarth.w>0.&&cov<1.){ vec3 e=p-d*dot(p,d); float hh=length(e)-1.; float lit=smoothstep(-.22,.25,dot(normalize(e),uL)); 
    float g=exp(-max(hh,0.)/.0065)*lit*.75*uEarth.w; c+=vec4(vec3(.34,.58,1.)*g,0.)*(1.-cov); }
  if(c.a<.004&&c.b<.004) discard;
  depth(uOrtho==1?1.:wOut); o=c*uDim;
}`;

  const LINE_V = `${GLSL}${PROJ}
layout(location=0) in vec4 a; layout(location=1) in vec4 ca; layout(location=2) in vec4 b; layout(location=3) in vec4 cb;
out vec4 vc; out float ve, vw, vz;
void main(){ vec3 p=a.xyz, q=b.xyz; float n=uN.x; int id=gl_VertexID; gl_Position=vec4(2.,2.,2.,1.);
  if(ca.w<0.) return; float f0=0.,f1=1.;
  if(uOrtho==0){ if(p.z<n&&q.z<n) return; if(p.z<n){ f0=(n-p.z)/(q.z-p.z); p=mix(p,q,f0);} else if(q.z<n){ f1=(n-p.z)/(q.z-p.z); q=mix(p,q,f1);} }
  vec2 u=toPx(p), v=toPx(q), d=v-u; float L=length(d); d=L>1e-4?d/L:vec2(1.,0.);
  bool end=id>1; float side=(id&1)==1?1.:-1., hw=ca.w*.5+1.; vec2 at=(end?v:u)+vec2(-d.y,d.x)*side*hw;
  float w=uOrtho==1?1.:(end?q.z:p.z); ve=side*hw; vw=ca.w*.5; vz=w;
  vc=vec4(mix(ca.rgb,cb.rgb,end?f1:f0),mix(a.w,b.w,end?f1:f0)); gl_Position=clipPx(at,w); }`;
  const LINE_F = `${GLSL}${DEPTH}
in vec4 vc; in float ve, vw, vz; out vec4 o; void main(){ float c=clamp(vw+.5-abs(ve),0.,1.)*vc.a; if(c<.003) discard; depth(vz); o=vec4(vc.rgb*c,c); }`;

  const POINT_F = `${GLSL}${DEPTH}
in vec4 vc; in float vs, vz; out vec4 o; void main(){ float r=length(gl_PointCoord-.5)*(vs+2.); float c=clamp(vs*.5+.5-r,0.,1.)*vc.a; if(c<.004) discard; depth(vz); o=vec4(vc.rgb*c,c); }`;
  const POINT_V = `${GLSL}${PROJ}
layout(location=0) in vec4 a; layout(location=1) in vec4 c; out vec4 vc; out float vs, vz;
void main(){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vc=c; vs=a.w; vz=1.; if(uOrtho==0&&a.z<uN.x) return; vz=uOrtho==1?1.:a.z*.9999; gl_PointSize=vs+2.; gl_Position=clipPx(toPx(a.xyz),vz); }`;
  // fixed clouds: background stars (directions) and the Galaxy schematic (positions)
  const CLOUD_V = `${GLSL}${PROJ}
layout(location=0) in vec4 a; layout(location=1) in vec4 c; uniform mat3 uM; uniform vec3 uO; uniform float uS; out vec4 vc; out float vs, vz;
void main(){ vec3 v=uM*(a.xyz-uO); gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vc=c; vs=a.w*uS; vz=v.z; if(v.z<=0.) return; gl_PointSize=vs+2.; gl_Position=clipPx(toPx(v),v.z); }`;
  // asteroid belt: each point carries its own orbit and is moved here, on the GPU
  const BELT_V = `${GLSL}${PROJ}
layout(location=0) in vec4 a; layout(location=1) in vec4 c; uniform mat3 uM; uniform vec3 uO; uniform float uT, uS, uA; out vec4 vc; out float vs, vz;
void main(){ float M=mod(c.y+uT*.01720209895/(a.x*sqrt(a.x)),6.2831853), E=M+a.y*sin(M);
  for(int i=0;i<4;i++) E-=(E-a.y*sin(E)-M)/(1.-a.y*cos(E));
  float x=a.x*(cos(E)-a.y), y=a.x*sqrt(1.-a.y*a.y)*sin(E), cw=cos(c.x),sw=sin(c.x),co=cos(a.w),so=sin(a.w),ci=cos(a.z),si=sin(a.z);
  vec3 h=vec3((cw*co-sw*so*ci)*x+(-sw*co-cw*so*ci)*y,(cw*so+sw*co*ci)*x+(-sw*so+cw*co*ci)*y,sw*si*x+cw*si*y);
  vec3 v=uM*(h-uO); gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vc=vec4(.72,.68,.62,uA*c.z); vs=uS; vz=v.z; if(v.z<=uN.x) return; gl_PointSize=vs+2.; gl_Position=clipPx(toPx(v),v.z); }`;

  function createRenderer(cv) {
    const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    const program = (vs, fs) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    const P = { body: program(BODY_V, BODY_F), line: program(LINE_V, LINE_F), point: program(POINT_V, POINT_F), cloud: program(CLOUD_V, POINT_F), belt: program(BELT_V, POINT_F) };
    const empty = gl.createVertexArray();

    // two vec4 per vertex; for lines, one instance is a vertex and the one after it
    const buffer = pairs => {
      const b = { vao: gl.createVertexArray(), buf: gl.createBuffer(), n: 0, size: 0 };
      gl.bindVertexArray(b.vao); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
      for (let i = 0; i < (pairs ? 4 : 2); i++) {
        gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, 16 * i);
        if (pairs) gl.vertexAttribDivisor(i, 1);
      }
      return b;
    };
    const fill = (b, data, n, usage) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); b.n = n;
      if (b.size < data.byteLength) { gl.bufferData(gl.ARRAY_BUFFER, data, usage); b.size = data.byteLength; } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 8);
    };
    const lineBuf = buffer(true), pointBuf = buffer(false);
    let lines = new Float32Array(8 * 4096), nl = 0, points = new Float32Array(8 * 256), np = 0;
    const grow = (arr, n) => { if (n * 8 <= arr.length) return arr; const b = new Float32Array(arr.length * 2); b.set(arr); return b; };

    const textures = {};
    let onLoad = () => { };
    function texture(url, maxWidth = 2048) {
      if (textures[url]) return textures[url];
      const t = textures[url] = { id: gl.createTexture(), ok: false }, im = new Image();
      im.onload = () => {
        if (gl.isContextLost()) return;
        const w = Math.min(im.width, maxWidth, gl.getParameter(gl.MAX_TEXTURE_SIZE)); let src = im;
        if (w < im.width) { src = document.createElement('canvas'); src.width = w; src.height = Math.max(1, Math.round(im.height * w / im.width)); src.getContext('2d').drawImage(im, 0, 0, src.width, src.height); }
        gl.bindTexture(gl.TEXTURE_2D, t.id); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        t.ok = true; onLoad();
      };
      im.onerror = () => { t.failed = true; onLoad(); };
      im.src = 'img/' + url;
      return t;
    }

    let F = null;
    const use = p => {
      gl.useProgram(p.p); gl.uniform2f(p.u.uRes, F.W, F.H);
      if (p.u.uC) gl.uniform2f(p.u.uC, F.cx * 2 / F.W - 1, 1 - F.cy * 2 / F.H);
      if (p.u.uN) gl.uniform2f(p.u.uN, F.near, 1 / Math.log2(F.far / F.near));
      if (p.u.uF) gl.uniform1f(p.u.uF, F.f);
      if (p.u.uOrtho) gl.uniform1i(p.u.uOrtho, F.ortho ? 1 : 0);
    };
    const bind = (unit_, t) => { gl.activeTexture(gl.TEXTURE0 + unit_); gl.bindTexture(gl.TEXTURE_2D, t.id); };
    const pos4 = new Float32Array(16), p4 = new Float32Array(12), d4 = new Float32Array(12);

    return {
      gl, texture,
      set onLoad(fn) { onLoad = fn; },
      /** f: {W,H device pixels, cx,cy optical centre, f focal length in pixels, near, far, ortho, M: camera rows, eye} */
      begin(f) {
        F = f; nl = np = 0;
        if (cv.width !== f.W || cv.height !== f.H) { cv.width = f.W; cv.height = f.H; }
        gl.viewport(0, 0, f.W, f.H); gl.clearColor(.016, .020, .024, 1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      },
      cloud(data) { const b = buffer(false); fill(b, data, data.length / 8, gl.STATIC_DRAW); return b; },
      drawCloud(b, origin, scale, M = F.M) {
        const p = P.cloud; use(p); gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
        gl.uniformMatrix3fv(p.u.uM, true, M.flat()); gl.uniform3fv(p.u.uO, origin); gl.uniform1f(p.u.uS, scale);
        gl.bindVertexArray(b.vao); gl.drawArrays(gl.POINTS, 0, b.n); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
      },
      drawBelt(b, days, size, alpha) {
        const p = P.belt; use(p); gl.depthMask(false);
        gl.uniformMatrix3fv(p.u.uM, true, F.M.flat()); gl.uniform3fv(p.u.uO, F.eye); gl.uniform1f(p.u.uT, days); gl.uniform1f(p.u.uS, size); gl.uniform1f(p.u.uA, alpha);
        gl.bindVertexArray(b.vao); gl.drawArrays(gl.POINTS, 0, b.n); gl.depthMask(true);
      },
      /**
       * Ray-traced ball. b: {c: centre in camera space, r, ext: how far the quad reaches in radii, B: body axes as rows
       * in camera space, L: to the Sun, axis, flat, kind, tex, tex2, tint, dim, earth:[bands,coast,grid,air]}
       */
      body(b) {
        const { c, r, ext = 1.02 } = b, D = len(c) / r; let i = 0;
        const put = (k, clip, p, d) => { pos4.set(clip, 4 * k); p4.set(p, 3 * k); d4.set(d, 3 * k); };
        const X = F.cx * 2 / F.W - 1, Y = 1 - F.cy * 2 / F.H;
        if (F.ortho) {
          const R = r * F.f, x = F.cx + c[0] * F.f, y = F.H - F.cy + c[1] * F.f; // pixels from the lower left corner
          const x0 = Math.max(-2, x - R * ext), x1 = Math.min(F.W + 2, x + R * ext), y0 = Math.max(-2, y - R * ext), y1 = Math.min(F.H + 2, y + R * ext);
          if (x0 >= x1 || y0 >= y1) return;
          for (const [u, v] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) put(i++, [u * 2 / F.W - 1, v * 2 / F.H - 1, 0, 1], [(u - x) / R, (v - y) / R, 0], [0, 0, 1]);
        } else {
          if (c[2] < -r * ext) return;
          const hs = D > ext * 1.05 ? ext * D / Math.sqrt(D * D - ext * ext) : 0, u = unit(cross([0, 1, 0], c)), v = unit(cross(c, u)), corners = [];
          if (hs) for (const [s, t] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = add(mul(u, s * hs), v, t * hs); corners.push([p, add(c, p, r)]); }
          if (hs && corners.every(q => q[1][2] > c[2] * .05 && q[1][2] > 0)) for (const [p, q] of corners) put(i++, [q[0] * F.f * 2 / F.W + X * q[2], q[1] * F.f * 2 / F.H + Y * q[2], 0, q[2]], p, mul(q, 1 / len(c)));
          else for (const [s, t] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(i++, [s, t, 0, 1], mul(c, -1 / r), [(s - X) * F.W / 2 / F.f, (t - Y) * F.H / 2 / F.f, 1]);
        }
        const p = P.body; use(p);
        gl.uniform4fv(p.u.uPos, pos4); gl.uniform3fv(p.u.uP, p4); gl.uniform3fv(p.u.uD, d4);
        gl.uniformMatrix3fv(p.u.uB, true, b.B.flat()); gl.uniform3fv(p.u.uL, b.L); gl.uniform3fv(p.u.uAxis, b.B[2]); gl.uniform3fv(p.u.uTint, b.tint);
        gl.uniform1f(p.u.uK, 1 / (b.flat || 1) - 1); gl.uniform1f(p.u.uCz, c[2]); gl.uniform1f(p.u.uR, r); gl.uniform1f(p.u.uDim, b.dim ?? 1); gl.uniform1f(p.u.uAmb, b.amb || 0);
        gl.uniform4fv(p.u.uEarth, b.earth || [0, 0, 0, 1]);
        const t1 = b.tex && texture(b.tex, b.texSize || 1024), t2 = b.tex2 && texture(b.tex2, b.texSize || 2048), ok = t1 && t1.ok && (!t2 || t2.ok);
        gl.uniform1i(p.u.uKind, b.kind === 3 && !ok ? 0 : b.kind); gl.uniform1i(p.u.uHas, ok ? 1 : 0);
        gl.uniform1i(p.u.uTex, 0); gl.uniform1i(p.u.uTex2, 1);
        bind(0, ok ? t1 : { id: null }); bind(1, ok && t2 ? t2 : ok ? t1 : { id: null });
        gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      /** One vertex of the current polyline, in camera space. A negative width marks the end of a strip. */
      lineTo(v, colour, alpha, width) { lines = grow(lines, nl + 2); lines.set([v[0], v[1], v[2], alpha, colour[0], colour[1], colour[2], width], nl++ * 8); },
      lineEnd() { if (nl) lines[(nl - 1) * 8 + 7] = -1; },
      point(v, size, colour, alpha = 1) { points = grow(points, np + 1); points.set([v[0], v[1], v[2], size, colour[0], colour[1], colour[2], alpha], np++ * 8); },
      flush() {
        gl.depthMask(false);
        if (nl > 1) { fill(lineBuf, lines, nl, gl.DYNAMIC_DRAW); use(P.line); gl.bindVertexArray(lineBuf.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nl - 1); }
        if (np) { fill(pointBuf, points, np, gl.DYNAMIC_DRAW); use(P.point); gl.bindVertexArray(pointBuf.vao); gl.drawArrays(gl.POINTS, 0, np); }
        gl.depthMask(true); nl = np = 0;
      },
      destroy() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); cv.width = cv.height = 1; }
    };
  }

  // ================================================================== stage: canvases, input, labels, frame loop
  const FONT = 'Assistant, system-ui, sans-serif', INK = '#eceff1', DIM = '#a9b0b6', ACC = '#ff8264';
  const ICON = {
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    play: '<path d="M8 5l11 7-11 7z"/>', pause: '<path d="M8 5v14M16 5v14"/>'
  };
  const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  function createStage(container, { label, onClose }) {
    const root = document.createElement('div');
    root.className = 'x3d'; root.dir = english() ? 'ltr' : 'rtl';
    root.innerHTML = `<canvas class="x3-gl" aria-hidden="true"></canvas><canvas class="x3-ov" tabindex="0" role="application" aria-label="${esc(label)}"></canvas>
<div class="x3-ui"><div class="x3-top"></div><div class="x3-gap"></div><div class="x3-panel"></div></div>
<div class="x3-zoom"><button data-z="0.6" aria-label="${tr('התקרב', 'Zoom in')}">${icon('plus')}</button><button data-z="1.667" aria-label="${tr('התרחק', 'Zoom out')}">${icon('minus')}</button></div>
${onClose ? `<button class="x3-close" aria-label="${tr('סגור', 'Close')}">${icon('close')}</button>` : ''}`;
    container.appendChild(root);
    root.classList.toggle('has-close', !!onClose);
    const $ = s => root.querySelector(s), glCv = $('.x3-gl'), ov = $('.x3-ov'), top = $('.x3-top'), panel = $('.x3-panel'), zoomer = $('.x3-zoom');
    const off = new AbortController(), on = (el, ev, fn, o) => el.addEventListener(ev, fn, { signal: off.signal, ...o });
    let R = createRenderer(glCv);
    const ctx = ov.getContext('2d');
    if (!R) { root.classList.add('x3-none'); panel.innerHTML = `<p>${tr('התצוגה התלת-ממדית דורשת WebGL2, והדפדפן הזה לא תומך בו.', 'This 3D view needs WebGL2, which this browser does not support.')}</p>`; }

    const S = {
      root, top, panel, on, $, W: 1, H: 1, free: { x0: 0, y0: 0, x1: 1, y1: 1 }, cx: 0, cy: 0, ratio: Math.min(devicePixelRatio || 1, 2),
      get r() { return R; }, closed: false, frames: 0,
      draw: () => false, drag() { }, zoom() { }, tap() { }, reset() { }, // set by the module
      invalidate, close
    };

    // ------ layout: the scene is centred in what the panels leave free
    function layout() {
      const box = root.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const wide = box.width >= 820; root.classList.toggle('wide', wide); root.classList.toggle('short', !wide && box.height < 700);
      S.W = box.width; S.H = box.height; S.wide = wide;
      const t = top.getBoundingClientRect(), p = panel.getBoundingClientRect(), rtl = root.dir === 'rtl';
      const side = wide ? Math.max(t.width, p.width) : 0;
      S.free = wide ? { x0: rtl ? 0 : side, x1: rtl ? S.W - side : S.W, y0: 0, y1: S.H } : { x0: 0, x1: S.W, y0: t.bottom - box.top, y1: p.top - box.top };
      if (S.free.y1 - S.free.y0 < 60) S.free.y1 = S.free.y0 + 60;
      S.cx = (S.free.x0 + S.free.x1) / 2; S.cy = (S.free.y0 + S.free.y1) / 2;
      const z = zoomer.offsetHeight; zoomer.style.top = Math.max(S.free.y0 + 6, S.free.y1 - z - 10) + 'px';
      zoomer.style[rtl ? 'left' : 'right'] = '8px';
      S.zoomRect = { x0: rtl ? 0 : S.W - 56, x1: rtl ? 56 : S.W, y0: Math.max(S.free.y0 + 6, S.free.y1 - z - 10), y1: S.free.y1 };
      invalidate();
    }
    S.layout = layout;
    const watch = new ResizeObserver(layout); [root, top, panel].forEach(e => watch.observe(e));

    // ------ frame loop: runs only while something changes
    let raf = 0, timer = 0, last = 0, slow = 0, steady = 0;
    function invalidate() { if (!raf && !S.closed) raf = requestAnimationFrame(frame); }
    function frame(now) {
      raf = 0; if (S.closed || !R || R.gl.isContextLost()) return;
      clearTimeout(timer);
      const dt = Math.min(now - last, 1000); last = now;
      if (steady && dt > 0) { // lower the resolution when frames keep coming late
        slow = slow * .9 + dt * .1;
        if (slow > 40 && ++S.late > 12 && S.ratio > .75) { S.ratio = Math.max(.75, S.ratio * .8); S.late = 0; slow = 20; }
      } else { slow = 16; S.late = 0; }
      const w = Math.round(S.W * Math.min(devicePixelRatio || 1, 2)), h = Math.round(S.H * Math.min(devicePixelRatio || 1, 2));
      if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
      const k = w / S.W; ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, S.W, S.H);
      labels.begin();
      const more = S.draw(steady ? dt : 16, now); S.frames++;
      labels.end();
      steady = more === true;
      if (more === true) invalidate(); else if (more > 0) timer = setTimeout(invalidate, more);
    }
    S.frameState = o => ({ W: Math.max(2, Math.round(S.W * S.ratio)), H: Math.max(2, Math.round(S.H * S.ratio)), cx: S.cx * S.ratio, cy: S.cy * S.ratio, ...o });

    // ------ labels: greedy placement by priority, a label that has no free place is not drawn
    const labels = S.labels = {
      list: [], hits: [], slot: new Map(),
      begin() { this.list = []; this.hits = []; this.discs = []; this.taken = [S.zoomRect].filter(Boolean); },
      /** {x,y,r: clear radius, text, id, pri, colour, size, weight, only: allowed sides, sub} */
      add(l) { this.list.push(l); },
      end() {
        const f = S.free, slots = {
          r: (l, w, h) => [l.x + l.r + 7, l.y - h / 2], l: (l, w, h) => [l.x - l.r - 7 - w, l.y - h / 2],
          b: (l, w, h) => [l.x - w / 2, l.y + l.r + 5], t: (l, w, h) => [l.x - w / 2, l.y - l.r - 5 - h], c: (l, w, h) => [l.x - w / 2, l.y - h / 2]
        };
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round'; ctx.direction = root.dir;
        for (const l of this.list.sort((a, b) => a.pri - b.pri)) {
          const size = l.size || 13.5, rows = [].concat(l.text), h = size * 1.35 * rows.length;
          ctx.font = `${l.weight || 400} ${size}px ${FONT}`;
          const w = Math.max(...rows.map(t => ctx.measureText(t).width)), key = l.id ?? rows[0];
          let order = (l.only || 'rlbt').split(''); const was = this.slot.get(key); if (was && order.includes(was)) order = [was, ...order.filter(o => o !== was)];
          let done = null;
          for (const o of order) {
            const [x, y] = slots[o](l, w, h), q = { x0: x - 3, y0: y - 1, x1: x + w + 3, y1: y + h + 1 };
            if (q.x0 < f.x0 + 2 || q.x1 > f.x1 - 2 || q.y0 < f.y0 + 2 || q.y1 > f.y1 - 2) continue;
            if (l.pri > 0 && !l.over && this.discs.some(c => Math.hypot(clamp(c.x, q.x0, q.x1) - c.x, clamp(c.y, q.y0, q.y1) - c.y) < c.r)) continue;
            if (this.taken.some(t => t.x0 < q.x1 && t.x1 > q.x0 && t.y0 < q.y1 && t.y1 > q.y0)) continue;
            done = q; this.slot.set(key, o); this.taken.push(q); if (l.id != null) this.hits.push({ id: l.id, ...q });
            rows.forEach((t, i) => { const ty = y + size * 1.35 * (i + .5) + .5, tx = x; ctx.strokeStyle = '#040506d0'; ctx.lineWidth = 3.5; ctx.strokeText(t, tx, ty); ctx.fillStyle = i ? DIM : l.colour || INK; ctx.fillText(t, tx, ty); });
            break;
          }
          l.placed = done;
        }
      },
      /** Keep other labels off a disc or a marker. */
      block(x, y, r) { this.discs.push({ x, y, r }); },
      at(x, y) { return this.hits.find(q => x > q.x0 - 6 && x < q.x1 + 6 && y > q.y0 - 8 && y < q.y1 + 8); }
    };
    S.ctx = ctx;
    S.ring = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.strokeStyle = ACC; ctx.lineWidth = 1.5; ctx.stroke(); };

    // ------ input
    const ptr = new Map(); let pinch = 0, moved = 0, spin = [0, 0], coast = 0;
    const local = e => { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    on(ov, 'pointerdown', e => { ov.setPointerCapture(e.pointerId); ptr.set(e.pointerId, local(e)); if (ptr.size === 1) moved = 0; else moved = 99; pinch = 0; spin = [0, 0]; cancelAnimationFrame(coast); });
    on(ov, 'pointermove', e => {
      const was = ptr.get(e.pointerId); if (!was) return;
      const p = local(e), dx = p[0] - was[0], dy = p[1] - was[1]; ptr.set(e.pointerId, p);
      if (ptr.size === 1) { moved += Math.hypot(dx, dy); if (moved > 7) { S.drag(dx, dy); spin = [spin[0] * .4 + dx * .6, spin[1] * .4 + dy * .6]; spin.t = performance.now(); } }
      else { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) S.zoom(pinch / d); pinch = d; S.drag(dx / 2, dy / 2, true); }
      invalidate();
    });
    const up = e => {
      if (!ptr.delete(e.pointerId)) return; pinch = 0;
      if (e.type === 'pointerup' && moved <= 7) { S.tap(...local(e)); invalidate(); }
      else if (!ptr.size && !calm() && performance.now() - spin.t < 60) { const go = () => { if (S.closed || ptr.size || Math.hypot(...spin) < .3) return; spin = [spin[0] * .92, spin[1] * .92]; S.drag(...spin); invalidate(); coast = requestAnimationFrame(go); }; go(); }
    };
    on(ov, 'pointerup', up); on(ov, 'pointercancel', up);
    on(ov, 'wheel', e => { e.preventDefault(); S.zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0022)); invalidate(); }, { passive: false });
    on(ov, 'keydown', e => {
      const k = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[e.key];
      if (k) S.drag(...k); else if (e.key === '+' || e.key === '=') S.zoom(.8); else if (e.key === '-') S.zoom(1.25); else return;
      e.preventDefault(); invalidate();
    });
    on(zoomer, 'click', e => { const b = e.target.closest('button'); if (b) { S.zoomStep(+b.dataset.z); invalidate(); } });
    S.zoomStep = f => S.zoom(f);
    if (onClose) on($('.x3-close'), 'click', () => onClose());
    on(glCv, 'webglcontextlost', e => e.preventDefault());
    on(glCv, 'webglcontextrestored', () => { if (S.closed) return; R = createRenderer(glCv); R.onLoad = invalidate; S.reset(); invalidate(); });
    on(document, 'visibilitychange', invalidate);
    if (R) R.onLoad = invalidate;
    document.fonts?.ready?.then(() => { if (!S.closed) layout(); });

    function close() {
      if (S.closed) return; S.closed = true;
      cancelAnimationFrame(raf); cancelAnimationFrame(coast); clearTimeout(timer); off.abort(); watch.disconnect();
      if (R) R.destroy(); R = null; ov.width = ov.height = 1; root.remove();
    }
    layout();
    return S;
  }

  /** Perspective camera that circles a target: yaw and pitch in radians, distance in scene units. */
  function createCamera(o) {
    const c = { yaw: 0, pitch: .5, dist: 1, target: [0, 0, 0], min: 1e-6, max: 1e4, tilt: 1.5533, move: null, ...o };
    c.view = (S, near, far) => {
      const f = 1.35 * Math.min(S.free.x1 - S.free.x0, (S.free.y1 - S.free.y0) * 1.15), back = sphere(c.yaw, c.pitch), fwd = mul(back, -1);
      const right = [-Math.sin(c.yaw), Math.cos(c.yaw), 0], up = cross(right, fwd), eye = add(c.target, back, c.dist), M = [right, up, fwd];
      c.f = f; c.eye = eye; c.M = M;
      c.cam = v => { const d = sub(v, eye); return [dot(right, d), dot(up, d), dot(fwd, d)]; };
      c.dir = v => [dot(right, v), dot(up, v), dot(fwd, v)];
      c.screen = v => { const q = c.cam(v); return q[2] > 0 ? [S.cx + q[0] / q[2] * f, S.cy - q[1] / q[2] * f, q[2]] : null; };
      return S.frameState({ f: f * S.ratio, near, far, M, eye });
    };
    /** Glide to {yaw,pitch,dist,from: offset of the old target}. The path backs away first when the way is long. */
    c.go = (to, now, ms = 1100) => {
      if (calm()) { Object.assign(c, to); delete c.from; c.move = null; return; }
      const from = { yaw: c.yaw, pitch: c.pitch, dist: c.dist }, end = { ...from, ...to };
      end.yaw = from.yaw + ((end.yaw - from.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
      const way = to.from ? len(to.from) : 0, la = Math.log(from.dist), lb = Math.log(end.dist);
      c.move = { from, end, t: now, ms, way: to.from || [0, 0, 0], hump: way ? Math.max(0, Math.log(way * 1.1) - (la + lb) / 2) : 0 };
    };
    c.step = now => {
      const m = c.move; c.offset = [0, 0, 0]; if (!m) return false;
      const x = clamp((now - m.t) / m.ms, 0, 1), e = ease(x), mix = k => m.from[k] + (m.end[k] - m.from[k]) * e;
      c.yaw = mix('yaw'); c.pitch = mix('pitch'); c.dist = Math.exp(Math.log(m.from.dist) + (Math.log(m.end.dist) - Math.log(m.from.dist)) * e + m.hump * Math.sin(Math.PI * e));
      c.offset = mul(m.way, 1 - e); if (x >= 1) c.move = null; return true;
    };
    c.drag = (dx, dy) => { if (c.move) return; c.yaw -= dx * .0062; c.pitch = clamp(c.pitch + dy * .0062, -c.tilt, c.tilt); };
    c.zoom = k => { if (!c.move) c.dist = clamp(c.dist * k, c.min, c.max); };
    return c;
  }

  // ================================================================== data shared by the modes
  let starsPromise = null;
  const loadStars = () => starsPromise ||= fetch('data/stars.json').then(r => (r.ok ? r.json() : Promise.reject(Error(r.status)))).catch(e => { starsPromise = null; throw e; });

  // Physical constants: equatorial radius in km, polar/equatorial ratio (IAU WGCCRE 2015), a flat colour for the
  // time when the body is only a dot, texture, period of the orbit in days (only sets how long a piece is sampled).
  const PLANETS = {
    Sun: { he: 'השמש', r: 695700, kind: 2, tex: 'sun.jpg', tint: [1, .95, .84] },
    Mercury: { he: 'כוכב חמה', r: 2440.5, kind: 1, tex: 'mercury.jpg', tint: [.71, .67, .62], T: 87.969 },
    Venus: { he: 'נוגה', r: 6051.8, tex: 'venus.jpg', tint: [.93, .85, .67], T: 224.701 },
    Earth: { he: 'כדור הארץ', r: 6378.1, flat: .99665, kind: 4, tex: 'earth_day.jpg', tex2: 'earth_night.jpg', tint: [.50, .67, .87], T: 365.256 },
    Mars: { he: 'מאדים', r: 3396.2, flat: .9941, tex: 'mars.jpg', tint: [.87, .55, .38], T: 686.98 },
    Jupiter: { he: 'צדק', r: 71492, flat: .9351, tex: 'jupiter.jpg', tint: [.87, .73, .58], T: 4332.59 },
    Saturn: { he: 'שבתאי', r: 60268, flat: .902, kind: 3, tex: 'saturn.jpg', tex2: 'ring.png', tint: [.90, .82, .63], T: 10759.2 },
    Uranus: { he: 'אורנוס', r: 25559, flat: .9771, tex: 'uranus.jpg', tint: [.65, .84, .86], T: 30688.5 },
    Neptune: { he: 'נפטון', r: 24764, flat: .9829, tex: 'neptune.jpg', tint: [.45, .60, .90], T: 60182 },
    Pluto: { he: 'פלוטו', r: 1188.3, kind: 1, tex: 'x3d_pluto.jpg', tint: [.80, .70, .60], T: 90560, dwarf: true },
    Moon: { he: 'הירח', r: 1737.4, kind: 1, tex: 'moon.jpg', tint: [.78, .78, .77], T: 27.3217, parent: 'Earth' },
    io: { he: 'איו', en: 'Io', r: 1821.6, kind: 1, tex: 'x3d_io.jpg', tint: [.88, .82, .52], T: 1.769138, parent: 'Jupiter' },
    europa: { he: 'אירופה', en: 'Europa', r: 1560.8, kind: 1, tex: 'x3d_europa.jpg', tint: [.84, .81, .73], T: 3.551181, parent: 'Jupiter' },
    ganymede: { he: 'גנימד', en: 'Ganymede', r: 2631.2, kind: 1, tex: 'x3d_ganymede.jpg', tint: [.68, .65, .60], T: 7.154553, parent: 'Jupiter' },
    callisto: { he: 'קליסטו', en: 'Callisto', r: 2410.3, kind: 1, tex: 'x3d_callisto.jpg', tint: [.55, .52, .47], T: 16.689018, parent: 'Jupiter' }
  };
  const nameOf = id => {
    const p = PLANETS[id]; if (!p) return id;
    if (english()) return p.en || (id === 'Sun' ? 'The Sun' : id === 'Moon' ? 'The Moon' : id);
    return (typeof BODY !== 'undefined' && BODY[id] && BODY[id][0]) || p.he;
  };

  /** Position in the solar system at t: AU, heliocentric, J2000 ecliptic axes. Moons are returned relative to their planet. */
  const ephemeris = {
    planet: (id, t) => toEcl(xyz(A().HelioVector(id, t))),
    Moon: t => toEcl(xyz(A().GeoMoon(t))),
    jovian(t) { const m = A().JupiterMoons(t); return { io: toEcl(xyz(m.io)), europa: toEcl(xyz(m.europa)), ganymede: toEcl(xyz(m.ganymede)), callisto: toEcl(xyz(m.callisto)) }; }
  };
  const time = ms => A().MakeTime(new Date(ms));

  /** Body axes (prime meridian, 90 degrees east, north pole) as rows, in J2000 ecliptic axes. */
  function bodyAxes(id, ms, toParent) {
    if (toParent) { // Galilean moons keep one face to Jupiter; their poles are within half a degree of its pole
      const N = toEcl(xyz(A().RotationAxis('Jupiter', time(ms)).north)), P = unit(sub(toParent, mul(N, dot(toParent, N))));
      return [P, cross(N, P), N];
    }
    if (id === 'Earth') { // from the sidereal time; an angle counted from the node of a pole this close to J2000 is ill-defined
      const t = time(ms), g = A().SiderealTime(t) * 15 * DEG, m = A().Rotation_EQD_EQJ(t), turn = v => toEcl(xyz(A().RotateVector(m, new (A().Vector)(v[0], v[1], v[2], t))));
      return [turn([Math.cos(g), Math.sin(g), 0]), turn([-Math.sin(g), Math.cos(g), 0]), turn([0, 0, 1])];
    }
    const a = A().RotationAxis(id, time(ms)), N = xyz(a.north), al = Math.atan2(N[1], N[0]), Q = [-Math.sin(al), Math.cos(al), 0], S = cross(N, Q), w = a.spin * DEG;
    const P = Q.map((q, i) => q * Math.cos(w) + S[i] * Math.sin(w));
    return [P, cross(N, P), N].map(toEcl);
  }

  /**
   * An orbit as the ephemeris has it: one and a half periods sampled around a moment, read back with cubic Hermite
   * pieces. With 240 samples a period the curve stays within about 3e-7 of the distance from the true path.
   */
  function createOrbit(fn, period, samples = 240) {
    const h = period * DAY / samples, n = Math.round(samples * 1.5) + 4; let t0 = 0, mid = NaN; const P = new Float64Array(3 * n);
    return {
      period: period * DAY,
      stale: ms => !(Math.abs(ms - mid) < period * DAY * .24),
      build(ms) { mid = ms; t0 = ms - h * (n >> 1); for (let i = 0; i < n; i++) P.set(fn(t0 + i * h), 3 * i); },
      at(ms) {
        let x = (ms - t0) / h; if (x < 1 || x > n - 2.001) x = 1 + (((x - 1) % samples) + samples) % samples; // far from the samples: one period is as good as the next
        const i = Math.min(Math.floor(x), n - 3), s = x - i, k = 3 * i, o = [0, 0, 0], a = (1 + 2 * s) * (1 - s) * (1 - s), b = s * (1 - s) * (1 - s), c = s * s * (3 - 2 * s), d = s * s * (s - 1);
        for (let j = 0; j < 3; j++) o[j] = a * P[k + j] + b * (P[k + 3 + j] - P[k - 3 + j]) / 2 + c * P[k + 3 + j] + d * (P[k + 6 + j] - P[k + j]) / 2;
        return o;
      }
    };
  }
  /** Offsets in -1..1, dense around 0, so that an orbit still runs through its planet when the camera is close. */
  const NEAR = Array.from({ length: 193 }, (_, i) => { const x = (i - 96) / 96; return Math.sign(x) * Math.pow(Math.abs(x), 2.4) * .35 + x * Math.abs(x) * .65 * Math.min(1, Math.abs(x) * 4 + .02); });

  // ------------------------------------------------------------------ small bodies
  // Radii in km (mean), used before the diameter in minor.json: Ceres 469.7 (Park 2016, Dawn), Vesta 262.7 (Russell 2012), Pallas 256 (Vernazza 2021), Hygiea 217 (Vernazza 2020),
  // Eris 1163 (Sicardy 2011), Haumea 798 (Ortiz 2017, a long ellipsoid drawn here as a ball), Makemake 715 (Ortiz 2012).
  const KNOWN_MINOR = {
    ceres: { he: 'קרס', en: 'Ceres', r: 469.7, dwarf: true, tex: 'x3d_ceres.jpg' }, eris: { he: 'אריס', en: 'Eris', r: 1163, dwarf: true }, haumea: { he: 'האומיאה', en: 'Haumea', r: 798, dwarf: true },
    makemake: { he: 'מאקמאקה', en: 'Makemake', r: 715, dwarf: true }, vesta: { he: 'וסטה', en: 'Vesta', r: 262.7 }, pallas: { he: 'פאלאס', en: 'Pallas', r: 256 }, hygiea: { he: 'היגיאה', en: 'Hygiea', r: 217 }
  };
  let minorPromise = null;
  function loadMinor() {
    if (typeof Orbit === 'undefined' || !Orbit.minor) return Promise.resolve([]);
    return minorPromise ||= fetch('data/k/minor.json').then(r => (r.ok ? r.json() : [])).catch(() => []).then(data => {
      const list = (data.rows || []).map(row => Object.fromEntries(data.cols.map((c, i) => [c, row[i]]))); // the file is a table
      return list.map(m => {
        const known = KNOWN_MINOR[String(m.en).toLowerCase()], comet = m.kind === 'comet', el = { ...m, name: m.en };
        for (const k in el) if (el[k] == null) delete el[k]; // Orbit.minor takes a missing value, not null
        return { el, id: m.en, he: m.he || m.en, en: m.en, kindName: m.kind, r: known?.r || (m.diam && !comet ? m.diam / 2 : 0), tex: known?.tex, dwarf: m.kind === 'dwarf', known: !!known || m.kind === 'dwarf', comet, stale: !!m.stale, q: m.q, minor: true, tint: comet ? [.70, .82, .86] : [.74, .70, .66] };
      }).filter(b => b.en !== 'Pluto' && !Orbit.minor(b.el, Date.now()).err); // Pluto comes from Astronomy Engine
    });
  }
  /** Where a small body is at this moment. Orbit.minor sees it from Earth, a light-time ago, so it is asked for that much later. */
  function minorAt(el, ms) { const m = Orbit.minor(el, ms); return m.err ? [NaN, NaN, NaN] : Orbit.minor(el, ms + m.delta * AU / C_KMS * 1000).helio; }
  /** The ellipse (or the part of an open orbit within 60 AU) from the elements, as points in ecliptic axes. */
  function minorPath(el, q, n = 260) {
    const w = el.peri * DEG, o = el.node * DEG, inc = el.i * DEG, e = el.e, out = [];
    const cw = Math.cos(w), sw = Math.sin(w), co = Math.cos(o), so = Math.sin(o), ci = Math.cos(inc), si = Math.sin(inc);
    const limit = e < .995 ? Math.PI : Math.acos(clamp((q * (1 + e) / 60 - 1) / e, -1, 1));
    for (let k = 0; k <= n; k++) {
      const s = 2 * k / n - 1; let x, y;
      if (e < .995) { const a = q / (1 - e), E = Math.PI * s; x = a * (Math.cos(E) - e); y = a * Math.sqrt(1 - e * e) * Math.sin(E); }
      else { const v = limit * s, r = q * (1 + e) / (1 + e * Math.cos(v)); x = r * Math.cos(v); y = r * Math.sin(v); }
      out.push([(cw * co - sw * so * ci) * x + (-sw * co - cw * so * ci) * y, (cw * so + sw * co * ci) * x + (-sw * so + cw * co * ci) * y, sw * si * x + cw * si * y]);
    }
    return out;
  }

  const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  /** Real asteroids in the layout of the belt points: a, e, i, node, peri, mean anomaly at J2000. */
  function realBelt(list) {
    const out = [];
    for (const { el, kindName } of list) if (kindName === 'asteroid' && el.a && Number.isFinite(el.M)) out.push(el.a, el.e, el.i * DEG, el.node * DEG, el.peri * DEG, (((el.M - (el.epoch - 2451545) * .01720209895 / DEG / Math.pow(el.a, 1.5)) % 360 + 360) % 360) * DEG, 1, 0);
    return new Float32Array(out);
  }
  /** Main belt as a statistical illustration: spread like the real one, with the Kirkwood gaps, but no point is a real asteroid. */
  function beltData(n) {
    const rnd = random(20260101), out = new Float32Array(n * 8), gap = [[2.502, .035], [2.825, .022], [2.958, .014]];
    const rayleigh = s => s * Math.sqrt(-2 * Math.log(1 - rnd() * .995));
    for (let i = 0; i < n;) {
      const a = 2.1 + 1.2 * rnd(), keep = a < 2.2 ? .35 : a < 2.5 ? .75 : a < 2.83 ? 1 : a < 2.96 ? .55 : 1;
      if (rnd() > keep || gap.some(([c, w]) => Math.abs(a - c) < w)) continue;
      out.set([a, Math.min(rayleigh(.11), .32), Math.min(rayleigh(.115), .5), TAU * rnd(), TAU * rnd(), TAU * rnd(), .35 + .65 * rnd(), 0], i++ * 8);
    }
    return out;
  }

  // ================================================================== mode 1: solar system
  const SCALE = { planet: 500, sun: 25, Moon: 20, jovian: 100 };
  const RATES = [{ k: 'real', v: 1 }, { k: 'day', v: 86400 }, { k: 'month', v: 86400 * 30.4369 }, { k: 'year', v: 86400 * 365.25 }];
  const RATE_NAME = () => ({ real: tr('זמן אמת', 'Real time'), day: tr('יום', 'Day'), month: tr('חודש', 'Month'), year: tr('שנה', 'Year') });
  const T_MIN = Date.UTC(1700, 0, 1), T_MAX = Date.UTC(2300, 0, 1);

  function systemMode(S, X) {
    const cam = createCamera({ yaw: -70 * DEG, pitch: 48 * DEG, dist: 5.2, min: 1e-6, max: 900 });
    const sim = { t: X.start, rate: 0, dir: 1, run: true };
    let bodies = Object.entries(PLANETS).map(([id, p]) => ({ id, kind: 0, flat: 1, ...p })), byId = Object.fromEntries(bodies.map(b => [b.id, b]));
    let trueScale = false, focus = 'Sun', sel = null, belt = null, real = null, realData = null, sky = null, skyData = null, first = true, infoAt = 0, shown = '', frozen = false;
    const orbits = {};
    for (const b of bodies) if (b.T) orbits[b.id] = createOrbit(b.id === 'Moon' ? ms => ephemeris.Moon(time(ms)) : b.parent ? ms => ephemeris.jovian(time(ms))[b.id] : ms => ephemeris.planet(b.id, time(ms)), b.T, b.id === 'Pluto' ? 120 : 240);

    const name = b => (b.minor ? tr(b.he, b.en) : nameOf(b.id));
    /** Heliocentric positions at ms, true ones: Map id -> [AU]. */
    function positions(ms) {
      const t = time(ms), out = { Sun: [0, 0, 0] }, j = ephemeris.jovian(t);
      for (const b of bodies) {
        if (b.id === 'Sun') continue;
        if (b.minor) out[b.id] = minorAt(b.el, ms);
        else if (b.id === 'Moon') { b.rel = ephemeris.Moon(t); out.Moon = add(out.Earth, b.rel); }
        else if (b.parent) { b.rel = j[b.id]; out[b.id] = add(out.Jupiter, b.rel); }
        else out[b.id] = ephemeris.planet(b.id, t);
      }
      return out;
    }
    const spread = b => (trueScale ? 1 : b.id === 'Moon' ? SCALE.Moon : SCALE.jovian);
    const radius = b => b.r / AU * (trueScale ? 1 : b.id === 'Sun' ? SCALE.sun : SCALE.planet);
    const shownAt = (b, pos) => (b.parent ? add(pos[b.parent], b.rel, spread(b)) : pos[b.id]);
    const isNow = () => Math.abs(sim.t - Date.now()) < 6e4 && sim.run && sim.rate === 0 && sim.dir > 0;

    // ------ panel
    function build() {
      S.top.innerHTML = X.tabs + `<div class="x3-seg" role="group" aria-label="${tr('קנה מידה', 'Scale')}"><button data-scale="0">${tr('מוגדל להמחשה', 'Enlarged')}</button><button data-scale="1">${tr('קנה מידה אמיתי', 'True scale')}</button></div><p class="x3-note"></p>`;
      S.panel.innerHTML = `<div class="x3-info" hidden></div>
<div class="x3-row x3-chips" role="group" aria-label="${tr('גרמי שמיים', 'Bodies')}"></div>
<div class="x3-clock"><time></time><span class="x3-sim">${tr('הדמיה', 'Simulation')}</span><button data-act="now">${tr('חזרה לעכשיו', 'Back to now')}</button></div>
<div class="x3-row x3-time"><span class="x3-sp">${tr('מהירות', 'Speed')}</span><button data-act="run"></button><button data-act="back" aria-pressed="false">${tr('לאחור', 'Back')}</button>${RATES.map((r, i) => `<button data-rate="${i}">${RATE_NAME()[r.k]}</button>`).join('')}</div>`;
      chips(); refresh();
    }
    function chips() {
      const el = S.$('.x3-chips'); if (!el) return;
      const list = [...bodies.filter(b => !b.parent), ...bodies.filter(b => b.parent)];
      el.innerHTML = `<button data-wide="2.3">${tr('עד מאדים', 'Inner planets')}</button><button data-wide="46">${tr('כל המערכת', 'Whole system')}</button>` + list.map(b => `<button data-id="${esc(b.id)}">${esc(name(b))}</button>`).join('');
      mark(); if (sel) reveal(false);
    }
    const reveal = smooth => S.root.querySelector(`.x3-chips [data-id="${CSS.escape(sel)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: smooth ? 'smooth' : 'auto' });
    const mark = () => S.root.querySelectorAll('[data-id]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === sel));
    function refresh() {
      S.root.querySelectorAll('[data-scale]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.scale === '1') === trueScale));
      const beltNote = realData ? tr(` בחגורת האסטרואידים רק ${realData.length / 8} הנקודות הבהירות אמיתיות, השאר המחשה.`, ` In the asteroid belt the ${realData.length / 8} brighter dots are real, the rest are a statistical illustration.`)
        : tr(' חגורת האסטרואידים היא המחשה סטטיסטית.', ' The asteroid belt is a statistical illustration.');
      S.$('.x3-note').textContent = (trueScale
        ? tr('גדלים ומרחקים אמיתיים. מרחוק כוכב לכת קטן מנקודה, ולכן מסומן בנקודה ובשם.', 'Sizes and distances are true. From afar a planet is smaller than a dot, so a dot and a name mark it.')
        : tr(`המרחקים מהשמש אמיתיים. מוגדלים: כוכבי הלכת פי ${SCALE.planet}, השמש פי ${SCALE.sun}, מסלול הירח פי ${SCALE.Moon}, מסלולי ירחי צדק פי ${SCALE.jovian}.`, `Distances from the Sun are true. Planets are enlarged ×${SCALE.planet}, the Sun ×${SCALE.sun}, the Moon's orbit ×${SCALE.Moon}, the orbits of Jupiter's moons ×${SCALE.jovian}.`)) + beltNote;
      const run = S.$('[data-act=run]'); run.innerHTML = icon(sim.run ? 'pause' : 'play'); run.setAttribute('aria-label', sim.run ? tr('עצירה', 'Stop') : tr('הפעלה', 'Run'));
      S.$('[data-act=back]').setAttribute('aria-pressed', sim.dir < 0);
      S.root.querySelectorAll('[data-rate]').forEach(b => { b.setAttribute('aria-pressed', +b.dataset.rate === sim.rate); b.setAttribute('aria-label', b.dataset.rate === '0' ? RATE_NAME().real : tr(b.textContent + ' בכל שנייה', b.textContent + ' per second')); });
      mark(); infoAt = 0; S.invalidate();
    }
    function clock() {
      const d = new Date(sim.t), full = sim.rate < 2 || !sim.run, loc = english() ? 'en-GB' : 'he-IL';
      const text = d.toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric' }) + (full ? ', ' + d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }) : '');
      if (text !== shown) S.$('.x3-clock time').textContent = shown = text;
      S.$('.x3-clock').classList.toggle('off', !isNow());
    }
    /** Numbers of the selected body, twice a second at most. Speed comes from positions ten minutes apart. */
    function info(now, pos) {
      const box = S.$('.x3-info'), b = byId[sel]; box.hidden = !b; S.root.classList.toggle('has-info', !!b); if (!b || now - infoAt < 400) return; infoAt = now;
      const p = pos[b.id], sun = len(p), earth = len(sub(p, pos.Earth)), h = 3e5, p0 = positions(sim.t - h), p1 = positions(sim.t + h); positions(sim.t);
      const v = (q0, q1) => len(sub(q1, q0)) * AU / (2 * h / 1000), ref = b.parent, speed = b.id === 'Sun' ? null : ref ? v(sub(p0[b.id], p0[ref]), sub(p1[b.id], p1[ref])) : v(p0[b.id], p1[b.id]);
      const row = (label, d) => `<tr><th scope="row">${label}</th><td>${bdi(au(d))}</td><td>${bdi(km(d * AU))}</td><td>${bdi(lightTime(d))}</td></tr>`;
      const facts = []; if (b.r) facts.push(`${tr('קוטר', 'Diameter')} ${bdi(km(2 * b.r))}`); if (speed != null) facts.push(`${ref ? tr('מהירות סביב ', 'Speed around ') + esc(nameOf(ref)) : tr('מהירות סביב השמש', 'Speed around the Sun')} ${bdi(num(speed, speed < 10 ? 2 : 1) + tr(' ק"מ בשנייה', ' km/s'))}`);
      if (b.minor && !b.tex) facts.push(b.comet ? tr('הגרעין קטן מכדי להיראות ולכן מסומן בנקודה', 'The nucleus is too small to show, a dot marks it') : tr('פני השטח לא מופו', 'Its surface has not been mapped'));
      if (b.id === 'Venus') facts.push(tr('המפה היא של הקרקע, ממכ"ם; בעין רואים רק עננים', 'The map shows the ground, from radar; the eye sees only cloud'));
      if (frozen && sim.run) facts.push(tr('במהירות הזו הסיבוב העצמי מוקפא', 'At this speed the spin is frozen'));
      const html = `<h2>${esc(name(b))}</h2><button class="x3-x" data-act="clear" aria-label="${tr('ביטול הבחירה', 'Clear selection')}">${icon('close')}</button>
<table><thead><tr><th>${tr('מרחק', 'Distance')}</th><th>${tr('יח׳ אסט׳', 'AU')}</th><th>${tr('ק"מ', 'km')}</th><th>${tr('זמן אור', 'Light time')}</th></tr></thead><tbody>${b.id === 'Sun' ? '' : row(tr('מהשמש', 'From the Sun'), sun)}${b.id === 'Earth' ? '' : row(tr('מהארץ', 'From Earth'), earth)}</tbody></table>
<p>${facts.join(' · ')}</p>${b.id === 'Earth' ? '' : `<button class="x3-main" data-act="pick">${tr('מבט מהארץ', 'View from Earth')}</button>`}`;
      // Buttons stay in place while the numbers change, so a tap is never lost.
      if (box.dataset.id !== b.id + LANGKEY() + frozen) { box.innerHTML = html; box.dataset.id = b.id + LANGKEY() + frozen; }
      else { const t = document.createElement('template'); t.innerHTML = html; box.querySelector('table').replaceWith(t.content.querySelector('table')); box.querySelector('p').replaceWith(t.content.querySelector('p')); }
    }
    const LANGKEY = () => (english() ? ':en:' : ':he:');

    // ------ focus
    function focusOn(id, dist) {
      const b = byId[id]; if (!b) return; const pos = positions(sim.t), old = cam.target, at = shownAt(b, pos), r = radius(b) || 2e-4;
      const wide = dist || (id === 'Sun' ? (trueScale ? r * 9 : r * 14) : r ? Math.max(r * (id === 'Saturn' ? 11 : 6.5), b.comet ? .25 : 0) : .25);
      focus = id; cam.min = b.comet || !b.r ? .01 : r * 1.35;
      const to = { dist: wide, from: sub(old, at) };
      if (!dist && id !== 'Sun') { to.yaw = Math.atan2(-at[1], -at[0]) + 42 * DEG; to.pitch = 14 * DEG; } else if (dist) to.pitch = (dist > 10 ? 55 : 48) * DEG;
      cam.target = at; cam.go(to, performance.now()); S.invalidate();
    }
    function select(id) { sel = id && byId[id] ? id : null; infoAt = 0; S.$('.x3-info').hidden = !sel; mark(); if (sel) { focusOn(sel); reveal(!calm()); } }

    // ------ drawing
    let lastPos = null, screen = {};
    function draw(dt, now) {
      if (sim.run) { if (sim.rate === 0 && sim.dir > 0 && Math.abs(sim.t - Date.now()) < 2000) sim.t = Date.now(); else sim.t += dt * RATES[sim.rate].v * sim.dir; }
      if (sim.t < T_MIN || sim.t > T_MAX) { sim.t = clamp(sim.t, T_MIN, T_MAX); sim.run = false; refresh(); }
      const pos = lastPos = positions(sim.t), t = sim.t, fast = sim.run && sim.rate >= 2, R = S.r, k = S.ratio;
      if (fast !== frozen) { frozen = fast; }
      const gliding = cam.step(now), fb = byId[focus]; cam.target = add(shownAt(fb, pos), cam.offset);
      const near = clamp((cam.dist - (radius(fb) || 0)) * .02, 1e-8, .02);
      R.begin(cam.view(S, near, 3000));
      if (sky) R.drawCloud(sky, [0, 0, 0], k);
      if (!belt) belt = R.cloud(beltData(2600));
      const wide = cam.dist; if (wide > .3) R.drawBelt(belt, (t - 946728e6) / DAY, 1.1 * k, realData ? .36 * clamp((wide - .3) / 1.5, 0, 1) : .5 * clamp((wide - .3) / 1.5, 0, 1));
      if (realData) { real ||= R.cloud(realData); if (wide > .3) R.drawBelt(real, (t - 946728e6) / DAY, 2.1 * k, .95); }

      // orbits
      if (first) { first = false; for (const b of bodies) if (orbits[b.id]) orbits[b.id].build(t); }
      else { let budget = 2; for (const b of bodies) if (orbits[b.id] && budget && orbits[b.id].stale(t)) { orbits[b.id].build(t); budget--; } }
      screen = {};
      const drawn = [], place = {};
      for (const b of bodies) { const at = place[b.id] = shownAt(b, pos), c = cam.cam(at), rr = radius(b); drawn.push({ b, at, c, d: len(c), px: c[2] > 0 ? rr * cam.f / c[2] : 0, r: rr }); }
      const parentPx = {}; for (const q of drawn) parentPx[q.b.id] = q;
      const hidden = q => { if (!q.b.parent) return false; const p = parentPx[q.b.parent]; if (p.c[2] <= 0) return false; return len(q.b.rel) * spread(q.b) * cam.f / p.c[2] < Math.max(p.px * 1.15, 14) && sel !== q.b.id; };
      for (const q of drawn) {
        const b = q.b, own = b.id === sel, col = b.tint; if (b.id === 'Sun' || hidden(q)) continue;
        if (orbits[b.id]) {
          const o = orbits[b.id], c0 = o.at(t), rel = b.parent ? b.rel : pos[b.id], fix = sub(rel, c0), scale = b.parent ? spread(b) : 1, base = b.parent ? place[b.parent] : null, a = own ? .95 : b.parent ? .5 : .62;
          for (const s of NEAR) { let p = s ? add(o.at(t + s * o.period / 2), fix, 1 - Math.abs(s)) : rel; if (base) p = add(base, p, scale); const behind = s * sim.dir <= 0; R.lineTo(cam.cam(p), col, a * (behind ? 1 - .72 * Math.abs(s) : .28), (own ? 1.6 : 1.15) * k); }
          R.lineEnd();
        } else if (b.minor && (b.known || own)) { b.path ||= minorPath(b.el, b.q); for (const p of b.path) R.lineTo(cam.cam(p), col, own ? .7 : .22, (own ? 1.4 : 1) * k); R.lineEnd(); }
      }

      // bodies, far ones first
      drawn.sort((p, q) => q.d - p.d);
      for (const q of drawn) {
        const { b, c } = q; if (c[2] <= 0 && q.d > q.r * 3) continue; if (hidden(q)) continue;
        const dotSize = b.comet ? 3 : b.minor && !b.dwarf ? 3 : b.parent ? 3.4 : b.id === 'Sun' ? 6 : 4.6;
        if ((b.id === 'Sun' || b.r) && q.px * 2 >= dotSize) {
          if (!b.ax || !fast) b.ax = b.tex && b.minor ? null : b.minor ? null : bodyAxes(b.id, t, b.parent && b.id !== 'Moon' ? unit(mul(b.rel, -1)) : null);
          const axes = b.ax || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], air = b.id === 'Earth' ? [0, 0, 0, 1] : null;
          R.body({ c, r: q.r, ext: b.kind === 3 ? 2.34 : air ? 1.04 : 1.02, B: axes.map(cam.dir), L: cam.dir(unit(mul(pos[b.id], -1))), flat: b.flat, kind: b.kind, tex: b.tex, tex2: b.tex2, tint: b.tint, amb: b.id === 'Sun' ? 0 : clamp((9 - q.px) / 12, 0, .5), earth: air, texSize: b.id === 'Earth' && q.px * k > 260 ? 4096 : b.id === 'Moon' ? 2048 : 1024 });
        }
        if (q.px * 2 < dotSize) R.point(c, dotSize * k, b.tint);
        if (c[2] > 0) {
          const x = S.cx + c[0] / c[2] * cam.f, y = S.cy - c[1] / c[2] * cam.f, r = Math.max(q.px, dotSize / 2);
          // behind a nearer, larger body?
          const cover = drawn.some(p => p !== q && p.d < q.d && p.px > 4 && Math.hypot(x - (S.cx + p.c[0] / p.c[2] * cam.f), y - (S.cy - p.c[1] / p.c[2] * cam.f)) < p.px - 1);
          if (cover) continue;
          screen[b.id] = { x, y, r };
          const big = r > 60, pri = b.id === sel ? 0 : b.id === 'Sun' ? 1 : b.id === 'Earth' ? 2 : b.dwarf ? 6 : b.minor ? 8 : b.parent ? 5 : 3;
          if (!(big && b.id === focus)) { S.labels.block(x, y, r); S.labels.add({ x, y, r: b.kind === 3 && r > 4 ? r * 2.33 : r, text: name(b), id: b.id, pri, colour: b.id === sel ? ACC : b.minor || b.parent ? DIM : INK, weight: b.id === sel ? 600 : 400, size: b.minor || b.parent ? 13 : 14 }); }
          if (b.id === sel && r < 16) S.ring(x, y, r + 5);
        }
      }
      R.flush();
      clock(); info(now, pos);
      return gliding || (sim.run && sim.rate > 0) ? true : sim.run ? 500 : false;
    }

    function useSky() { if (skyData && S.r) sky = S.r.cloud(skyData); }
    loadStars().then(list => {
      if (S.closed) return; const v = [];
      for (const s of list) { if (s[3] > 5.4) break; const d = toEcl(sphere(s[1] * DEG, s[2] * DEG)), c = starColour(s[4]), b = clamp(1.05 - s[3] * .15, .16, 1); v.push(d[0], d[1], d[2], clamp(2.6 - s[3] * .36, .8, 3.2), c[0], c[1], c[2], b * .8); }
      skyData = new Float32Array(v); useSky(); S.invalidate();
    }).catch(() => { });
    loadMinor().then(list => {
      if (S.closed || !list.length) return;
      // The comets nearest the Sun at the chosen time, and Halley. Elements of long gone apparitions are not used.
      const comets = list.filter(b => b.comet && !b.stale).map(b => [len(minorAt(b.el, sim.t)), b]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
      const pick = [...list.filter(b => b.known && !b.stale), ...new Set([...comets.slice(0, 8), ...comets.filter(b => /Halley/.test(b.en))])];
      realData = realBelt(list);
      for (const b of pick) if (!byId[b.id]) { b.kind = 1; b.flat = 1; bodies.push(b); byId[b.id] = b; }
      if (X.mode() === 'system') { chips(); refresh(); const f = X.takeFocus(byId); if (f) select(f); } S.invalidate();
    });

    return {
      enter() { build(); clock(); const f = X.takeFocus(byId); if (f) { cam.target = [0, 0, 0]; select(f); } else if (sel) select(sel); },
      draw, lost() { belt = real = sky = null; useSky(); },
      drag: (dx, dy) => cam.drag(dx, dy), zoom: f => cam.zoom(f),
      tap(x, y) {
        const l = S.labels.at(x, y); let best = l && l.id, d = 26;
        if (!best) for (const [id, q] of Object.entries(screen)) { const e = Math.hypot(q.x - x, q.y - y) - q.r; if (e < d || (e <= 0 && !best)) { d = Math.max(e, 0); best = id; } }
        if (best) { if (best === sel && focus === best) focusOn(best); else select(best); }
      },
      click(b) {
        const d = b.dataset;
        if (d.scale) { trueScale = d.scale === '1'; refresh(); if (sel) focusOn(sel); else cam.min = radius(byId[focus]) * 1.35; }
        else if (d.id) select(d.id); else if (d.wide) { select(null); focusOn('Sun', +d.wide * 2.1); }
        else if (d.rate) { sim.rate = +d.rate; sim.run = true; refresh(); }
        else if (d.act === 'run') { sim.run = !sim.run; refresh(); }
        else if (d.act === 'back') { sim.dir = -sim.dir; sim.run = true; refresh(); }
        else if (d.act === 'now') { Object.assign(sim, { t: Date.now(), rate: 0, dir: 1, run: true }); refresh(); }
        else if (d.act === 'clear') { const at = focus; select(null); cam.move = null; focus = at; S.invalidate(); }
        else if (d.act === 'pick') X.pick(sel, sim.t);
      },
      test: { sim, cam, get positions() { return lastPos; }, get screen() { return screen; }, select, setTime(ms) { sim.t = ms; sim.run = false; refresh(); }, get trueScale() { return trueScale; }, get bodies() { return bodies; }, orbits }
    };
  }

  // ================================================================== mode 2: sizes
  // Stellar radii in solar radii, with the spread between published values:
  //   Sirius A    1.711 +- 0.013  Kervella et al. 2003, A&A 408, 681
  //   Vega        2.726 at the equator, 2.418 at the poles (it spins fast)  Monnier et al. 2012, ApJ 761, L3
  //   Arcturus    25.4 +- 0.2     Ramirez & Allende Prieto 2011, ApJ 743, 135; 27.9 +- 3.4 Kallinger et al. 2010, A&A 509, A77
  //   Aldebaran   45.1 +- 0.1     (interferometric); 44.2 +- 0.9 from Richichi & Roccatagliata 2005, A&A 433, 305
  //   Rigel       74.1 +6.1 -7.3  Baines et al. 2018, AJ 155, 30; 78.9 +- 7.4 Moravveji et al. 2012, ApJ 747, 108
  //   Antares     680             Ohnaka et al. 2013, A&A 555, A24; varies by about 19 % (Pecaut et al. 2012, ApJ 746, 154)
  //   Betelgeuse  764 +116 -62    Joyce et al. 2020, ApJ 902, 63
  // Colours follow B-V from the catalogue; no star but the Sun has a surface map to draw.
  const SUNS = [
    { id: 'Sirius', he: 'סיריוס A', en: 'Sirius A', R: 1.711, lo: 1.698, hi: 1.724, bv: .009 },
    { id: 'Vega', he: 'וגה', en: 'Vega', R: 2.726, flat: .887, bv: 0, lo: 2.418, hi: 2.726, polar: true },
    { id: 'Arcturus', he: 'ארקטורוס', en: 'Arcturus', R: 25.4, lo: 25.2, hi: 31.3, bv: 1.239 },
    { id: 'Aldebaran', he: 'אלדברן', en: 'Aldebaran', R: 45.1, lo: 43.3, hi: 45.2, bv: 1.538 },
    { id: 'Rigel', he: 'ריגל', en: 'Rigel', R: 74.1, lo: 66.8, hi: 86.3, bv: -.03 },
    { id: 'Antares', he: 'אנטארס', en: 'Antares', R: 680, lo: 550, hi: 810, bv: 1.865 },
    { id: 'Betelgeuse', he: 'ביטלג׳וז', en: 'Betelgeuse', R: 764, lo: 702, hi: 880, bv: 1.5 }
  ];
  function sizesMode(S, X) {
    const all = [...['Moon', 'Mercury', 'Mars', 'Venus', 'Earth', 'Neptune', 'Uranus', 'Saturn', 'Jupiter', 'Sun'].map(id => ({ id, r: PLANETS[id].r, ...PLANETS[id], name: () => nameOf(id) })),
      ...SUNS.map(s => ({ ...s, star: true, r: s.R * R_SUN, kind: 2, tint: starColour(s.bv), name: () => tr(s.he, s.en) }))];
    const chosen = new Set(['Moon', 'Earth', 'Jupiter', 'Sun', 'Sirius', 'Aldebaran', 'Betelgeuse']);
    let list = [], cur = 'Earth', view = { x: 0, y: 0, s: 1 }, move = null, spots = [], ready = false;
    const fit = b => .30 * Math.min(S.free.x1 - S.free.x0, S.free.y1 - S.free.y0) / b.r / (b.kind === 3 ? 1.7 : 1);

    function arrange() { // small to large, left to right; the gap depends on the smaller neighbour
      list = all.filter(b => chosen.has(b.id)).sort((a, b) => a.r - b.r); let x = 0;
      list.forEach((b, i) => { const p = list[i - 1], w = q => q.r * (q.kind === 3 ? 2.33 : 1); if (p) x += w(p) + w(b) + .45 * p.r; b.x = x; });
      if (!list.some(b => b.id === cur)) cur = list[Math.min(1, list.length - 1)].id;
    }
    const get = id => list.find(b => b.id === id);
    function go(id, quick) {
      const b = get(id) || list[0]; cur = b.id; const to = { x: b.x, y: 0, s: fit(b) };
      if (quick || calm()) { view = to; move = null; } else move = { from: { ...view }, to, t: performance.now(), ms: 900 + 260 * Math.min(4, Math.abs(Math.log10(to.s / view.s))) };
      info(); S.invalidate();
    }
    function build() {
      S.top.innerHTML = X.tabs + `<p class="x3-note">${tr('כל הגדלים באותו קנה מידה, המרחקים לא. הצבע של כל כוכב לפי האור שלו; תמונה של פני השטח יש רק לשמש. הקשה על שם מוסיפה אותו, הקשה נוספת מסירה.', 'All sizes share one scale, distances do not. Each star has the colour of its light; only the Sun has a picture of its surface. Tap a name to add it, tap again to remove.')}</p>`;
      S.panel.innerHTML = `<div class="x3-info x3-size"></div><div class="x3-row x3-two"><button data-step="-1">${tr('הקטן יותר', 'Smaller')}</button><button data-step="1">${tr('הגדול יותר', 'Larger')}</button></div>
<div class="x3-row x3-chips" role="group" aria-label="${tr('מה להשוות', 'What to compare')}">${all.map(b => `<button data-id="${b.id}" aria-pressed="${chosen.has(b.id)}">${esc(b.name())}</button>`).join('')}</div>`;
    }
    const times = x => (x >= 100 ? num(x) : x >= 10 ? num(x, 1) : num(x, 2));
    function info() {
      const el = S.$('.x3-size'), b = get(cur), i = list.indexOf(b), p = list[i - 1]; if (!el) return;
      const f = [`${tr('קוטר', 'Diameter')} ${bdi(km(2 * b.r))}`];
      if (b.star) f.push(tr(`פי ${bdi(times(b.R))} מהשמש`, `${bdi(times(b.R))} × the Sun`)); else if (b.id !== 'Earth') f.push(tr(`פי ${bdi(times(b.r / PLANETS.Earth.r))} מהארץ`, `${bdi(times(b.r / PLANETS.Earth.r))} × Earth`));
      if (p) f.push(tr(`פי ${bdi(times(b.r / p.r))} מ${esc(p.name())}`, `${bdi(times(b.r / p.r))} × ${esc(p.name())}`));
      const range = !b.star ? '' : b.polar ? tr(`מסתובב מהר ולכן פחוס: הרדיוס ${bdi('2.42')} בקטבים ו-${bdi('2.73')} בקו המשווה, ביחס לשמש.`, 'Spins fast and is flattened: radius 2.42 at the poles and 2.73 at the equator, in solar radii.')
        : tr(`הרדיוס שפורסם: בין ${bdi(num(b.lo, b.R < 10 ? 2 : 0))} ל-${bdi(num(b.hi, b.R < 10 ? 2 : 0))} רדיוסי שמש${b.R > 500 ? '. לכוכב כזה אין שפה חדה.' : '.'}`, `Published radius: ${num(b.lo, b.R < 10 ? 2 : 0)} to ${num(b.hi, b.R < 10 ? 2 : 0)} solar radii${b.R > 500 ? '. A star like this has no sharp edge.' : '.'}`);
      el.innerHTML = `<h2>${esc(b.name())}</h2><p>${f.join(' · ')}</p>${range ? `<p>${range}</p>` : ''}`;
      S.$('[data-step="-1"]').disabled = i <= 0; S.$('[data-step="1"]').disabled = i >= list.length - 1;
    }
    function draw(dt, now) {
      if (!ready) { ready = true; arrange(); go(cur, true); }
      if (move) {
        const x = clamp((now - move.t) / move.ms, 0, 1), e = ease(x), { from: a, to: b } = move, s = Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * e);
        const g = Math.abs(b.s / a.s - 1) < .01 ? e : (1 / s - 1 / a.s) / (1 / b.s - 1 / a.s); view = { s, x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g }; if (x >= 1) { view = { ...move.to }; move = null; }
      }
      const R = S.r, k = S.ratio, f = view.s; spots = [];
      R.begin(S.frameState({ f: f * k, near: .5, far: 2, ortho: true, M: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], eye: [0, 0, 0] }));
      const tilt = 20 * DEG, L = unit([-.55, .38, -.78]);
      for (const b of list) {
        const x = S.cx + (b.x - view.x) * f, y = S.cy + view.y * f, r = b.r * f, w = r * (b.kind === 3 ? 2.33 : 1);
        if (x + w < S.free.x0 - 2 || x - w > S.free.x1 + 2) continue;
        if (r < .8) R.point([b.x - view.x, -view.y, 1], 2.4 * k, b.tint); else {
          const N = [0, Math.cos(tilt), -Math.sin(tilt)], P = [0, -Math.sin(tilt), -Math.cos(tilt)], E = [1, 0, 0], turn = (b.id === 'Earth' ? -20 : 0) * DEG;
          const B = [add(mul(P, Math.cos(turn)), E, Math.sin(turn)), add(mul(E, Math.cos(turn)), P, -Math.sin(turn)), N];
          R.body({ c: [b.x - view.x, -view.y, 1], r: b.r, ext: b.kind === 3 ? 2.34 : 1.02, B, L, flat: b.flat, kind: b.kind || 0, tex: b.tex, tex2: b.tex2, tint: b.tint, earth: [0, 0, 0, 0], texSize: 1024 });
        }
        const seenX = clamp(x, Math.max(S.free.x0, x - w), Math.min(S.free.x1, x + w)); spots.push({ id: b.id, x, y, r: Math.max(r, 12) });
        const on = b.id === cur, tall = r > (S.free.y1 - S.free.y0) * .42 || x + w * .3 > S.free.x1;
        if (r > 2 || on) {
          if (tall && !on) { // only its edge is in view: the name goes on the visible part
            const x0 = Math.max(S.free.x0, x - Math.sqrt(Math.max(0, r * r - 30 * 30))) + 10, room = S.free.x1 - x0; if (room > 60) S.labels.add({ x: x0 - 7, y: S.cy, r: 0, only: 'r', text: b.name(), id: b.id, pri: 3 });
          } else { S.labels.block(x, y, r * .97); S.labels.add({ x: seenX, y, r: Math.max(r * (b.flat || 1), r * .97), only: 'bt', text: b.name(), id: b.id, pri: on ? 0 : 5 - Math.min(3, r / 40), colour: on ? ACC : INK, weight: on ? 600 : 400, size: 14 }); }
        }
      }
      R.flush(); return !!move;
    }
    return {
      enter() { build(); ready = false; const f = X.takeFocus(Object.fromEntries(all.map(b => [b.id, b]))); if (f) { chosen.add(f); cur = f; build(); } arrange(); info(); },
      draw, lost() { }, resize() { if (list.length && !move) { const b = get(cur); view = { x: b.x, y: 0, s: fit(b) }; } },
      drag(dx, dy) { move = null; view.x = clamp(view.x - dx / view.s, 0, list[list.length - 1].x); view.y = clamp(view.y + dy / view.s, -list[list.length - 1].r, list[list.length - 1].r); },
      zoom(k) { move = null; view.s = clamp(view.s / k, fit(list[list.length - 1]) * .3, fit(list[0]) * 8); },
      zoomStep(k) { const to = { ...view, s: clamp(view.s / k, fit(list[list.length - 1]) * .3, fit(list[0]) * 8) }; if (calm()) view = to; else move = { from: { ...view }, to, t: performance.now(), ms: 300 }; },
      tap(x, y) { const l = S.labels.at(x, y), h = l ? l.id : (spots.filter(q => Math.hypot(q.x - x, q.y - y) < q.r + 6).sort((a, b) => a.r - b.r)[0] || {}).id; if (h) go(h); },
      click(b) {
        const d = b.dataset;
        if (d.step) { const i = list.findIndex(q => q.id === cur) + +d.step; if (list[i]) go(list[i].id); }
        else if (d.id) {
          if (chosen.has(d.id)) { if (d.id !== cur) { go(d.id); return; } if (chosen.size <= 2) return; chosen.delete(d.id); } else { chosen.add(d.id); cur = d.id; }
          const old = view, was = list.map(q => [q.id, q.x]); arrange(); const a = was.find(([id]) => get(id)); if (a) { const near = was.filter(([id]) => get(id)).sort((p, q) => Math.abs(p[1] - old.x) - Math.abs(q[1] - old.x))[0]; view = { ...old, x: get(near[0]).x + old.x - near[1] }; }
          b.setAttribute('aria-pressed', chosen.has(d.id)); go(cur);
        }
      },
      test: { go, get list() { return list; }, get view() { return view; }, chosen }
    };
  }

  // ================================================================== mode 3: the nearest stars
  // Red and brown dwarfs too faint for data/stars.json, within 5 parsecs (16.3 light years).
  // [Hebrew, English, right ascension, declination (degrees, J2000), parsecs, magnitude, B-V, spectral type, HIP]
  // Source: AT-HYG 3.2 (David Nash, CC BY-SA 4.0), distances mostly from Gaia DR3. Not in that catalogue and added by
  // hand: Luhman 16 (Bedin et al. 2024 parallax 501.0 mas), WISE 0855-0714 (Kirkpatrick et al. 2021, 439.0 mas),
  // Teegarden's Star, SCR 1845-6357 and DENIS 1048-3956 (Gaia DR3 parallaxes 261.0, 249.7 and 247.2 mas).
  const FAINT = [
    ["פרוקסימה קנטאורי","Proxima Centauri",217.44,-62.679,1.302,11.01,1.807,"M5Ve",70890],
    ["כוכב ברנרד","Barnard's Star",269.452,4.693,1.828,9.54,1.57,"sdM4",87937],
    ["לוהמן 16","Luhman 16",162.329,-53.319,1.996,null,2.2,"L8+T1",0],
    ["WISE 0855−0714","WISE 0855−0714",133.795,-7.245,2.278,null,2.2,"Y4",0],
    ["וולף 359","Wolf 359",164.122,7.015,2.409,13.45,2.0,"",0],
    ["לאלאנד 21185","Lalande 21185",165.834,35.97,2.546,7.49,1.502,"M2V",54035],
    ["לויטן 726-8 (UV בלווייתן)","Luyten 726-8 (UV Ceti)",24.753,-17.95,2.72,12.57,1.85,"",0],
    ["רוס 154","Ross 154",282.456,-23.836,2.976,10.37,1.51,"M3.5Ve",92403],
    ["רוס 248","Ross 248",355.476,44.175,3.16,12.29,1.9,"",0],
    ["לאקאי 9352","Lacaille 9352",346.463,-35.853,3.288,7.35,1.483,"M2/M3V",114046],
    ["רוס 128","Ross 128",176.935,0.805,3.375,11.12,1.746,"M4.5V",57548],
    ["EZ בדלי","EZ Aquarii",339.638,-15.303,3.406,12.66,1.98,"",0],
    ["סטרובה 2398 A","Struve 2398 A",280.698,59.63,3.523,8.94,1.504,"K5",91768],
    ["סטרובה 2398 B","Struve 2398 B",280.699,59.627,3.523,9.7,1.561,"K5",91772],
    ["גרומברידג׳ 34","Groombridge 34",4.595,44.023,3.562,8.09,1.56,"M1V",1475],
    ["GJ 1111","GJ 1111",127.459,26.779,3.581,14.81,2.06,"",0],
    ["GJ 1061","GJ 1061",53.996,-44.512,3.674,13.03,1.9,"",0],
    ["Gl 54.1","Gl 54.1",18.125,-17.001,3.717,12.1,1.85,"M5.5Ve",5643],
    ["כוכב לויטן","Luyten's Star",111.852,5.226,3.786,9.84,1.573,"M5",36208],
    ["כוכב טיגארדן","Teegarden's Star",43.254,16.881,3.832,15.14,2.0,"M6.5V",0],
    ["כוכב קפטיין","Kapteyn's Star",77.919,-45.019,3.934,8.86,1.543,"M0V",24186],
    ["לאקאי 8760","Lacaille 8760",319.316,-38.867,3.97,6.69,1.397,"M1/M2V",105090],
    ["קרוגר 60","Kruger 60",337.0,57.696,4.001,9.59,1.613,"M2V",110893],
    ["SCR 1845−6357","SCR 1845−6357",281.272,-63.963,4.005,17.39,2.1,"M8.5V",0],
    ["DENIS 1048−3956","DENIS 1048−3956",162.061,-39.935,4.045,17.39,2.1,"M8.5V",0],
    ["רוס 614","Ross 614",97.346,-2.812,4.127,11.12,1.69,"M4.5Ve",30920],
    ["וולף 1061","Wolf 1061",247.575,-12.663,4.308,10.1,1.604,"M4",80824],
    ["כוכב ואן מאנן","Van Maanen's Star",12.288,5.395,4.314,12.37,0.554,"DG",3829],
    ["Gl 473A","Gl 473A",188.322,9.021,4.327,13.04,1.83,"",0],
    ["Gl 1","Gl 1",1.352,-37.357,4.346,8.56,1.462,"M2V",439],
    ["Gl 83.1","Gl 83.1",30.053,13.053,4.47,12.28,1.8,"",0],
    ["Gl 687","Gl 687",264.108,68.339,4.55,9.15,1.505,"M3.5Vvar",86162],
    ["Gl 674","Gl 674",262.166,-46.895,4.553,9.38,1.553,"K5",85523],
    ["GJ 3622","GJ 3622",162.052,-11.337,4.559,15.6,2.1,"",0],
    ["Gl 440","Gl 440",176.429,-64.842,4.637,11.5,0.196,"DC:",57367],
    ["Gl 876","Gl 876",343.32,-14.264,4.672,10.16,1.597,"M5",113020],
    ["GJ 1245A","GJ 1245A",298.473,44.415,4.692,13.41,1.9,"",0],
    ["GJ 3618","GJ 3618",161.136,-61.194,4.832,13.92,1.82,"",0],
    ["GJ 1002","GJ 1002",1.682,-7.539,4.846,13.75,1.98,"",0],
    ["Gl 380","Gl 380",152.842,49.454,4.871,6.6,1.326,"K8V",49908],
    ["Gl 412A","Gl 412A",166.369,43.527,4.905,8.82,1.491,"M2Vvar",54211],
    ["AD באריה","AD Leonis",154.901,19.87,4.965,9.64,1.786,"M4,5V",0],
    ["Gl 832","Gl 832",323.392,-49.009,4.967,8.66,1.521,"M1V",106440],
    ["GJ 1005A","GJ 1005A",3.867,-16.134,4.987,11.49,1.75,"M:",1242]
  ];
  const NEIGHBOUR_LY = 25;
  const HE_NAME = { Ran: 'ראן', Alsafi: 'אלסאפי', Guniibuu: 'גוניבו', Keid: 'קייד' };
  const iso = s => '\u2066' + s + '\u2069'; // Latin designations keep their order inside Hebrew text

  function starsMode(S, X) {
    const cam = createCamera({ yaw: -60 * DEG, pitch: 28 * DEG, dist: 72, min: 3, max: 400 });
    let stars = [], sky = null, skyData = null, sel = null, spots = [], failed = false;
    const Q = v => [v[0], v[1], v[2]]; // J2000 equatorial axes: the rings lie in the plane of the Earth's equator
    function prepare(list) {
      const raw = [], v = [];
      for (const s of list) {
        const [hip, ra, dec, mag, bv, pc, sp, bay, flam, con, proper] = s, place = typeof CON !== 'undefined' && CON[con] && CON[con][0];
        if (pc && pc * LY_PER_PC <= NEIGHBOUR_LY) {
          const known = proper && typeof STAR !== 'undefined' && STAR[proper], g = { Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω' }[String(bay).slice(0, 3).replace('-', '')];
          const des = (g ? g + (String(bay).split('-')[1] || '') : flam) + ' ' + con, plain = (g || flam) ? des : 'HIP ' + hip;
          raw.push({ id: 'HIP' + hip, he: (known && known[0]) || HE_NAME[proper] || (place && (g || flam) ? iso(g ? g + (String(bay).split('-')[1] || '') : flam) + ' ב' + place : iso(proper || plain)), en: proper || plain, ra, dec, pc, mag, bv, sp, named: !!proper });
        }
        if (mag <= 5) { const d = sphere(ra * DEG, dec * DEG), c = starColour(bv); v.push(...d, clamp(2 - mag * .3, .7, 2.6), ...c, .28); }
      }
      for (const [he, en, ra, dec, pc, mag, bv, sp, hip] of FAINT) raw.push({ id: hip ? 'HIP' + hip : en, he: he === en ? iso(he) : he, en, ra, dec, pc, mag, bv, sp, faint: true, named: !/^(GJ|Gl|HIP|SCR|DENIS|WISE)/.test(en) });
      // members of one system sit closer than a tenth of a light year: one dot, one name
      raw.sort((a, b) => a.pc - b.pc || (a.mag ?? 99) - (b.mag ?? 99)); stars = [];
      for (const s of raw.sort((a, b) => (a.mag ?? 99) - (b.mag ?? 99))) {
        s.ly = s.pc * LY_PER_PC; s.v = sphere(s.ra * DEG, s.dec * DEG, s.ly); s.col = starColour(s.bv);
        const host = stars.find(q => len(sub(q.v, s.v)) < .1); if (host) (host.more ||= []).push(s); else stars.push(s);
      }
      stars.sort((a, b) => a.ly - b.ly); skyData = new Float32Array(v); if (S.r) sky = S.r.cloud(skyData);
    }
    loadStars().then(l => { if (S.closed) return; prepare(l); if (X.mode() === 'stars') { build(); const f = X.takeFocus(null); if (f) { const s = stars.find(q => q.id === f || q.en === f || q.he === f || String(f).startsWith(q.id + '_')); if (s) select(s.id); } } S.invalidate(); }, () => { failed = true; if (X.mode() === 'stars') build(); });
    // The system name drops the letter of the star that gave it.
    const HE_SYSTEM = { 'Rigil Kentaurus': ['אלפא קנטאורי A+B', 'Alpha Centauri A+B'], 'α1 Cen': ['אלפא קנטאורי A+B', 'Alpha Centauri A+B'], '61 Cyg': ['61 בברבור A+B', '61 Cygni A+B'], 'Struve 2398 A': ['סטרובה 2398 A+B', 'Struve 2398 A+B'] };
    const title = s => { const h = HE_SYSTEM[s.en]; return h && s.more ? tr(h[0], h[1]) : tr(s.he, s.en); };
    function build() {
      const seen = stars.filter(s => !s.faint).length;
      S.top.innerHTML = X.tabs + `<p class="x3-note">${failed ? tr('קטלוג הכוכבים לא נטען.', 'The star catalogue did not load.') : tr(`כל הכוכבים שנראים בעין עד ${NEIGHBOUR_LY} שנות אור, וגם הננסים החלשים הידועים עד 16 שנות אור. הלאה משם חסרים ננסים אדומים רבים. הטבעות במישור קו המשווה של הארץ.`, `Every star the eye can see within ${NEIGHBOUR_LY} light years, plus the known faint dwarfs within 16. Beyond that many red dwarfs are missing. Rings lie in the plane of the Earth's equator.`)}</p>`;
      S.panel.innerHTML = `<div class="x3-info" hidden></div><div class="x3-row x3-chips" role="group" aria-label="${tr('כוכבים לפי מרחק', 'Stars by distance')}"><button data-home>${tr('כל השכונה', 'Whole neighbourhood')}</button>${stars.map(s => `<button data-id="${esc(s.id)}" aria-pressed="${s.id === sel}">${esc(title(s))}</button>`).join('')}</div>`;
      info();
    }
    function info() {
      const s = stars.find(q => q.id === sel), box = S.$('.x3-info'); if (!box) return; box.hidden = !s; if (!s) return;
      const rows = [[tr('מרחק', 'Distance'), num(s.ly, 2) + tr(' שנות אור', ' light years')], [tr('בפרסק', 'In parsecs'), num(s.pc, 3)], [tr('בהירות', 'Magnitude'), s.mag == null ? tr('נראה רק באינפרה-אדום', 'infrared only') : num(s.mag, 2)], [tr('סוג ספקטרלי', 'Spectral type'), s.sp.replace(/[.:,]+$/, '') || tr('אין נתון', 'no data')]];
      const eye = s.mag == null ? tr('הוא קר כל כך שרוב אורו אינפרה-אדום, וגם טלסקופ גדול כמעט לא רואה אותו באור נראה.', 'So cool that most of its light is infrared; even a large telescope barely sees it in visible light.') : s.mag <= 6 ? tr('נראה בעין משמיים חשוכים.', 'Visible to the eye under a dark sky.') : s.mag <= 10 ? tr('לא נראה בעין. משקפת או טלסקופ קטן מספיקים.', 'Not visible to the eye. Binoculars or a small telescope are enough.') : tr('לא נראה בעין. צריך טלסקופ.', 'Not visible to the eye. It takes a telescope.');
      box.innerHTML = `<h2>${esc(title(s))}</h2><button class="x3-x" data-act="clear" aria-label="${tr('ביטול הבחירה', 'Clear selection')}">${icon('close')}</button><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${bdi(b)}</dd>`).join('')}</dl><p>${s.more ? tr('מערכת של ', 'A system of ') + (s.more.length + 1) + tr(' כוכבים לפחות. ', ' stars or more. ') : ''}${eye}</p>${s.id.startsWith('HIP') ? `<button class="x3-main" data-act="pick">${tr('מבט מהארץ', 'View from Earth')}</button>` : ''}`;
    }
    function select(id) {
      const s = stars.find(q => q.id === id); sel = s ? id : null; S.root.querySelectorAll('.x3-chips [data-id]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === sel)); info();
      if (s) S.root.querySelector(`.x3-chips [data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' }); S.invalidate();
    }
    function draw(dt, now) {
      const R = S.r, k = S.ratio, busy = cam.step(now); cam.target = cam.offset; R.begin(cam.view(S, .05, 2000));
      if (sky) R.drawCloud(sky, [0, 0, 0], k); // the real sky as seen from the Sun, for direction
      const grey = [.45, .50, .54]; spots = [];
      for (let d = 5; d <= NEIGHBOUR_LY; d += 5) { for (let i = 0; i <= 96; i++) R.lineTo(cam.cam(sphere(TAU * i / 96, 0, d)), grey, d === 25 ? .5 : .34, k); R.lineEnd(); }
      for (const s of stars) { const on = s.id === sel, foot = [s.v[0], s.v[1], 0]; R.lineTo(cam.cam(foot), grey, on ? .9 : .30, k); R.lineTo(cam.cam(s.v), on ? [1, .51, .39] : grey, on ? .9 : .30, k); R.lineEnd(); if (on) { R.lineTo([...cam.cam([0, 0, 0])], [1, .51, .39], .9, 1.2 * k); R.lineTo(cam.cam(s.v), [1, .51, .39], .9, 1.2 * k); R.lineEnd(); } }
      const place = (v, o) => { const p = cam.screen(v), pad = o.id && o.id === sel ? 5 : 0; if (!p) return; const near = clamp(cam.dist / p[2], .6, 2.2), size = o.size * near; R.point(cam.cam(v), size * k, o.col); S.labels.block(p[0], p[1], size / 2); S.labels.add({ x: p[0], y: p[1], r: size / 2 + pad, ...o.label }); spots.push({ id: o.id, x: p[0], y: p[1], z: p[2] }); if (o.id === sel && sel) S.ring(p[0], p[1], size / 2 + 5); };
      place([0, 0, 0], { size: 7, col: PLANETS.Sun.tint, id: null, label: { text: nameOf('Sun'), pri: 1, size: 14, weight: 600 } });
      for (const s of stars) { const on = s.id === sel; place(s.v, { id: s.id, size: s.faint ? 4 : clamp(8.4 - (s.mag - 5 * Math.log10(s.pc / 10)) * .42, 4.6, 11), col: s.col, label: { text: title(s), id: s.id, over: s.mag != null && s.mag < 1.6, pri: on ? 0 : s.faint ? 20 + s.ly * (s.named ? .5 : 1.4) : 4 + s.mag, size: s.faint ? 13 : 14, colour: on ? ACC : s.faint ? DIM : INK, weight: on ? 600 : 400 } }); }
      for (let d = 5; d <= NEIGHBOUR_LY; d += 5) { let best = null; for (let i = 0; i < 48; i++) { const p = cam.screen(sphere(TAU * i / 48, 0, d)); if (p && (!best || p[1] > best[1])) best = p; } if (best) S.labels.add({ x: best[0], y: best[1], r: -4, only: 'b', text: d + tr(' שנות אור', ' ly'), pri: d === 25 ? 2 : 9 + d / 10, colour: DIM, size: 13 }); }
      R.flush(); return busy;
    }
    return {
      enter() { build(); if (stars.length) { const f = X.takeFocus(null); if (f) select((stars.find(q => q.id === f || q.en === f || String(f).startsWith(q.id + '_')) || {}).id); } },
      draw, lost() { sky = skyData && S.r.cloud(skyData); }, drag: cam.drag, zoom: cam.zoom,
      tap(x, y) { const l = S.labels.at(x, y); let id = l && l.id, d = 24; if (!id) for (const q of spots) { const e = Math.hypot(q.x - x, q.y - y); if (q.id && e < d) { d = e; id = q.id; } } select(id); },
      click(b) { if (b.dataset.id) select(b.dataset.id === sel ? null : b.dataset.id); else if ('home' in b.dataset) { select(null); cam.go({ yaw: -60 * DEG, pitch: 28 * DEG, dist: 72 }, performance.now()); S.invalidate(); } else if (b.dataset.act === 'clear') select(null); else if (b.dataset.act === 'pick') X.pick(sel); },
      test: { cam, select, get stars() { return stars; } }
    };
  }

  // ================================================================== mode 4: our place in the Galaxy (a schematic)
  // Spiral arms: Reid et al. 2019, ApJ 885, 131, table 2, from radio parallaxes of star-forming regions.
  // ln(R/Rk) = -(b - bk) tan(pitch); b is the azimuth around the centre from the Sun's direction, clockwise as seen
  // from the north galactic pole. [name, azimuth range with measurements, bk, Rk in kpc, pitch below bk, pitch above bk, 1-sigma width in kpc]
  const ARMS = [
    ['נורמה', 'Norma', 5, 54, 18, 4.46, -1.0, 19.5, .14], ['מגן-קנטאורוס', 'Scutum-Centaurus', 0, 104, 23, 4.91, 14.1, 12.1, .23],
    ['קשת-שדרית', 'Sagittarius-Carina', 2, 97, 24, 6.04, 17.1, 1.0, .27], ['הזרוע המקומית', 'Local Arm', -8, 34, 9, 8.26, 11.4, 11.4, .31],
    ['פרסאוס', 'Perseus', -23, 115, 40, 8.87, 10.3, 8.7, .35], ['הזרוע החיצונית', 'Outer', -16, 71, 18, 12.24, 3.0, 9.4, .65]
  ];
  const SUN_KPC = 8.15, KLY = 3.261563777; // distance of the Sun from the centre, same paper: 8.15 +- 0.15 kpc
  const gal = (b, R, z = 0) => [R * Math.sin(b * DEG), R * Math.cos(b * DEG), z];
  const armR = (a, b) => a[5] * Math.exp(-(b - a[4]) * DEG * Math.tan((b < a[4] ? a[6] : a[7]) * DEG));

  function galaxyMode(S, X) {
    const cam = createCamera({ yaw: 78 * DEG, pitch: 50 * DEG, dist: 46, min: 6, max: 140, target: [0, 0, 0] });
    let cloud = null, share = null;
    function haze() { // soft dots only give the disc, the bar and the arms a body; none stands for a real star
      const rnd = random(8150), out = [], g = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd()), put = (p, s, a, c = [.80, .84, .92]) => out.push(p[0], p[1], p[2], s, ...c, a);
      for (let i = 0; i < 2600; i++) { const R = -3.0 * Math.log(1 - rnd() * (1 - Math.exp(-15 / 3))) - 3.0 * Math.log(1 - rnd()) * .6; if (R < 15.5) put(gal(360 * rnd(), R, g() * .14), 1.1, .20); }
      const turn = 30 * DEG; for (let i = 0; i < 1500; i++) { const u = clamp(g() * .5, -1, 1) * 4.6, v = g() * .75 * (1 - Math.abs(u) / 7), x = Math.sin(turn) * u + Math.cos(turn) * v, y = Math.cos(turn) * u - Math.sin(turn) * v; put([x, y, g() * .35 * Math.exp(-Math.abs(u) / 3)], 1.2, .34, [.96, .86, .68]); }
      for (const a of ARMS) { const [lo, hi] = [a[2], a[3]]; for (let b = lo - 90; b < hi + 130; b += .55) { const R = armR(a, b); if (R < 3.2 || R > 15.5) continue; const known = b >= lo && b <= hi; if (a[1] === 'Local Arm' && !known) continue; put(gal(b, R + g() * a[8], g() * .08), known ? 1.5 : 1.2, known ? .62 : .26); if (known) put(gal(b, R + g() * a[8], g() * .08), 1.3, .5); } }
      return new Float32Array(out);
    }
    function build() {
      S.top.innerHTML = X.tabs + `<p class="x3-note"><b>${tr('תרשים, לא תמונה.', 'A schematic, not a picture.')}</b> ${tr('אף אחד לא צילם את שביל החלב מבחוץ. הקווים המלאים הם קטעי זרועות שנמדדו; ההמשך החיוור משוער. הנקודות אינן כוכבים אמיתיים.', 'Nobody has photographed the Milky Way from outside. Solid lines are measured pieces of the arms; their faint continuation is estimated. The dots are not real stars.')}</p>`;
      S.panel.innerHTML = `<div class="x3-info"><h2>${tr('המקום שלנו', 'Our place')}</h2><p>${tr(`השמש נמצאת בערך ${bdi('26,600')} שנות אור ממרכז הגלקסיה, בזרוע המקומית, ומשלימה הקפה סביב המרכז בכ-${bdi('210')} מיליון שנה.`, 'The Sun is about 26,600 light years from the centre of the Galaxy, in the Local Arm, and takes about 210 million years to go around.')}</p><p class="x3-share">${shareText()}</p></div><div class="x3-row x3-two"><button data-go="top">${tr('מבט מלמעלה', 'From above')}</button><button data-go="side">${tr('מבט מהצד', 'From the side')}</button><button data-go="sun">${tr('אל השמש', 'To the Sun')}</button></div>`;
    }
    const shareText = () => (share == null ? '' : tr(`${bdi(num(share, 0) + '%')} מהכוכבים שנראים בעין ומרחקם ידוע נמצאים בתוך העיגול הקטן סביב השמש, ברדיוס 3,000 שנות אור.`, `${num(share, 0)}% of the naked-eye stars with a known distance lie inside the small circle around the Sun, 3,000 light years in radius.`));
    loadStars().then(l => { if (S.closed) return; const known = l.filter(s => s[5] > 0 && s[3] <= 6.5); share = Math.floor(100 * known.filter(s => s[5] * LY_PER_PC < 3000).length / known.length); const e = S.$('.x3-share'); if (e) e.innerHTML = shareText(); }).catch(() => { });
    function draw(dt, now) {
      const R = S.r, k = S.ratio, busy = cam.step(now); if (busy || cam.home) cam.target = add(cam.home || [0, 0, 0], cam.offset); const F = cam.view(S, .05, 500); R.begin(F);
      cloud ||= R.cloud(haze()); R.drawCloud(cloud, cam.eye, k * clamp(46 / cam.dist, .8, 2));
      const sun = gal(0, SUN_KPC), grey = [.45, .50, .54], ink = [.86, .90, .94];
      for (let r = 10; r <= 50; r += 10) { for (let i = 0; i <= 120; i++) R.lineTo(cam.cam(gal(3 * i, r / KLY)), grey, .26, k); R.lineEnd(); }
      const lab = (v, text, pri, o = {}) => { const p = cam.screen(v); if (p) S.labels.add({ x: p[0], y: p[1], r: 2, text, pri, size: 13, colour: DIM, ...o }); };
      for (const a of ARMS) {
        const local = a[1] === 'Local Arm';
        for (const [b0, b1, al, w] of [[a[2] - (local ? 0 : 90), a[2], .16, 1], [a[2], a[3], .85, 1.8], [a[3], a[3] + (local ? 0 : 130), .16, 1]]) { let open = false; for (let b = b0; b <= b1; b += 1.5) { const r = armR(a, b); if (r < 3.2 || r > 15.5) { if (open) R.lineEnd(); open = false; continue; } R.lineTo(cam.cam(gal(b, r)), ink, al, w * k); open = true; } if (open) R.lineEnd(); }
        const b = local ? -8 : a[3] - (a[1] === 'Norma' ? 4 : 22); lab(gal(b, armR(a, b)), tr(a[0], a[1]), local ? 3 : 4, { colour: INK, only: local ? 'br' : 'lbt' });
      }
      for (let i = 0; i <= 72; i++) R.lineTo(cam.cam(add(sun, gal(5 * i, 3 / KLY))), [1, .51, .39], .9, 1.2 * k); R.lineEnd();
      R.lineTo(cam.cam([0, 0, 0]), grey, .6, k); R.lineTo(cam.cam(sun), grey, .6, k); R.lineEnd();
      const c = cam.cam(sun); if (c[2] > 0) { R.point(c, 7 * k, [1, .51, .39]); const p = cam.screen(sun); S.labels.block(p[0], p[1], 5); S.labels.add({ x: p[0], y: p[1], r: Math.max(6, Math.min(40, 3 / KLY / p[2] * cam.f)), text: nameOf('Sun'), pri: 0, size: 15, weight: 600, colour: ACC }); }
      lab([0, 0, 0], tr('מרכז הגלקסיה', 'Galactic centre'), 1, { colour: INK, size: 14, r: 5 }); R.point(cam.cam([0, 0, 0]), 5 * k, [1, .95, .85]);
      lab(gal(210, 4), tr('המוט', 'The bar'), 6);
      for (let r = 10; r <= 50; r += 10) { let best = null; for (let i = 60; i < 120; i += 4) { const p = cam.screen(gal(-i, r / KLY)); if (p && (!best || p[0] < best[0])) best = p; } if (best) S.labels.add({ x: best[0], y: best[1], r: 0, text: num(r * 1000) + (r === 50 ? tr(' שנות אור', ' ly') : ''), pri: r === 50 ? 2 : 8 + r / 10, size: 13, colour: DIM, only: 'brl' }); }
      R.flush(); return busy;
    }
    return {
      enter: build, draw, lost() { cloud = null; }, drag: cam.drag, zoom: cam.zoom, tap() { },
      click(b) { const g = b.dataset.go; if (!g) return; const home = g === 'sun' ? gal(0, SUN_KPC) : [0, 0, 0], from = sub(cam.target, home); cam.home = home; cam.go({ from, ...(g === 'top' ? { pitch: 1.55, dist: 46, yaw: 90 * DEG } : g === 'side' ? { pitch: 3 * DEG, dist: 46, yaw: 90 * DEG } : { dist: 11, pitch: 55 * DEG }) }, performance.now()); if (!cam.move) cam.target = home; S.invalidate(); },
      test: { cam }
    };
  }

  // ================================================================== Explore3D
  const MODES = { system: systemMode, sizes: sizesMode, stars: starsMode, galaxy: galaxyMode };
  let explorer = null;
  const Explore3D = {
    /** opts: {now, time, onPick(id, ms), onClose, mode, focus}. Ids: planets as in Astronomy Engine, io.., HIP<number>, or the id in minor.json. */
    open(container, opts = {}) {
      Explore3D.close();
      const S = createStage(container, { label: tr('תצוגה תלת-ממדית. גוררים כדי לסובב, צובטים כדי להתקרב, מקישים כדי לבחור.', '3D view. Drag to turn, pinch to zoom, tap to select.'), onClose: opts.onClose });
      if (!S.r) { explorer = { S }; return Explore3D; }
      let mode = MODES[opts.mode] ? opts.mode : 'system', focus = opts.focus || null; const made = {};
      const NAMES = { system: tr('מערכת השמש', 'Solar system'), sizes: tr('גדלים', 'Sizes'), stars: tr('כוכבים שכנים', 'Nearby stars'), galaxy: tr('הגלקסיה', 'Galaxy') };
      const X = {
        start: opts.time ?? (opts.now ? opts.now() : Date.now()), mode: () => mode,
        get tabs() { return `<div class="x3-tabs" role="tablist">${Object.keys(MODES).map(m => `<button role="tab" data-mode="${m}" aria-selected="${m === mode}">${NAMES[m]}</button>`).join('')}</div>`; },
        /** The body asked for in open(), handed out once and only to a mode that has it. */
        takeFocus(known) { if (!focus) return null; const f = known ? Object.keys(known).find(k => k === focus || k.toLowerCase() === String(focus).toLowerCase()) : focus; if (f) focus = null; return f || null; },
        pick(id, ms) { if (opts.onPick) opts.onPick(id, ms); }
      };
      const enter = m => {
        mode = m; const v = made[m] ||= MODES[m](S, X); S.labels.slot.clear();
        S.draw = v.draw; S.drag = (dx, dy, pinch) => { if (!pinch || m === 'sizes') v.drag(dx, dy); }; S.zoom = v.zoom; S.zoomStep = v.zoomStep || v.zoom; S.tap = v.tap; S.root.dataset.mode = m;
        S.reset = () => Object.values(made).forEach(q => q.lost()); v.enter(); S.layout();
      };
      S.on(S.root, 'click', e => { const b = e.target.closest('button'); if (!b || b.closest('.x3-zoom')) return; if (b.dataset.mode) { if (b.dataset.mode !== mode) { enter(b.dataset.mode); S.$('[aria-selected=true]')?.focus({ preventScroll: true }); } } else made[mode].click(b); });
      let size = ''; new ResizeObserver(() => { const s = S.root.clientWidth + 'x' + S.root.clientHeight; if (s !== size) { size = s; made[mode]?.resize?.(); } }).observe(S.root);
      explorer = { S, made, enter }; enter(mode); return Explore3D;
    },
    close() { if (explorer) { explorer.S.close(); explorer = null; } },
    get isOpen() { return !!explorer; },
    /** For tests. */
    get _() { return explorer; }
  };

  // ================================================================== Earth3D
  /** Sub-solar and sub-lunar points, degrees. Declination equals the geodetic latitude where the body is in the zenith. */
  function subPoint(body, ms) {
    const a = A(), t = time(ms), v = xyz(a.RotateVector(a.Rotation_EQJ_EQD(t), a.GeoVector(body, t, true))), r = len(v);
    const lon = Math.atan2(v[1], v[0]) / DEG - a.SiderealTime(t) * 15;
    return { lat: Math.asin(v[2] / r) / DEG, lon: ((lon + 180) % 360 + 360) % 360 - 180, dist: r };
  }
  const TWILIGHT = () => [[tr('יום', 'Day'), '#6f8fae'], [tr('דמדומים אזרחיים', 'Civil twilight'), '#3f566f'], [tr('ימיים', 'Nautical'), '#2a3b50'], [tr('אסטרונומיים', 'Astronomical'), '#1a2636'], [tr('לילה', 'Night'), '#0a0f16']];

  let globe = null;
  const Earth3D = {
    /** opts: {now, time, obs:{lat,lon,name}, sats:()=>[{id,name,lat,lon,alt,track,footprint}], onPick(id), onClose, focus} */
    open(container, opts = {}) {
      Earth3D.close();
      const S = createStage(container, { label: tr('כדור הארץ. גוררים כדי לסובב, צובטים כדי להתקרב.', 'The Earth. Drag to turn, pinch to zoom.'), onClose: opts.onClose });
      globe = { S }; if (!S.r) return Earth3D;
      const shift = opts.time != null ? opts.time - Date.now() : null, now = () => (shift != null ? Date.now() + shift : opts.now ? opts.now() : Date.now());
      const observer = () => (typeof opts.obs === 'function' ? opts.obs() : opts.obs) || null, o0 = observer();
      const cam = createCamera({ yaw: (o0 ? o0.lon : 20) * DEG, pitch: (o0 ? clamp(o0.lat, -60, 60) * .7 : 15) * DEG, dist: 3.35, min: 1.12, max: 40 });
      const show = { bands: true, grid: false, coast: true };
      let sel = null, follow = false, sats = [], satsAt = -1e9, spots = [], listKey = '', textAt = 0, sky = null, skyData = null, wantFocus = opts.focus || null;
      S.root.dataset.mode = 'earth';
      const TOGGLES = { bands: tr('שלבי דמדומים', 'Twilight steps'), grid: tr('קווי אורך ורוחב', 'Grid'), coast: tr('קווי חוף', 'Coastlines') };
      S.top.innerHTML = `<div class="x3-clock"><time></time><span class="x3-sim">${tr('הדמיה', 'Simulation')}</span></div><div class="x3-legend" aria-label="${tr('דמדומים', 'Twilight')}">${TWILIGHT().map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div>`;
      S.panel.innerHTML = `<div class="x3-info" hidden></div><dl class="x3-sub"></dl><div class="x3-row x3-two"><button data-go="day">${tr('צד היום', 'Day side')}</button>${o0 ? `<button data-go="me">${tr('המקום שלי', 'My place')}</button>` : ''}<button data-go="far">${tr('כל הכדור', 'Whole globe')}</button></div>
<div class="x3-row x3-chips x3-sats" hidden role="group" aria-label="${tr('לוויינים', 'Satellites')}"></div>
<div class="x3-row x3-two">${Object.entries(TOGGLES).map(([k, n]) => `<button data-show="${k}" aria-pressed="${show[k]}">${n}</button>`).join('')}</div>`;

      const at = (lat, lon, alt = 0) => sphere(lon * DEG, lat * DEG, 1 + alt / R_EARTH);
      /** Is a point hidden by the globe? */
      const hidden = v => { const e = cam.eye, d = sub(v, e), l = len(d), u = mul(d, 1 / l), b = dot(e, u), h = b * b - dot(e, e) + .9985; return h > 0 && -b - Math.sqrt(h) < l && -b - Math.sqrt(h) > 0; };
      const find = id => sats.find(s => String(s.id) === String(id));
      function select(id, fly) { // fly: also move the camera there and stay with it
        sel = id != null && find(id) ? id : null; follow = sel != null && fly; textAt = 0; if (follow) aim(find(sel)); chips(true); S.invalidate(); }
      function aim(s, dist) { cam.go({ yaw: s.lon * DEG, pitch: clamp(s.lat, -85, 85) * DEG, dist: dist || clamp(1 + s.alt / R_EARTH * 1.6 + 1.0, 2.5, 30) }, performance.now()); }
      function chips(force) {
        const el = S.$('.x3-sats'), key = sats.map(s => s.id).join() + '|' + sel; if (!force && key === listKey) return; listKey = key; el.hidden = !sats.length;
        el.innerHTML = sats.slice(0, 60).map(s => `<button data-sat="${esc(s.id)}" aria-pressed="${String(s.id) === String(sel)}">${bdi(s.name)}</button>`).join('');
      }
      function text(ms, sun, moon) {
        const d = new Date(ms), loc = english() ? 'en-GB' : 'he-IL';
        S.$('.x3-clock time').textContent = d.toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric' }) + ', ' + d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
        S.$('.x3-clock').classList.toggle('off', Math.abs(ms - Date.now()) > 6e4);
        S.$('.x3-sub').innerHTML = `<dt>${tr('שעון עולמי', 'Universal time')}</dt><dd>${bdi(d.toISOString().slice(11, 16) + ' UTC')}</dd><dt>${tr('השמש בזנית מעל', 'Sun overhead at')}</dt><dd>${bdi(coord(sun.lat, sun.lon))}</dd><dt>${tr('הירח בזנית מעל', 'Moon overhead at')}</dt><dd>${bdi(coord(moon.lat, moon.lon))}</dd>`;
        const s = sel != null && find(sel), box = S.$('.x3-info'); box.hidden = !s; S.$('.x3-sub').hidden = !!s; if (!s) return;
        const rows = `<dt>${tr('גובה', 'Altitude')}</dt><dd>${bdi(km(s.alt))}</dd><dt>${tr('מעל', 'Above')}</dt><dd>${bdi(coord(s.lat, s.lon))}</dd><dt>${tr('נראה מעל האופק עד', 'Above the horizon within')}</dt><dd>${bdi(km(reach(s) * DEG * R_EARTH))}</dd>`;
        const key = s.id + '|' + follow + english(); if (box.dataset.id !== key) { box.dataset.id = key; box.innerHTML = `<h2>${bdi(s.name)}</h2><button class="x3-x" data-act="clear" aria-label="${tr('ביטול הבחירה', 'Clear selection')}">${icon('close')}</button><dl></dl><button data-act="follow" aria-pressed="${follow}">${tr('מעקב', 'Follow')}</button>${opts.onPick ? `<button class="x3-main" data-act="pick">${tr('מבט מהארץ', 'View from Earth')}</button>` : ''}`; }
        box.querySelector('dl').innerHTML = rows;
      }
      /** Radius of the circle that sees the satellite, in degrees of arc. */
      const reach = s => (Number.isFinite(s.footprint) ? s.footprint : Math.acos(R_EARTH / (R_EARTH + Math.max(0, s.alt))) / DEG);

      S.draw = (dt, tick) => {
        const ms = now(), R = S.r, k = S.ratio;
        if (opts.sats && tick - satsAt > 480) { satsAt = tick; sats = (opts.sats() || []).filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon) && Number.isFinite(s.alt)); if (sel != null && !find(sel)) sel = null; chips(); if (wantFocus != null && find(wantFocus)) { const f = wantFocus; wantFocus = null; select(f, true); } }
        const s = sel != null && find(sel), gliding = cam.step(tick); cam.target = [0, 0, 0];
        if (follow && s && !gliding) { cam.yaw = s.lon * DEG; cam.pitch = clamp(s.lat, -88, 88) * DEG; }
        const sun = subPoint('Sun', ms), moon = subPoint('Moon', ms), L = at(sun.lat, sun.lon); globe.sun = sun; globe.moon = moon;
        R.begin(cam.view(S, .01, 200));
        if (sky) R.drawCloud(sky, [0, 0, 0], k, cam.M.map(r => { const g = -A().SiderealTime(time(ms)) * 15 * DEG, c = Math.cos(g), q = Math.sin(g); return [r[0] * c + r[1] * q, r[1] * c - r[0] * q, r[2]]; })); // star directions turn with sidereal time, the globe stands still
        R.body({ c: cam.cam([0, 0, 0]), r: 1, ext: 1.045, B: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(cam.dir), L: cam.dir(L), flat: 1, kind: 4, tex: 'earth_day.jpg', tex2: 'earth_night.jpg', texSize: 4096, tint: [.05, .08, .13], earth: [show.bands ? 1 : 0, show.coast ? 1 : 0, show.grid ? 1 : 0, 1] });
        spots = [];
        const orange = [1, .51, .39], pale = [.86, .90, .94];
        if (s) {
          const u = at(s.lat, s.lon), e = unit(cross(Math.abs(u[2]) > .99 ? [1, 0, 0] : [0, 0, 1], u)), n = cross(u, e), a = reach(s) * DEG;
          for (let i = 0; i <= 96; i++) { const h = TAU * i / 96; R.lineTo(cam.cam(mul(add(mul(u, Math.cos(a)), add(mul(e, Math.cos(h)), n, Math.sin(h)), Math.sin(a)), 1.0015)), pale, .75, 1.2 * k); } R.lineEnd();
          R.lineTo(cam.cam(at(s.lat, s.lon, 5)), orange, .8, k); R.lineTo(cam.cam(at(s.lat, s.lon, s.alt)), orange, .8, k); R.lineEnd();
          let prev = null; for (const q of s.track || []) { const v = cam.cam(at(q.lat, q.lon, q.alt ?? s.alt)); if (prev && !!prev.future !== !!q.future) R.lineTo(cam.cam(u.map(x => x * (1 + s.alt / R_EARTH))), orange, q.future ? .95 : .35, 1.6 * k); R.lineTo(v, orange, q.future ? .95 : .35, 1.6 * k); prev = q; } R.lineEnd();
        }
        const dotAt = (v, size, col, id, label) => { const p = cam.screen(v); if (!p || hidden(v)) return null; R.point(cam.cam(v), size * k, col); S.labels.block(p[0], p[1], size / 2 + 1); if (id != null) spots.push({ id, x: p[0], y: p[1] }); if (label) S.labels.add({ x: p[0], y: p[1], r: size / 2 + (id != null && String(id) === String(sel) ? 6 : 1), id, ...label }); return p; };
        for (const q of sats) { const on = String(q.id) === String(sel), p = dotAt(at(q.lat, q.lon, q.alt), on ? 7 : 5, on ? orange : pale, q.id, { text: q.name, pri: on ? 0 : 6, weight: on ? 600 : 400, colour: on ? ACC : INK }); if (on && p) S.ring(p[0], p[1], 9); }
        const me = observer(); if (me) { const p = dotAt(at(me.lat, me.lon, 4), 5, orange, null, { text: me.name || tr('כאן', 'Here'), pri: 1, weight: 600 }); if (p) { S.ctx.beginPath(); S.ctx.arc(p[0], p[1], 7, 0, TAU); S.ctx.strokeStyle = INK; S.ctx.lineWidth = 1.5; S.ctx.stroke(); } }
        dotAt(at(sun.lat, sun.lon, 4), 8, [1, .90, .62], null, { text: tr('השמש בזנית', 'Sun overhead'), pri: 2 });
        dotAt(at(moon.lat, moon.lon, 4), 7, [.82, .84, .86], null, { text: tr('הירח בזנית', 'Moon overhead'), pri: 3 });
        R.flush();
        if (tick - textAt > 450) { textAt = tick; text(ms, sun, moon); }
        return gliding ? true : sats.length ? 500 : 2000;
      };
      S.drag = (dx, dy, pinch) => { if (pinch) return; if (follow) { follow = false; textAt = 0; } const v = clamp((cam.dist - 1) * .55, .03, 1.1); cam.drag(dx * v, dy * v); };
      S.zoom = f => { if (!cam.move) cam.dist = clamp(1 + (cam.dist - 1) * f, cam.min, cam.max); };
      S.tap = (x, y) => { const l = S.labels.at(x, y); let id = l && l.id, d = 24; if (id == null) for (const q of spots) { const e = Math.hypot(q.x - x, q.y - y); if (e < d) { d = e; id = q.id; } } select(id ?? null, id != null); };
      S.reset = () => { sky = skyData && S.r.cloud(skyData); };
      S.on(S.root, 'click', e => {
        const b = e.target.closest('button'); if (!b || b.closest('.x3-zoom')) return; const d = b.dataset;
        if (d.show) { show[d.show] = !show[d.show]; b.setAttribute('aria-pressed', show[d.show]); if (d.show === 'bands') S.$('.x3-legend').hidden = !show.bands; }
        else if (d.sat) select(String(d.sat) === String(sel) ? null : d.sat, true);
        else if (d.go) { follow = false; textAt = 0; const me = observer(), s = d.go === 'day' ? globe.sun : d.go === 'me' ? me : { lat: cam.pitch / DEG, lon: cam.yaw / DEG }; if (s) aim({ ...s, alt: 0 }, d.go === 'me' ? 2 : 3.35); }
        else if (d.act === 'clear') select(null); else if (d.act === 'follow') { follow = !follow; textAt = 0; if (follow) aim(find(sel), cam.dist); } else if (d.act === 'pick' && sel != null) opts.onPick(sel);
        S.invalidate();
      });
      loadStars().then(l => { if (S.closed) return; const v = []; for (const s of l) { if (s[3] > 5) break; const c = starColour(s[4]); v.push(...sphere(s[1] * DEG, s[2] * DEG), clamp(2.4 - s[3] * .34, .8, 3), ...c, clamp(.85 - s[3] * .13, .15, .8)); } skyData = new Float32Array(v); S.reset(); S.invalidate(); }).catch(() => { });
      Object.assign(globe, { cam, select, show, get sats() { return sats; } }); S.layout(); S.invalidate();
      return Earth3D;
    },
    close() { if (globe) { globe.S.close(); globe = null; } },
    get isOpen() { return !!globe; },
    get _() { return globe; }
  };

  Object.assign(globalThis, { Explore3D, Earth3D });
  // The numbers behind the pictures, for tests.
  Explore3D._math = { ephemeris, bodyAxes, createOrbit, toEcl, minorAt, minorPath, FAINT, SUNS, PLANETS, NEAR };
  Earth3D._math = { subPoint };
})();
