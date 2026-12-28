// WebGL2 renderer: sky glow and Milky Way, star points, planet and Moon spheres, nebula photographs, ground.
// View space: x right, y up, z forward. Projection is stereographic: p = K * v.xy / (1 + v.z).
const Gfx = (() => {
  const cv = document.getElementById('gl');
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;

  const FULL = `#version 300 es
in vec2 q; out vec2 px; uniform vec2 uRes; void main(){ px=(q*.5+.5)*uRes; gl_Position=vec4(q,0.,1.); }`;
  const UNPROJ = `
uniform vec2 uC; uniform float uK; uniform mat3 uInvV; // view -> east,north,up
vec3 viewDir(vec2 px){ vec2 p=(px-uC)/uK; float r=dot(p,p); return vec3(2.*p,1.-r)/(1.+r); }`;

  const SKY = `#version 300 es
precision highp float; in vec2 px; out vec4 o;${UNPROJ}
uniform mat3 uInvJ; uniform sampler2D uMW; uniform float uMWk,uDay,uGlow,uAir; uniform vec3 uSun;
void main(){
  vec3 v=viewDir(px), e=uInvV*v, j=uInvJ*v;
  float alt=max(e.z,0.), air=1./(alt+.12);
  // natural night sky: faint airglow that brightens toward the horizon, plus chosen town glow
  vec3 c=vec3(.0065,.0080,.0105)*(1.+.35*air)+vec3(.050,.040,.030)*uGlow*(.35+.12*air); c*=uAir;
  vec2 t=vec2(.25-atan(j.y,j.x)/6.2831853,.5-asin(clamp(j.z,-1.,1.))/3.14159265); t.x=fract(t.x);
  vec3 m=textureLod(uMW,t,0.).rgb; float l=dot(m,vec3(.35,.45,.2));
  m=mix(vec3(l)*vec3(1.0,.97,.93),m,.38);
  c+=m*uMWk*exp(-.16*(air-1.)*uAir);
  // twilight and day
  float s=uSun.z, cs=dot(normalize(e),uSun);
  float tw=smoothstep(-.31,-.02,s)*uDay, day=smoothstep(-.09,.22,s)*uDay;
  float h=pow(1.-alt,5.);
  vec3 dayc=mix(vec3(.10,.24,.52),vec3(.52,.66,.80),h);
  float side=.5+.5*dot(normalize(e.xy+1e-5),normalize(uSun.xy+1e-5));
  vec3 twc=mix(vec3(.030,.055,.13),mix(vec3(.16,.17,.26),vec3(.78,.36,.17),side*side),h)*(.25+.75*side);
  c=mix(c,twc,tw*.9*uAir); c=mix(c,dayc,day*uAir);
  c+=(vec3(1.,.93,.80)*.55*pow(max(cs,0.),220.)+vec3(.9,.8,.65)*.16*pow(max(cs,0.),12.))*max(day,tw*.35)*uAir;
  float n=fract(sin(dot(px,vec2(12.9898,78.233)))*43758.5453); // dither, avoids banding
  o=vec4(c+(n-.5)/255.,1.);
}`;

  const GROUND = `#version 300 es
precision highp float; in vec2 px; out vec4 o;${UNPROJ}
uniform float uA,uDay; uniform highp sampler2D uHz; uniform int uUse;
void main(){
  vec3 e=uInvV*viewDir(px); if(uUse>0){ int N=uUse; float x=mod(degrees(atan(e.x,e.y))+360.,360.)/360.*float(N); int i=int(x)%N; vec2 h=mix(texelFetch(uHz,ivec2(i,0),0).rg,texelFetch(uHz,ivec2((i+1)%N,0),0).rg,fract(x)); float a=asin(clamp(e.z,-1.,1.)); e.z=min(a-radians(h.x), h.y>=89.9?9.:radians(h.y)-a); }
  float w=max(fwidth(e.z),1e-6); if(w>.2) w=.002;
  float a=smoothstep(w,-w,e.z);
  float d=clamp(-e.z*6.,0.,1.);
  vec3 c=mix(vec3(.040,.041,.040),vec3(.020,.020,.021),d)*(1.+uDay*2.6);
  float haze=exp(-abs(e.z)*46.);
  o=vec4(mix(c,vec3(.10,.105,.11)*(1.+uDay*3.),haze*.5),1.)*a*uA+vec4(.05,.053,.058,0.)*haze*(1.-a);
}`;

  const STAR_V = `#version 300 es
precision highp float; in vec3 a; in vec2 b; // direction J2000; magnitude, B-V
uniform mat3 uH,uE; uniform vec3 uBeta; uniform float uRe; // J2000 -> east,north,up; that -> view; aberration; refraction scale
vec3 air(vec3 e){ float c=length(e.xy); if(c<1e-6||uRe<=0.) return e; float h=degrees(asin(clamp(e.z,-1.,1.))), x=max(h,-1.);
  float r=1.02/tan(radians(x+10.3/(x+5.11)))/60.*uRe; if(h<-1.) r*=max(0.,(h+4.)/3.); return normalize(vec3(e.xy,e.z+radians(r)/c)); }
vec3 see(vec3 a){ return uE*air(uH*normalize(a+uBeta)); }
uniform vec2 uC,uRes; uniform float uK,uLim,uD,uT,uTw,uExt; out vec4 c; out float sz;
vec3 bv(float x){ x=clamp(x,-.4,2.);
  float T=4600.*(1./(.92*x+1.7)+1./(.92*x+.62)); T/=100.;
  float r=T<=66.?1.:1.292936*pow(T-60.,-.1332);
  float g=T<=66.?clamp(.39008*log(T)-.63184,0.,1.):1.12989*pow(T-60.,-.0755);
  float bl=T>=66.?1.:clamp(.54321*log(T-10.)-1.19625,0.,1.);
  return mix(vec3(1.),vec3(r,g,bl),.85); }
void main(){
  vec3 v=see(a); float alt=dot(vec3(uH[0].z,uH[1].z,uH[2].z),a);
  gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; c=vec4(0.); sz=1.;
  if(v.z<-.75) return;
  vec2 p=uC+uK*v.xy/(1.+v.z);
  float X=1./(max(alt,0.)+.03+.1*exp(-11.*max(alt,0.)));
  float d=uLim-(b.x+uExt*.17*(X-1.));
  float h=fract(sin(dot(a.xy,vec2(127.1,311.7)))*43758.5);
  float tw=uTw*min(.045*X,.30)*(sin(uT*(7.+6.*h)+h*40.)*.6+sin(uT*(13.+5.*h)+h*90.)*.4);
  d+=tw*2.2;
  if(d<=-.4) return;
  float f=clamp((d+.4)/1.5,0.,1.);
  float R=(.66+.20*max(d,0.)+.035*pow(max(d,0.),2.05))*uD;
  sz=max(R*7.,4.); gl_PointSize=min(sz,220.);
  vec3 col=bv(b.y); c=vec4(col,f*f);
  gl_Position=vec4(p/uRes*2.-1.,0.,1.);
}`;
  const STAR_F = `#version 300 es
precision mediump float; in vec4 c; in float sz; out vec4 o;
void main(){ vec2 q=(gl_PointCoord-.5)*2.; float r=length(q); if(r>1.) discard;
  float core=exp(-r*r*26.), halo=.22*exp(-r*6.)*(1.-r);
  float k=smoothstep(8.,30.,sz);
  vec3 col=mix(c.rgb,vec3(1.),core*.65*k)*core*1.35+c.rgb*halo*k; o=vec4(col*c.a,0.); }`;

  const BODY_V = `#version 300 es
in vec2 q; uniform vec2 uP,uRes; uniform float uR,uExt; out vec2 p; void main(){ p=q*uExt; gl_Position=vec4((uP+p*uR)/uRes*2.-1.,0.,1.); }`;
  const BODY_F = `#version 300 es
precision highp float; in vec2 p; out vec4 o;
uniform mat3 uB; uniform vec3 uL,uN; uniform float uR,uFlat,uDim; uniform vec4 uSh; uniform vec3 uSp[4]; uniform int uKind; uniform sampler2D uTex,uRing; // kind 0 planet,1 moon,2 sun,3 saturn
void main(){
  vec2 ax=length(uN.xy)>1e-4?normalize(uN.xy):vec2(0.,1.);
  float k=mix(1.,uFlat,length(uN.xy)); vec2 q=p+ax*dot(p,ax)*(1./k-1.);
  float r=length(q), aa=1.5/uR; float cov=smoothstep(1.+aa*.5,1.-aa*.5,r); vec3 col=vec3(0.);
  if(cov>0.){ float z=sqrt(max(0.,1.-min(r*r,1.))); vec3 n=vec3(q,-z), b=uB*n;
    vec2 t=vec2(atan(b.y,b.x)/6.2831853+.5,.5-asin(clamp(b.z,-1.,1.))/3.14159265);
    vec2 gx=dFdx(t),gy=dFdy(t); gx.x-=floor(gx.x+.5); gy.x-=floor(gy.x+.5);
    col=textureGrad(uTex,t,gx,gy).rgb; float l=dot(n,uL);
    if(uKind==2) col=(col*.35+vec3(.85,.80,.70))*(1.-.45*(1.-z));
    else if(uKind==1){ float s=max(l,0.); float lit=1.75*s/(s+max(z,.05)*.55+.02); if(uSh.z>0.){ float D=distance(q,uSh.xy); float pen=smoothstep(uSh.z,uSh.w,D); float um=smoothstep(uSh.z*.985,uSh.z*1.01,D); vec3 red=vec3(.20,.058,.026)*(.35+.9*D/uSh.z); col=col*lit*mix(red,vec3(.55+.45*pow(pen,.6)),um); } else col=col*lit; col+=.022*texture(uTex,t).rgb; }
    else { col*=1.12*pow(max(l,0.),.75)+.004;
      if(uKind==0) for(int i=0;i<4;i++) if(uSp[i].z>0.) col*=1.-.96*smoothstep(uSp[i].z*1.12+aa,uSp[i].z*.88,distance(p,uSp[i].xy));
      if(uKind==3&&abs(dot(uN,uL))>.001){ float t0=-dot(n,uN)/dot(uL,uN); if(t0>0.){ float rr=length(n+uL*t0); float u=(rr-1.239)/(2.329-1.239); if(u>0.&&u<1.) col*=1.-.75*texture(uRing,vec2(u,.5)).a; } } } }
  vec4 c=vec4(col*cov,cov);
  if(uKind==3&&abs(uN.z)>.004){ float z=-dot(p,uN.xy)/uN.z; vec3 P=vec3(p,z); float rr=length(P), u=(rr-1.239)/(2.329-1.239);
    if(u>0.&&u<1.){ vec4 g=texture(uRing,vec2(u,.5)); float b=dot(P,uL); float d=length(P-uL*b); float sh=b<0.&&d<1.?.12:1.;
      vec3 rc=g.rgb*1.45*sh; if(z<0.) c=vec4(mix(c.rgb,rc,g.a),max(c.a,g.a)); else c=vec4(c.rgb+rc*g.a*(1.-cov),max(c.a,g.a*(1.-cov))); } }
  o=c*uDim;
}`;
  const IMG_V = `#version 300 es
precision highp float; in vec3 a; in vec2 b;
uniform mat3 uH,uE; uniform vec3 uBeta; uniform float uRe; // J2000 -> east,north,up; that -> view; aberration; refraction scale
vec3 air(vec3 e){ float c=length(e.xy); if(c<1e-6||uRe<=0.) return e; float h=degrees(asin(clamp(e.z,-1.,1.))), x=max(h,-1.);
  float r=1.02/tan(radians(x+10.3/(x+5.11)))/60.*uRe; if(h<-1.) r*=max(0.,(h+4.)/3.); return normalize(vec3(e.xy,e.z+radians(r)/c)); }
vec3 see(vec3 a){ return uE*air(uH*normalize(a+uBeta)); }
uniform vec2 uC,uRes; uniform float uK; out vec2 t;
void main(){ vec3 v=see(a); t=b; gl_Position=v.z<-.5?vec4(2.,2.,2.,1.):vec4((uC+uK*v.xy/(1.+v.z))/uRes*2.-1.,0.,1.); }`;
  const IMG_F = `#version 300 es
precision mediump float; in vec2 t; out vec4 o; uniform sampler2D uTex; uniform float uA,uEdge;
void main(){ vec2 e=min(t,1.-t); float f=smoothstep(0.,uEdge,min(e.x,e.y)); vec3 c=max(texture(uTex,t).rgb-.045,0.)*1.05; o=vec4(c*f*uA,0.); }`;

  function prog(v, f) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h));
      gl.attachShader(p, h);
    }
    gl.bindAttribLocation(p, 0, 'q'); gl.bindAttribLocation(p, 0, 'a'); gl.bindAttribLocation(p, 1, 'b');
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }
  const P = { sky: prog(FULL, SKY), ground: prog(FULL, GROUND), star: prog(STAR_V, STAR_F), body: prog(BODY_V, BODY_F), img: prog(IMG_V, IMG_F) };
  const quad = gl.createVertexArray(); gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const tex = {}, sheets = {}; // small photographs share sheets: 'file|x|y|size'
  function texture(url, mip) {
    if (tex[url]) return tex[url];
    const t = tex[url] = { t: gl.createTexture(), ok: false };
    gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    const [file, sx, sy, sw] = url.split('|'), im = sheets[file] ||= Object.assign(new Image(), { src: 'img/' + file.replace(/^img\//, '') });
    const put = () => {
      let src = im; if (sx !== undefined && im.width > +sw) { src = document.createElement('canvas'); src.width = src.height = +sw; src.getContext('2d').drawImage(im, -sx, -sy); } const mx = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
      if (im.width > mx) { src = document.createElement('canvas'); src.width = mx; src.height = im.height * mx / im.width; src.getContext('2d').drawImage(im, 0, 0, src.width, src.height); }
      gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      t.ok = true; t.at = performance.now();
    };
    im.complete && im.width ? put() : im.addEventListener('load', put); return t;
  }
  const bind = (n, t) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t.t); };

  // stars: Float32Array of x,y,z,mag,ci
  function starSet(arr, dyn) {
    const s = { vao: gl.createVertexArray(), buf: gl.createBuffer(), n: arr.length / 5, dyn };
    gl.bindVertexArray(s.vao); gl.bindBuffer(gl.ARRAY_BUFFER, s.buf); gl.bufferData(gl.ARRAY_BUFFER, arr, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12); return s;
  }
  function starUpdate(s, arr) { s.n = arr.length / 5; gl.bindBuffer(gl.ARRAY_BUFFER, s.buf); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW); }
  function starDrop(s) { gl.deleteBuffer(s.buf); gl.deleteVertexArray(s.vao); }

  function image(url, corners) { // corners: 4 unit vectors, bottom-left first
    const ix = [0, 1, 3, 2], uv = [[0, 1], [1, 1], [1, 0], [0, 0]], d = [];
    // subdivide so that wide photographs curve with the sky
    const N = 6, L = (a, b, t) => a + (b - a) * t;
    for (let y = 0; y < N; y++) for (let x = 0; x <= N; x++) for (const k of [0, 1]) {
      const u = x / N, v = (y + k) / N, p = [0, 1, 2].map(i => L(L(corners[0][i], corners[1][i], u), L(corners[3][i], corners[2][i], u), v)), l = Math.hypot(...p);
      const s = [p[0] / l, p[1] / l, p[2] / l, u, 1 - v]; if (x === 0 && k === 0 && y) d.push(...s); d.push(...s); if (x === N && k === 1 && y < N - 1) d.push(...s);
    }
    const o = starSet(new Float32Array(d)); o.url = url; return o;
  }

  let hzTex = null, hzNow = null; for (let i = 3; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); }
  let F = null; // per-frame state from app.js
  const common = p => { gl.useProgram(p.p); gl.uniform2f(p.u.uRes, F.W, F.H); if (p.u.uC) gl.uniform2f(p.u.uC, F.cx, F.H - F.cy); if (p.u.uK) gl.uniform1f(p.u.uK, F.K); if (p.u.uH) { gl.uniformMatrix3fv(p.u.uH, true, F.Hm); gl.uniformMatrix3fv(p.u.uE, true, F.Em); gl.uniform1f(p.u.uRe, F.refr); gl.uniform3fv(p.u.uBeta, F.beta); } };
  const full = p => { common(p); gl.uniformMatrix3fv(p.u.uInvV, true, F.invE); gl.bindVertexArray(quad); };
  return {
    cv, gl, texture, starSet, starUpdate, starDrop, image,
    begin(f) { F = f; if (cv.width !== f.W || cv.height !== f.H) { cv.width = f.W; cv.height = f.H; } gl.viewport(0, 0, f.W, f.H); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); },
    sky(mw, mwK, day, glow, sun, air = 1) {
      const p = P.sky; full(p); gl.uniformMatrix3fv(p.u.uInvJ, true, F.invJ); bind(0, mw); gl.uniform1i(p.u.uMW, 0); gl.uniform1f(p.u.uMWk, mw.ok ? mwK : 0); gl.uniform1f(p.u.uDay, day); gl.uniform1f(p.u.uGlow, glow); gl.uniform1f(p.u.uAir, air); gl.uniform3fv(p.u.uSun, sun);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.BLEND);
    },
    stars(set, n, lim, time, tw, ext) {
      const p = P.star; common(p); gl.blendFunc(gl.ONE, gl.ONE); gl.uniform1f(p.u.uLim, lim); gl.uniform1f(p.u.uD, F.dpr); gl.uniform1f(p.u.uT, time); gl.uniform1f(p.u.uTw, tw); gl.uniform1f(p.u.uExt, ext);
      gl.bindVertexArray(set.vao); gl.drawArrays(gl.POINTS, 0, Math.min(n, set.n));
    },
    photo(o, alpha, edge) { const t = texture(o.url, true); if (!t.ok) return; alpha *= Math.min(1, (performance.now() - t.at) / 500); const p = P.img; common(p); gl.blendFunc(gl.ONE, gl.ONE); bind(0, t); gl.uniform1i(p.u.uTex, 0); gl.uniform1f(p.u.uA, alpha); gl.uniform1f(p.u.uEdge, edge); gl.bindVertexArray(o.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, o.n); },
    body(b) {
      const t = texture('img/' + b.tex + '.jpg', true), r = texture('img/ring.png'); if (!t.ok) return false; const p = P.body; common(p); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      bind(0, t); bind(1, r); gl.uniform1i(p.u.uTex, 0); gl.uniform1i(p.u.uRing, 1); gl.uniform2f(p.u.uP, b.x, F.H - b.y); gl.uniform1f(p.u.uR, b.r); gl.uniform1f(p.u.uExt, b.kind === 3 ? 2.4 : 1.05);
      gl.uniformMatrix3fv(p.u.uB, true, b.B); gl.uniform3fv(p.u.uL, b.L); gl.uniform3fv(p.u.uN, b.N); gl.uniform1f(p.u.uFlat, b.flat); gl.uniform1f(p.u.uDim, b.dim); gl.uniform1i(p.u.uKind, b.kind); gl.uniform4fv(p.u.uSh, b.shadow || [0, 0, 0, 0]); gl.uniform3fv(p.u['uSp[0]'], b.spots || new Float32Array(12));
      gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true;
    },
    ground(a, day) { const p = P.ground; full(p); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(p.u.uA, a); gl.uniform1f(p.u.uDay, day); gl.uniform1i(p.u.uUse, F.hz ? F.hz.length / 2 : 0); if (F.hz) { if (F.hz !== hzNow) { hzNow = F.hz; gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, hzTex ||= gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, F.hz.length / 2, 1, 0, gl.RG, gl.FLOAT, F.hz); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); } gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, hzTex); } gl.uniform1i(p.u.uHz, 2); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  };
})();
