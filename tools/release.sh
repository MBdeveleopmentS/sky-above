#!/bin/bash
# Publishes a new version. Phones that have the direct edition find it at their next opening and download it.
# Usage: tools/release.sh <versionCode> <versionName> <notes.json>
#   notes.json: {"he": ["..."], "en": ["..."]}, up to six short lines in each language
# Puts the APK and update.json on the branch "updates". That branch holds only the last two versions and is written anew each time,
# so that old 31 MB files do not pile up in the history. Nothing else is force-pushed.
set -euo pipefail
CODE=${1:?versionCode}; NAME=${2:?versionName}; NOTES=$(realpath "${3:?notes.json}")
cd "$(dirname "$0")/.."; REPO=$(cat android/REPO); REMOTE=${SKY_REMOTE:-https://github.com/$REPO.git}; RAW=https://raw.githubusercontent.com/$REPO/updates
[[ $REPO != example/* ]] || { echo "Set android/REPO first" >&2; exit 2; }
grep -q "APP_VERSION = '$NAME'" main.js || { echo "APP_VERSION in main.js is not $NAME" >&2; exit 2; }
[[ -z $(git status --porcelain) ]] || { echo "Commit first: the published source must match the APK" >&2; exit 2; }
WHO=$(git config user.name); MAIL=$(git config user.email); [[ $MAIL == *@users.noreply.github.com ]] || { echo "Set git user.email to the GitHub noreply address, so that no private address is published" >&2; exit 2; }
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
OLD=0; HAS=$(git ls-remote --heads "$REMOTE" updates); if [[ -n $HAS ]]; then git clone -q --depth 1 -b updates "$REMOTE" "$W/old"; OLD=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["versionCode"])' "$W/old/update.json"); fi
[[ $CODE -gt $OLD ]] || { echo "versionCode must be above $OLD" >&2; exit 2; }
android/build.sh "$CODE" "$NAME" >/dev/null
mkdir "$W/new"; A=sky-above-$NAME.apk; cp release/observatory-release.apk "$W/new/$A"; cp "$W/new/$A" "$W/new/sky-above.apk"   # the fixed name is for the download button
[[ $OLD = 0 ]] || cp "$W/old/$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["apk"].rsplit("/",1)[1])' "$W/old/update.json")" "$W/new/"
python3 - "$CODE" "$NAME" "$RAW/$A" "$W/new/$A" "$NOTES" "$W/new" <<'P'
import sys, json, hashlib, os
code, name, url, apk, notes, out = sys.argv[1:]
n = json.load(open(notes, encoding="utf-8")); assert n["he"] and n["en"]
b = open(apk, "rb").read()
json.dump({"versionCode": int(code), "versionName": name, "minSdk": 26, "apk": url, "size": len(b), "sha256": hashlib.sha256(b).hexdigest(), "notes": n}, open(out + "/update.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
open(out + "/README.md", "w", encoding="utf-8").write("[%s](%s)\n\nWritten by `tools/release.sh`. The app reads `update.json` from here.\n" % (os.path.basename(apk), url))
P
[[ ! -f $W/old/windows.json ]] || cp "$W/old/windows.json" "$W/new/"   # the Windows app looks here
cd "$W/new"; git init -q -b updates; git add .; git -c user.name="$WHO" -c user.email="$MAIL" commit -qm "Version $NAME"
git push -q --force "$REMOTE" updates
echo "Published $NAME ($CODE): $RAW/$A"
