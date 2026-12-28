from PIL import Image;import numpy as np
from scipy.optimize import least_squares
a=np.asarray(Image.open('source.png').convert('L')).astype(float)
def pk(v,off,t=22):
    o=[];i=0
    while i<len(v):
        if v[i]>t:
            j=i
            while j<len(v) and v[j]>t:j+=1
            s=v[i:j]
            if j-i>=3:o.append((off+i+(np.arange(j-i)*s).sum()/s.sum(),np.median(np.sort(s)[-3:]),s.sum()/s.max()))
            i=j
        else:i+=1
    return o
L=[[] for _ in range(22)]
for x in range(560,800,4):
    top=int(600-np.sqrt(293**2-(x-801)**2))+6;bot=int(600+np.sqrt(293**2-(x-801)**2))-6
    p=[q for q in pk(a[max(440,top):bot,x],max(440,top)) if q[2]<13]
    for k,q in enumerate(p[:20]): L[k].append((x,)+q)
R=[]
for k in range(19):
    q=np.array(L[k])
    f=lambda p:np.hypot((q[:,0]-p[0]),(q[:,1]-p[1]))-p[2]
    s=least_squares(f,[575+k*9.5,840+k*6,372-k*11],loss='soft_l1');R.append([*s.x,np.median(q[:,2]),np.median(q[:,3])]);print(k,len(q),np.round(R[-1],1),'rms',round(float(np.median(abs(s.fun))),2))
