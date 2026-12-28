"""The files that widgets draw, in a folder where plain Java can read them (it knows no WebP, so those become PNG)."""
import os,shutil,sys
from PIL import Image
S=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))+'/';W=sys.argv[1]+'/'
for d in('fonts','img/w'): shutil.copytree(S+d,W+d,dirs_exist_ok=True)
os.makedirs(W+'img/b',exist_ok=True)
for f in os.listdir(S+'img'):
    if f.endswith('.jpg'): shutil.copy(S+'img/'+f,W+'img/'+f)
for f in os.listdir(S+'img/b'): Image.open(S+'img/b/'+f).convert('RGBA').save(W+'img/b/'+f+'.png',compress_level=1)
