#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd -P)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export TARS_TEST_NODE="$(command -v node)"
mkdir -p "$tmp/bin"
export PATH="$tmp/bin:$PATH"
cat > "$tmp/bin/node" <<'MOCK'
#!/usr/bin/env bash
if [[ "$#" == 2 && "$1" == - && "$2" == "$HOME/.tars-pet" ]];then
 cat >/dev/null
 exit 0
fi
if [[ "$#" == 2 && "$1" == "$HOME/.tars-pet/runtime.cjs" && "$2" == --check ]];then
 [[ -f "$HOME/.tars-pet/autonomous-agent.js" ]] || exit 78
 [[ -f "$HOME/.tars-pet/tool-schemas.js" ]] || exit 78
 [[ "${TARS_TEST_FAIL:-0}" != 1 ]] || exit 78
 exit 0
fi
exec "$TARS_TEST_NODE" "$@"
MOCK
cat > "$tmp/bin/sv" <<'MOCK'
#!/usr/bin/env bash
if [[ "$1" == status ]];then echo "run: $2";fi
exit 0
MOCK
chmod 700 "$tmp/bin/"*
for scenario in success check-failure;do
 export HOME="$tmp/$scenario" PREFIX="$tmp/$scenario/prefix"
 root="$HOME/.tars-pet";state="$HOME/.tars-pet-services"
 mkdir -p "$root/data-pet/"{real,test} "$root/baileys_auth_info" "$state" "$PREFIX/var/service"
 touch "$root/pet-mode"
 printf 'synthetic-key\n' > "$root/.setup-android-key"
 for svc in tars-pet-runtime tars-pet-control;do
  mkdir -p "$state/$svc";printf '#!/bin/sh\nexit 0\n' > "$state/$svc/run";chmod 700 "$state/$svc/run"
  ln -s "$state/$svc" "$PREFIX/var/service/$svc"
 done
 for f in pet.js pet-management.js app-api.js usb-printer.js intelligence.js pet-booking.js pet-intake.js runtime.cjs control.cjs;do
  printf 'module.exports="previous";\n' > "$root/$f"
 done
 printf '{"version":1,"appointments":{"fixture":{"status":"confirmed"}},"settings":{},"outbox":{}}' > "$root/data-pet/real/agenda.json"
 printf '{"version":1,"appointments":{},"settings":{},"outbox":{}}' > "$root/data-pet/test/agenda.json"
 printf '{"registered":true,"fixture":true}' > "$root/baileys_auth_info/creds.json"
 printf '{"fixture":"central"}' > "$root/central-config.json"
 mkdir -p "$root/node_modules"
 touch "$root/node_modules/previous"
 printf 'old lock' > "$root/package-lock.json"
 sha256sum "$root/data-pet/"{real,test}/agenda.json "$root/baileys_auth_info/creds.json" "$root/.setup-android-key" "$root/central-config.json" > "$HOME/before.sha"
 if [[ "$scenario" == success ]];then
  bash "$repo/pet/upgrade-runtime.sh" --locked-upgrade
  cmp "$repo/server/commercial/autonomous-agent.js" "$root/autonomous-agent.js"
  cmp "$repo/server/installer/runtime.cjs" "$root/runtime.cjs"
 else
  export TARS_TEST_FAIL=1
  if bash "$repo/pet/upgrade-runtime.sh" --locked-upgrade;then echo 'Expected rollback' >&2;exit 1;fi
  unset TARS_TEST_FAIL
  grep -q previous "$root/runtime.cjs"
  grep -q previous "$root/pet.js"
  [[ ! -e "$root/autonomous-agent.js" ]]
 fi
 if [[ "$scenario" == success ]];then
  for module in autonomous-turn-metrics sqlite-preflight inbound-ledger tool-schemas;do
   cmp "$repo/server/commercial/$module.js" "$root/$module.js"
  done
  node - "$root" <<'NODE'
const assert=require('node:assert/strict'),fs=require('node:fs'),root=process.argv[2];
require(root+'/intelligence').createIntelligence();
const {checkStorage}=require(root+'/sqlite-preflight');
const before=fs.readdirSync(root);
assert.equal(checkStorage(root).ok,true);
assert.equal(checkStorage(root+'/runtime.cjs').ok,false);
assert.deepEqual(fs.readdirSync(root),before);
NODE
 else
  [[ ! -e "$root/autonomous-turn-metrics.js" && ! -e "$root/sqlite-preflight.js" && ! -e "$root/inbound-ledger.js" && ! -e "$root/tool-schemas.js" ]]
 fi
 if [[ "$scenario" == success ]];then
  [[ -f "$root/node_modules/pino/package.json" && ! -e "$root/node_modules/previous" ]]
  cmp "$root/package-lock.json" "$repo/server/installer/runtime-deps/package-lock.json"
 else
  [[ -f "$root/node_modules/previous" ]]
  grep -q 'old lock' "$root/package-lock.json"
 fi
 sha256sum -c "$HOME/before.sha"
 backup=( "$HOME"/tars-pet-respaldos/pre-runtime.* )
 (cd "${backup[0]}";sha256sum -c SHA256SUMS)
done
echo 'PET: módulo autónomo instalado, datos intactos y rollback verificado con supervisor simulado.'
