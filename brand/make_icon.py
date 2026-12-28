"""Vector masters of the supplied icon (source.png), traced: 21 circles fitted to the original lines."""
import sys,json,os
import cairosvg
C=[(573.3,840.1,370.5,8.9),(583.7,847.3,357.9,8.6),(594,854.6,345.6,8.3),(604.3,862,333.5,8),(614.5,869.4,321.5,7.8),(624.6,876.6,309.4,7.6),(634.5,884.4,298.1,7.4),(644.4,891.7,286.4,7.1),(654.1,898.9,275,7),(663.7,906.5,264,6.7),(673.2,913.8,253,6.5),(682.5,921.5,242.7,6.3),(691.6,928.9,232.3,6.1),(700.6,937.6,223.5,5.8),(709.2,948,216.7,5.6),(717.9,959.6,211.3,5.3),(726.2,969.6,204.7,5.1),(734.8,984.1,202.9,4.8),(743.2,997.2,200.2,4.4),(752,1008,200,4.2),(757,1012,201,3.2)]
G=[255,252,240,226,212,199,186,174,161,149,136,123,111,99,87,74,62,49,36,24,13]
STAR="M915.3 432C916.4 432 917 433.3 917.4 435L921.4 449.500C922.7 453 923.5 453.7 927 454.800L941.5 458.800C943.4 459.3 944.5 459.8 944.5 460.700C944.5 461.7 943.4 462.2 941.5 462.700L927 466.500C923.5 467.6 922.7 468.5 921.4 472L917.4 486.800C917 488.5 916.4 489.8 915.3 489.800C914.3 489.8 913.7 488.5 913.3 486.800L909.3 472C908.1 468.5 907.3 467.6 903.8 466.500L889.2 462.700C887.3 462.2 886.5 461.7 886.5 460.700C886.5 459.8 887.3 459.3 889.2 458.800L903.8 454.800C907.3 453.7 908.1 453 909.3 449.500L913.3 435C913.7 433.3 914.3 432 915.3 432Z"
def lines(mono=False,keep=None):
    o=''
    for i in reversed(range(21)):
        if keep and i not in keep: continue
        x,y,r,w=C[i]; g=G[i]
        o+=f'<circle cx="{x}" cy="{y}" r="{r}" stroke-width="{w}" stroke="'+('#fff" stroke-opacity="%.2f"'%(g/255) if mono else f'rgb({g},{g},{g})"')+'/>'
    return f'<g fill="none">{o}</g>'
CX,CY,R=801,600,293.5
def svg(body,vb,defs=''): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{defs}{body}</svg>'
clip=f'<defs><clipPath id="c"><circle cx="{CX}" cy="{CY}" r="{R}"/></clipPath></defs>'
box=f'{CX-R} {CY-R} {2*R} {2*R}'
star=f'<path d="{STAR}" fill="#fff"/>'
# adaptive layers are 108 units with a 72 unit mask circle: the original circle becomes that mask
A=R*108/72; abox=f'{CX-A} {CY-A} {2*A} {2*A}'
if __name__=='__main__':
    W=lambda n,s:open(n,'w').write(s)
    W('icon.svg',svg(f'<circle cx="{CX}" cy="{CY}" r="{R}"/><g clip-path="url(#c)">{lines()}</g>{star}',box,clip))
    W('adaptive-foreground.svg',svg(lines()+star,abox)); W('adaptive-background.svg',svg('<path d="M0 0H108V108H0Z"/>','0 0 108 108'))
    K=[0,3,6,9,12,15,18]
    W('monochrome.svg',svg(lines(True)+star,abox))
    # small sizes: fewer, thicker lines and a larger star
    n=''.join(f'<circle cx="{C[i][0]}" cy="{C[i][1]}" r="{C[i][2]}" stroke="#fff" stroke-opacity="{o}" stroke-width="{w}"/>' for i,w,o in((0,42,1),(5,28,1),(10,24,1)))
    W('notification.svg',svg(f'<g clip-path="url(#c)" fill="none">{n}</g><g transform="translate(915.3 460.7) scale(3.1) translate(-915.3 -460.7)">{star}</g>',box,clip))
    P=lambda s,o,w:(os.makedirs(os.path.dirname(o) or '.',exist_ok=True),cairosvg.svg2png(url=s,write_to=o,output_width=w,output_height=w))
    P('icon.svg','icon-1024.png',1024); P('adaptive-foreground.svg','adaptive-foreground.png',1024)
    W('store.svg',svg('<path d="M0 0H2000V2000H0Z"/>'+lines()+star,box)); P('store.svg','play-store-icon.png',512)
    for d,k in dict(mdpi=1,hdpi=1.5,xhdpi=2,xxhdpi=3,xxxhdpi=4).items():
        m=f'res/mipmap-{d}/ic_launcher'
        P('icon.svg',m+'.png',int(48*k));P('icon.svg',m+'_round.png',int(48*k));P('adaptive-foreground.svg',m+'_foreground.png',int(108*k));P('adaptive-background.svg',m+'_background.png',int(108*k));P('monochrome.svg',m+'_monochrome.png',int(108*k));P('notification.svg',f'res/drawable-{d}/ic_notify.png',int(24*k));P('icon.svg',f'res/drawable-{d}/ic_splash.png',int(160*k))
    os.makedirs('res/mipmap-anydpi-v26',exist_ok=True)
    x='<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@mipmap/ic_launcher_background"/>\n  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n  <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n</adaptive-icon>\n'
    for n in('ic_launcher','ic_launcher_round'): W(f'res/mipmap-anydpi-v26/{n}.xml',x)
