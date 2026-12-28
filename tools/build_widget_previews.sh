#!/bin/bash
# The pictures that the phone's widget list shows, drawn by the widgets' own code (Faces.java) with the example data in test/widgets/. Also checks many sizes.
# Usage: tools/build_widget_previews.sh [folder for pictures of every size, to look at]
set -euo pipefail
R=$(cd "$(dirname "$0")/.." && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; S=$R/android/app/src/main; LOOK=${1:-}
python3 "$R/test/widgets/www.py" "$T/www"
mkdir -p "$T/c"; javac --release 8 -Xlint:-options -encoding UTF-8 -d "$T/c" "$S"/java/app/sky/observatory/{Json,Pen,Faces}.java "$R/android/test/WidgetShots.java" 2>&1 | grep -v '^Picked up' || true
shots() { java -Dstyle=${STYLE:-0} -Dbutton=${BUTTON:-0} -Djava.awt.headless=true -cp "$T/c" app.sky.observatory.WidgetShots "$T/www" "$@" 2>&1 | grep -v '^Picked up'; }
W=$R/test/widgets; NOW=$(cat "$W/now")
P="forecast:forecast:340:172 rain:rain:340:118 tonight:tonight:340:196 moon:moon:160:172 sky:sky:250:250 article:article:340:250:30 station:station:300:100 event:event:170:170 days:days:340:250"
for l in he en; do
  [[ $l = he ]] || P=${P/250:30/250:11}
  mkdir -p "$T/$l"; shots "$W/$l.json" "$W/weather.json" "$W/rain.json" "$NOW" "$T/$l" $P
  d=$S/res/drawable$([[ $l = he ]] && echo -iw || true)-nodpi; mkdir -p "$d"
  python3 -c "import sys;from PIL import Image
for k in sys.argv[3:]:
    k=k.split(':')[0];i=Image.open(f'{sys.argv[1]}/{k}.png');i.resize((i.width*3//4,i.height*3//4),Image.LANCZOS).save(f'{sys.argv[2]}/w_{k}.webp',quality=88,method=6)" "$T/$l" "$d" $P
done
# every kind from the smallest size to the largest, day and night, with and without data
mkdir -p "$T/all"; A=
for k in forecast rain tonight moon sky article station event days; do for z in 56:48 76:84 110:48 110:172 165:76 165:172 250:56 250:250 300:100 340:84 340:118 340:172 340:260 340:380 600:200 700:700; do A="$A ${k}_${z/:/x}:$k:$z:3"; done; done
for l in he en; do for h in 0 5 13 40 400; do mkdir -p "$T/all/$l-$h"; shots "$W/$l.json" "$W/weather.json" "$W/rain.json" $((NOW + h * 3600000)) "$T/all/$l-$h" $A; done; done
mkdir -p "$T/all/none" "$T/all/light"; shots - - - "$NOW" "$T/all/none" $A
STYLE=1 shots "$W/he.json" "$W/weather.json" "$W/rain.json" "$NOW" "$T/all/light" $A
[[ -z $LOOK ]] || cp -r "$T"/all/. "$LOOK"
