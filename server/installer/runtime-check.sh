#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
mkdir "$temp/runtime"
root="$temp/runtime"
cp "$here/runtime-deps/"{package.json,package-lock.json} "$root/"
cp "$here/"{runtime.cjs,config.cjs} "$root/"
cp "$here/../commercial/"*.js "$root/"
(
 cd "$root"
 npm ci --omit=dev --ignore-scripts --no-audit --no-fund
 node -e 'require("./config.cjs").create(process.cwd(),{name:"TARS POS",address:"",phone:"570000000000"});'
 node runtime.cjs --check
 test ! -e baileys_auth_info
)
