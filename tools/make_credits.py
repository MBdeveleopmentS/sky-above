"""data/credits.json: who made each bundled deep-sky photograph, and its licence, from Stellarium's CREDITS.md. Usage: python3 tools/make_credits.py <stellarium folder>"""
import json,re,sys,os
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));S=sys.argv[1]
T=json.load(open(R+'/data/dso.json'))['t'];md=open(S+'/CREDITS.md').read();md=md[md.index('4. Graphics'):]
E=[re.sub(r'\s+',' ',x) for x in re.split(r'\n\s*4\.\d+[a-z]?\s',md)[1:]]
def lic(t):
    m=re.search(r'License: (.*)',t)  # NGC 2237 is Stellarium's NGC2244, under 4.58;t=m[1] if m else ''
    for a,b in(('CC0','CC0'),('ublic domain','Public domain'),('ShareAlike 4','CC BY-SA 4.0'),('Share Alike 4','CC BY-SA 4.0'),('Share Alike 3','CC BY-SA 3.0'),('ShareAlike 3','CC BY-SA 3.0'),('Share Alike 2.5','CC BY-SA 2.5'),('Attribution 4','CC BY 4.0'),('Attribution 3','CC BY 3.0'),('Attribution 2.0','CC BY 2.0'),('use the image freely','free to use and change with credit')):
        if a in t: return b
    return None
out={};miss=[]
for k,v in T.items():
    c=v[2];o=k.replace(' ','');o='LMC' if o[:3]=='LMC' else 'SMC' if o[:3]=='SMC' else {'M45':'(?:M45|the Pleiades)'}.get(o,o)
    hit=[t for t in E if re.search(r'\b'+o+r'\b',t.split('License')[0])]
    if not hit and k[0]=='M' and 'Grasslands' in c: hit=[E[[i for i,t in enumerate(E) if 'Grasslands' in t][0]]]
    L=[lic(t) for t in hit];l=next((x for x in L if x is not None),None)
    if l is None: miss.append((k,c,[t[:160] for t in hit]))
    out.setdefault((c,l or ''),[]).append(o.replace('(?:M45|the Pleiades)','M45'))
json.dump([[a,l,sorted(set(o),key=lambda x:(x[0],int(re.sub(r'\D','',x) or 0)))] for (a,l),o in sorted(out.items(),key=lambda x:-len(x[1]))],open(R+'/data/credits.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(out),'authors;',len(miss),'without a licence line:',*miss,sep='\n')
