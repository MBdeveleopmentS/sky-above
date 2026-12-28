#!/bin/bash
# Copies the web app into the folder given as $1. Used by build.sh and by Gradle.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); W=$1
rm -rf "$W"; mkdir -p "$W/brand"
for f in "$ROOT"/*.html "$ROOT"/*.js "$ROOT"/*.css; do
  case $f in *.test.js|*.config.js) continue;; */lab.*) [[ -n ${SKY_LAB:-} ]] || continue;; esac
  if [[ -f $f ]]; then cp "$f" "$W/"; fi
done
for d in data img fonts vendor; do if [[ -d $ROOT/$d ]]; then cp -r "$ROOT/$d" "$W/"; fi; done
cp "$ROOT/brand/icon.svg" "$W/brand/"
# Vendor licences may be Markdown, so *.md is dropped only outside vendor/.
find "$W" -mindepth 1 \( -name '.*' -o -name '*~' -o -name '*.py' \) -prune -exec rm -rf {} +
find "$W" -name '*.md' -not -path "$W/vendor/*" -delete
python3 -I "$(dirname "$0")/check_www.py" "$W"
