#!/bin/bash
# Usage: android/build.sh [versionCode] [versionName]
# Without Gradle. Two editions from one source:
#   direct  observatory-release.apk (and -debug)  from GitHub, updates itself
#   play    observatory-play.aab, observatory-play.apk  for Google Play, which forbids self-updating
set -euo pipefail
CODE=${1:-1}; NAME=${2:-1.0.$CODE}
[[ $CODE =~ ^[1-9][0-9]*$ && $NAME =~ ^[0-9A-Za-z._-]+$ ]] || { echo "versionCode must be a positive integer" >&2; exit 2; }
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(dirname "$HERE"); OUT=$ROOT/release; B=$HERE/build; SRC=$HERE/app/src
SDK=${ANDROID_SDK:-/usr/lib/android-sdk}; JAR=${SKY_JAR:-$HOME/sky-build/android-36.jar}   # code: API 36
RES=${SKY_RES:-$HOME/sky-build/android-33.jar}   # attributes: this aapt2 cannot read the tables of API 34 and later
KEYS=${SKY_KEYS:-$HOME/sky-build/keys}; KS=$KEYS/sky.jks; PASS=$KEYS/sky.pass; ALIAS=sky
REPO=$(cat "$HERE/REPO"); [[ $REPO =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || { echo "android/REPO must hold owner/name" >&2; exit 2; }
PKG=app.sky.observatory; MIN=26; TARGET=36
[[ -d $ROOT/brand/res ]] || { echo "brand/res is missing" >&2; exit 1; }
rm -rf "$B"; mkdir -p "$B"/{gen,res,direct,play,channel/app/sky/observatory} "$OUT"

# 1. Signing key: made once, outside the repository. Losing it means updates can no longer be installed over the app.
if [[ ! -f $KS ]]; then
  (umask 077; mkdir -p "$KEYS"
   [[ -f $PASS ]] || head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > "$PASS"
   keytool -genkeypair -keystore "$KS" -storetype PKCS12 -storepass:file "$PASS" -alias $ALIAS \
     -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 10950 -dname "CN=Sky Above" 2>/dev/null)
  echo "New signing key: $KS"
fi

# 2. Web app
"$HERE/copy_www.sh" "$B/assets/www"
mkdir -p "$B/assets-play"; cp -r "$B/assets/www" "$B/assets-play/www"; python3 -I "$HERE/play_www.py" "$B/assets-play/www"

# 3. Resources, then R.java, then code
aapt2 compile --dir "$SRC/main/res" -o "$B/res/main.zip"
aapt2 compile --dir "$ROOT/brand/res" -o "$B/res/brand.zip"
aapt2 compile --dir "$SRC/debug/res" -o "$B/res/debug.zip"
printf 'package app.sky.observatory;\n\n/** Written by build.sh from android/REPO. */\nfinal class Channel {\n    static final String REPO = "%s", LIST = "https://raw.githubusercontent.com/" + REPO + "/updates/update.json";\n\n    private Channel() {}\n}\n' "$REPO" > "$B/channel/app/sky/observatory/Channel.java"
manifest() { # $1 applicationId, $2 file, $3 edition
  sed -e "s|<manifest |<manifest package=\"$PKG\" |" -e "s|\${applicationId}|$1|g" "$SRC/main/AndroidManifest.xml" > "$2"
  [[ $3 = play ]] || python3 -I "$HERE/merge_manifest.py" "$2" "$SRC/$3/AndroidManifest.xml"
}
link() { # $1 edition, $2 applicationId, $3 output, rest: extra options
  local ed=$1 id=$2 out=$3; shift 3
  manifest "$id" "$B/manifest-$id-$ed.xml" "$ed"
  aapt2 link -I "$RES" --manifest "$B/manifest-$id-$ed.xml" --rename-manifest-package "$id" --custom-package $PKG \
    --min-sdk-version $MIN --target-sdk-version $TARGET --compile-sdk-version-code 36 --compile-sdk-version-name 16 --version-code "$CODE" --version-name "$NAME" \
    --auto-add-overlay -o "$out" "$B/res/main.zip" "$B/res/brand.zip" "$@"
}
link direct $PKG "$B/release.ap_" --java "$B/gen"
link direct $PKG.debug "$B/debug.ap_" --debug-mode -R "$B/res/debug.zip"
link play $PKG "$B/play.ap_"
link play $PKG "$B/proto.zip" --proto-format

compile() { # fails on errors, hides the JVM's option banner
  javac --release 8 -encoding UTF-8 -Xlint:all,-options,-deprecation,-serial,-classfile "$@" 2> "$B/javac.log" \
    || { cat "$B/javac.log" >&2; exit 1; }
  grep -v '^Picked up' "$B/javac.log" || true
}
for ed in direct play; do
  mkdir -p "$B/$ed/classes"
  compile -cp "$JAR" -d "$B/$ed/classes" $(find "$SRC/main/java" "$SRC/$ed/java" "$B/gen" "$B/channel" -name '*.java')
  dalvik-exchange --dex --min-sdk-version=$MIN --output="$B/$ed/classes.dex" "$B/$ed/classes"
done

# 4. APKs and bundle
python3 -I "$HERE/pack.py" "$B"
for v in release debug play; do
  zipalign -p -f 4 "$B/$v.apk" "$B/$v-aligned.apk"
  apksigner sign --ks "$KS" --ks-key-alias $ALIAS --ks-pass "file:$PASS" --min-sdk-version $MIN \
    --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false \
    --out "$OUT/observatory-$v.apk" "$B/$v-aligned.apk"
done
jarsigner -keystore "$KS" -storepass:file "$PASS" -sigalg SHA256withRSA -digestalg SHA-256 \
  -signedjar "$OUT/observatory-play.aab" "$B/play.aab" $ALIAS >/dev/null
rm -f "$OUT/observatory-release.aab"; ls -l "$OUT"
