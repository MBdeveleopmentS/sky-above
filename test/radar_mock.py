"""Radar replies for tests: a made-up shower that moves east at 45 km/h, or picture files from a folder in SKY_RADAR. The five-model reply too."""
import io,json,math,os,time,re
import numpy as np
from PIL import Image
PAL=re.search(r"PAL = '([^']*)'",open(os.path.dirname(os.path.abspath(__file__))+'/../nowcast.js').read())[1].split()
LUT=np.zeros((256,4),np.uint8);LUT[8]=(150,140,110,110)
for i,c in enumerate(PAL): LUT[15+i]=[int(c[k:k+2],16) for k in(0,2,4)]+[255]
mode={'v':'coming'}  # coming, raining, dry, none, down
def shower(age):
    """dBZ picture, age minutes ago. The rain is a disc of 9 km radius that reaches the middle in 25 minutes (coming) or stands over it (raining)."""
    y,x=np.mgrid[0:512,0:512];km=.519;v=45/60;d0={'coming':-(9+25*v),'raining':2}.get(mode['v'],-900);z=np.zeros((512,512),np.uint8)
    for cx,cy,r in((d0,0,9),(-70,40,12),(-60,-55,7),(30,60,8)):
        if mode['v']=='dry' and abs(cy)<30: continue
        q=np.hypot((x-256)*km-(cx-age*v),(y-256)*km-cy)/r;z=np.maximum(z,np.where(q<1,(38-16*q**2),np.where(q<1.25,8,0)).astype(np.uint8))
    return z
def reply(url):
    if mode['v']=='down': return None
    t0=int(time.time()//600*600)
    if 'weather-maps.json' in url: return 200,'application/json',json.dumps({'version':'2.0','host':'https://tilecache.rainviewer.com','radar':{'past':[{'time':t0-600*(12-i),'path':f'/v2/radar/f{i}'} for i in range(13)],'nowcast':[]}})
    if '/coverage/' in url: a=np.zeros((512,512,4),np.uint8);a[...,3]=255 if mode['v']=='none' else 0
    else:
        i=int(re.search(r'/radar/f(\d+)/',url)[1]);d=os.environ.get('SKY_RADAR')
        if d: return 200,'image/png',open(f'{d}/{i}.png','rb').read()
        a=LUT[shower((12-i)*10+(time.time()-t0)/60)]
    b=io.BytesIO();Image.fromarray(a,'RGBA').save(b,'PNG');return 200,'image/png',b.getvalue()
def models(w):
    h=w['hourly'];o={'time':h['time']}
    for k,m in enumerate(('ecmwf_ifs025','icon_seamless','gfs_seamless','meteofrance_seamless','ukmo_seamless')):
        o['precipitation_'+m]=[(.6+.3*k if i>=60 and i<72 else 0) for i in range(len(h['time']))];o['cloud_cover_'+m]=[min(100,c+k*3) for c in h['cloud_cover']];o['temperature_2m_'+m]=[round(t+(k-2)*.4,1) for t in h['temperature_2m']]
    return {'hourly':o}
