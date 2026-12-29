#!/bin/bash
# Builds the Windows installer on Linux: release/Sky-Above-Setup-<version>.exe. Needs node, npm, python3 (Pillow) and makensis.
set -euo pipefail
cd "$(dirname "$0")"; V=$(sed -n "s/.*APP_VERSION = '\([0-9.]*\)'.*/\1/p" ../main.js | head -1); EL=45.8.2; B=build; C=${SKY_WIN_CACHE:-$HOME/.cache/sky-win}
mkdir -p "$C" ../release; [[ -d $C/node_modules/resedit ]] || (cd "$C"; echo '{}' > package.json; npm i --silent --ignore-scripts resedit@2.0.3)
Z=$C/electron-v$EL-win32-x64.zip; U=https://github.com/electron/electron/releases/download/v$EL
[[ -f $Z ]] || curl -fsSL -o "$Z" "$U/$(basename "$Z")"; curl -fsSL "$U/SHASUMS256.txt" | grep " \*\?$(basename "$Z")\$" | sed "s# \*\?electron# $C/electron#" | sha256sum -c - >/dev/null
rm -rf $B; mkdir -p $B/app $B/pkg; unzip -q "$Z" -d $B/app; mv $B/app/electron.exe "$B/app/Sky Above.exe"; rm -f $B/app/resources/default_app.asar; find $B/app/locales -name '*.pak' ! -name 'en-US.pak' ! -name 'he.pak' -delete; mv $B/app/LICENSE $B/app/LICENSE.electron.txt
W=$B/app/resources/app; mkdir -p $W; cp main.js preload.js $W/; sed "s/\"0.0.0\"/\"$V\"/" package.json > $W/package.json; ../android/copy_www.sh "$PWD/$W/www" >/dev/null; python3 -I ../android/play_www.py "$PWD/$W/www"; cp ../LICENSE $B/app/LICENSE.txt
python3 -I - "$PWD/../brand/play-store-icon.png" "$PWD/$B" <<'P'
import sys
from PIL import Image
i = Image.open(sys.argv[1]).convert('RGBA'); i.resize((256, 256), Image.LANCZOS).save(sys.argv[2] + '/icon.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]); i.resize((256, 256), Image.LANCZOS).save(sys.argv[2] + '/app/resources/app/icon.png')
P
NODE_PATH=$C/node_modules node brand.js "$B/app/Sky Above.exe" $B/icon.ico "$V" "$C"
makensis -V2 -DVERSION="$V" -DSIZE="$(du -sk $B/app | cut -f1)" installer.nsi; mv "$B/setup.exe" "../release/Sky-Above-Setup-$V.exe"; ls -la "../release/Sky-Above-Setup-$V.exe"; sha256sum "../release/Sky-Above-Setup-$V.exe"
