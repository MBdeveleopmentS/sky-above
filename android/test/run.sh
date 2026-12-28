#!/bin/bash
# Usage: run.sh [net]. With net, the updater's download is also tried against a real GitHub release.
# Tests the helpers that need no Android on this computer's JVM.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
javac --release 8 -Xlint:-options -encoding UTF-8 -d "$T" "$H/../app/src/main/java/app/sky/observatory/Pure.java" "$H/PureTest.java"
java -cp "$T" app.sky.observatory.PureTest
javac --release 8 -Xlint:-options -encoding UTF-8 -d "$T" "$H/../app/src/direct/java/app/sky/observatory/Fetch.java" "$H/FetchTest.java"
java -cp "$T" app.sky.observatory.FetchTest ${1:+"${SKY_NET_URL:-https://github.com/stedolan/jq/releases/download/jq-1.5/jq-linux64}" "${SKY_NET_SIZE:-3027945}" "${SKY_NET_SHA:-c6b3a7d7d3e7b70c6f51b706a3b90bd01833846c54d32ca32f0027f00226ff6d}"}
S="$H/../app/src/main/java/app/sky/observatory"
javac --release 8 -Xlint:-options -encoding UTF-8 -d "$T" "$S"/{Json,Nowcast,RainRule}.java "$H/RainTest.java"
java -cp "$T" app.sky.observatory.RainTest
node "$H/../../test/fuse.js" "$T/fuse.json"
javac --release 8 -Xlint:-options -encoding UTF-8 -d "$T" "$S"/{Json,Pure,Fuse}.java "$H/FuseTest.java"
java -cp "$T" app.sky.observatory.FuseTest "$T/fuse.json"
