"""Replies shaped like the real services (checked by hand against the live ones on 27 Dec 2026), for tests only. Texts here are placeholders."""
import json,time,re,os,math,sys
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import radar_mock
from urllib.parse import urlparse,parse_qs
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HE="""צדק הוא כוכב הלכת החמישי מהשמש והגדול במערכת השמש. זהו טקסט בדיקה בלבד, והוא מחליף כאן את הערך מוויקיפדיה.
כוכב הלכת מורכב בעיקר ממימן ומהליום, ואין לו פני שטח מוצקים. הוא נמצא במרחק של כמה דקות אור מכדור הארץ, הרבה פחות משנת אור אחת.
שבתאי, שכנו, מוקף מערכת טבעות בולטת.

== מאפיינים פיזיקליים ==
הקוטר גדול פי אחד-עשר מזה של כדור הארץ. האטמוספירה מסודרת ברצועות.

=== הכתם האדום ===
סערה גדולה שנצפית כבר דורות רבים.

== חקר ==
כמה חלליות חלפו לידו, ושתיים נכנסו למסלול סביבו.

== קישורים חיצוניים ==
אסור שיופיע"""
EN="""The object is placeholder text for a test. It stands in for the encyclopedia article and is one light-years sentence long enough to be shown as a lead paragraph.

== Physical characteristics ==
"""+"Placeholder sentence about physical characteristics, for the test only. "*14+"""

== Exploration ==
"""+"Placeholder sentence about exploration, for the test only. "*5+"""

== References ==
must not appear"""
def weather():
    t0=int(time.time()//86400*86400);n=168;w=lambda a,b,p=24,o=0:[round(a+b*math.sin((i+o)/p*6.2832),1) for i in range(n)]
    h={'time':[t0+i*3600 for i in range(n)],'temperature_2m':w(14,4.5,24,-8),'relative_humidity_2m':[int(x) for x in w(66,14,24,4)],'dew_point_2m':w(8.5,1.5),'precipitation_probability':[0 if i<60 else 55 for i in range(n)],'precipitation':[0 if i<60 else .7 for i in range(n)],'apparent_temperature':w(13,4.5,24,-8),'wind_direction_10m':[290]*n,'surface_pressure':w(1011,2,60),'cloud_cover':[int(max(0,min(100,x))) for x in w(34,38,31)],'cloud_cover_low':[int(max(0,x)) for x in w(8,8,31)],'cloud_cover_mid':[int(max(0,x)) for x in w(12,12,31)],'cloud_cover_high':[int(max(0,x)) for x in w(24,24,31)],'visibility':[int(x) for x in w(22000,5000)],'wind_speed_10m':w(9,5),'wind_gusts_10m':w(17,8),'wind_speed_250hPa':w(120,40,50),'uv_index':[max(0,x) for x in w(0,3.4,24,-6)],'weather_code':[(0 if x<25 else 2 if x<65 else 3) if i<60 else 61 for i,x in enumerate(w(34,38,31))]}
    return {'latitude':32,'longitude':34.7,'utc_offset_seconds':7200,'current':{'time':int(time.time()//900*900),'interval':900,'temperature_2m':16.4,'apparent_temperature':15.2,'weather_code':2,'is_day':0,'relative_humidity_2m':64,'wind_speed_10m':8.2,'wind_direction_10m':292},'hourly':h,'daily':{'time':[t0+i*86400 for i in range(7)],'weather_code':[2,0,61,80,3,1,0],'temperature_2m_max':[19,20,16,15,17,18,19],'temperature_2m_min':[10,9,11,9,8,8,9],'precipitation_probability_max':[0,5,80,60,20,5,0]}}
def reply(url):
    u=urlparse(url);q=parse_qs(u.query);h=u.hostname or ''
    if h.endswith('rainviewer.com'): return radar_mock.reply(url)
    if h=='api.open-meteo.com' and 'models=' in u.query: return 200,'application/json',json.dumps(radar_mock.models(weather()))
    if h=='api.open-meteo.com' and 'forecast' in u.path: return 200,'application/json',json.dumps(weather())
    if h.endswith('wikipedia.org'):
        t=q.get('titles',[''])[0].split('|')
        if 'langlinks' in q['prop'][0]:
            main=t[-1];P=[{'title':x,'missing':True} for x in t[:-1]];P.append({'title':main,'description':'Fifth planet, star or nebula','pageimage':'Test_main.jpg','thumbnail':{'source':'https://upload.wikimedia.org/a/960px-Test_main.jpg','width':960,'height':960},'langlinks':[{'lang':'he','title':'ערך'}],'canonicalurl':'https://en.wikipedia.org/wiki/X'});return 200,'application/json',json.dumps({'query':{'pages':P}})
        if q.get('generator')==['images']:
            mk=lambda n,d,l='CC BY 4.0',w=1800,m='image/jpeg':{'title':'File:'+n,'imageinfo':[{'url':'https://upload.wikimedia.org/a/'+n.replace(' ','_'),'thumburl':'https://upload.wikimedia.org/a/960px-'+n.replace(' ','_'),'thumbwidth':960,'thumbheight':720,'width':w,'height':1200,'mime':m,'descriptionurl':'https://commons.wikimedia.org/wiki/File:X','extmetadata':{'LicenseShortName':{'value':l},'Artist':{'value':'<a href="x" onclick="window.__x=1">ESO</a><img src=x onerror="window.__x=1">'},'ImageDescription':{'value':d}}}]}
            return 200,'application/json',json.dumps({'query':{'pages':[mk('Test main.jpg','The object in visible light'),mk('Impression.jpg','Artist impression of the surface'),mk('Fair.jpg','x','Fair use'),mk('Small.png','tiny',w=200),mk('Icon.svg','icon',m='image/svg+xml')]}})
        return 200,'application/json',json.dumps({'query':{'pages':[{'title':t[0],'extract':HE if h.startswith('he') else EN,'fullurl':'https://he.wikipedia.org/wiki/X'}]}})
    if h=='images-api.nasa.gov':
        n=q['q'][0];I=lambda i,t,d:{'data':[{'title':t,'description':d,'nasa_id':i,'center':'JPL','date_created':'2016-07-12T00:00:00Z','secondary_creator':'NASA/JPL-Caltech'}],'links':[{'href':f'https://images-assets.nasa.gov/image/{i}/{i}~medium.jpg','render':'image','width':1280,'height':960},{'href':f'https://images-assets.nasa.gov/image/{i}/{i}~thumb.jpg','render':'image','width':640,'height':480}]};return 200,'application/json',json.dumps({'collection':{'items':[I('P1',n+' in infrared','Seen in infrared light'),I('P2','Artemis rollout','not relevant'),I('P3','Clouds of '+n,'A mosaic of several frames')]}})
    if h in('upload.wikimedia.org','images-assets.nasa.gov'):
        f=['m42.jpg','m31.jpg','ngc7000.jpg','m51.jpg','m45.jpg'][sum(map(ord,u.path))%5];return 200,'image/jpeg',open(f'{ROOT}/img/{f}','rb').read()
    return None
def install(page,log=None):
    def f(r):
        x=reply(r.request.url)
        if log is not None: log.append(r.request.url)
        r.fulfill(status=x[0],content_type=x[1],body=x[2],headers={'Access-Control-Allow-Origin':'*'}) if x else r.abort()
    page.route(re.compile(r'https://(api\.open-meteo\.com|.*rainviewer\.com|.*wikipedia\.org|.*wikimedia\.org|images-api\.nasa\.gov|images-assets\.nasa\.gov)/.*'),f)
