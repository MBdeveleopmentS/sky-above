"""Small lit spheres for lists, made from the app's own surface maps. Run: python3 tools/make_thumbs.py -> img/b/*.webp"""
import numpy as np,os
from PIL import Image
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));O=R+'/img/b';os.makedirs(O,exist_ok=True);N=360
SRC={'Sun':'sun.jpg','Moon':'moon.jpg','Mercury':'mercury.jpg','Venus':'venus.jpg','Mars':'mars.jpg','Jupiter':'jupiter.jpg','Saturn':'saturn.jpg','Uranus':'uranus.jpg','Neptune':'neptune.jpg','Pluto':'x3d_pluto.jpg','Io':'x3d_io.jpg','Europa':'x3d_europa.jpg','Ganymede':'x3d_ganymede.jpg','Callisto':'x3d_callisto.jpg','Ceres':'x3d_ceres.jpg','Earth':'earth_day.jpg'}
ring=np.asarray(Image.open(R+'/img/ring.png').convert('RGBA'),float)[0]/255
def tex(a,u,v):
    h,w,_=a.shape;x=(u%1)*w-.5;y=np.clip(v*h-.5,0,h-1.001);x0=np.floor(x).astype(int);y0=np.floor(y).astype(int);fx=(x-x0)[...,None];fy=(y-y0)[...,None];g=lambda i,j:a[np.clip(j,0,h-1),i%w];return (g(x0,y0)*(1-fx)+g(x0+1,y0)*fx)*(1-fy)+(g(x0,y0+1)*(1-fx)+g(x0+1,y0+1)*fx)*fy
for n,f in SRC.items():
    im=Image.open(R+'/img/'+f).convert('RGB');im.thumbnail((2048,2048));a=(np.asarray(im,float)/255)**2.2
    s=N*2;half=1.04 if n!='Saturn' else 2.3;ax=(np.arange(s)+.5)/s*2*half-half;X,Y=np.meshgrid(ax,-ax);r2=X*X+Y*Y;m=r2<1;Z=np.sqrt(np.clip(1-r2,0,1));t=np.radians(24 if n=='Saturn' else 6)
    y=Y*np.cos(t)+Z*np.sin(t);z=Z*np.cos(t)-Y*np.sin(t);lon={'Moon':0,'Jupiter':.55,'Mars':.2,'Earth':.12}.get(n,.3);u=np.arctan2(X,z)/6.2831853+.5+lon;v=.5-np.arcsin(np.clip(y,-1,1))/np.pi;c=tex(a,u,v)
    if n=='Sun': c=c*(.3+.7*Z[...,None]**.6)*np.array([1.,.74,.42])*1.05
    else:
        L=np.array([-.52,.34,.78]);L/=np.linalg.norm(L);d=np.clip(X*L[0]+Y*L[1]+Z*L[2],0,1);c=c*(d[...,None]**.85)*1.35+c*.012
    c=np.clip(c,0,1)**(1/2.2);A=m.astype(float)
    if n=='Saturn':
        k=np.sin(t);yy=Y/k;rr=np.sqrt(X*X+yy*yy);q=(rr-1.239)/(2.27-1.239);on=(q>0)&(q<1);R_=ring[np.clip((q*255).astype(int),0,255)];front=(Y<0)|~m;al=np.where(on&front,R_[...,3],0);sh=np.where((Y>0)&(X>0)&(np.abs(yy)>0)&(X<.98)&on&(yy<1.9),.35,1.);col=R_[...,:3]*(.92*sh)[...,None];c=c*(1-al[...,None])+col*al[...,None];A=np.maximum(A,al)
    out=np.dstack([c,A]);im=Image.fromarray((np.clip(out,0,1)*255).astype('uint8'),'RGBA');p=np.asarray(im,float);p[...,:3]*=p[...,3:]/255;im=Image.fromarray(p.astype('uint8'),'RGBA').resize((N,N),Image.LANCZOS);p=np.asarray(im,float);al=np.maximum(p[...,3:],1);p[...,:3]=np.clip(p[...,:3]/al*255,0,255);Image.fromarray(p.astype('uint8'),'RGBA').save(f'{O}/{n}.webp',quality=86,method=6)
