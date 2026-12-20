#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd -P)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export TARS_TEST_NODE="$(command -v node)"
export PATH="$tmp/bin:$PATH"
export TARS_TEST_LOG="$tmp/sv-log"
mkdir -p "$tmp/bin"
cat > "$tmp/bin/node" <<'MOCK'
#!/usr/bin/env bash
if [[ "$1" == */wait-ready.cjs ]];then
 [[ "${TARS_TEST_FAIL:-0}" != 3 ]] || exit 78
 exit 0
fi
if [[ "$#" == 2 && "$1" == "$HOME/.tars-pos-installer/runtime.cjs" && "$2" == --check ]]; then
 if [[ "${TARS_TEST_FAIL:-0}" == 1 ]]; then exit 78; fi
 exit 0
fi
exec "$TARS_TEST_NODE" "$@"
MOCK
cat > "$tmp/bin/sv" <<'MOCK'
#!/usr/bin/env bash
echo "$*" >> "$TARS_TEST_LOG"
if [[ "$1" == status && "$2" == tars-installer-pos ]]; then echo 'run: tars-installer-pos'; fi
if [[ "$1" == status && "$2" == tars-installer-control ]];then
 service="$PREFIX/var/service/$2"
 [[ -p "$service/supervise/ok" ]] || exit 1
 if [[ -f "$service/mock-running" ]];then echo 'run: tars-installer-control';else echo 'down: tars-installer-control';fi
fi
if [[ "$1" == -w && "$3" == start && "$4" == tars-installer-control ]];then
 service="$PREFIX/var/service/$4"
 [[ -p "$service/supervise/ok" ]] || exit 1
 touch "$service/mock-running"
fi
if [[ "$1" == -w && "$3" == stop && "$4" == tars-installer-control ]];then
 rm -f "$PREFIX/var/service/$4/mock-running"
fi
exit 0
MOCK
for stub in sv-enable sv-disable termux-wake-lock; do
 printf '#!/bin/sh\nexit 0\n' > "$tmp/bin/$stub"
done
printf '#!/bin/sh\nif [ "${TARS_TEST_FAIL:-0}" = 2 ] && printf "%%s\\n" "$@" | grep -q 8768; then printf 000; else printf 401; fi\n' > "$tmp/bin/curl"
printf '#!/bin/sh\n:\n' > "$tmp/bin/sleep"
chmod 700 "$tmp/bin/"*
for scenario in success check-failure start-failure auth-failure; do
 export HOME="$tmp/$scenario"
 export PREFIX="$HOME/prefix"
 root="$HOME/.tars-pos-installer"
 mkdir -p "$root/data-pos" "$root/baileys_auth_info" "$PREFIX/var/service/tars-installer-pos" "$PREFIX/etc/profile.d"
 cat > "$PREFIX/etc/profile.d/start-services.sh" <<'MOCK_BOOT'
service="$PREFIX/var/service/tars-installer-control"
if [[ -x "$service/run" ]];then
 mkdir -p "$service/supervise"
 [[ -p "$service/supervise/ok" ]] || mkfifo "$service/supervise/ok"
fi
MOCK_BOOT
 printf synthetic > "$root/.setup-android-key"
 printf 'console.log("previous runtime");\n' > "$root/runtime.cjs"
 printf 'module.exports = "previous";\n' > "$root/commercial.js"
 printf '{"name":"QA","address":"QA","phone":"573000000000"}' > "$root/business.json"
 printf '{"catalog":{"slots":[]},"orders":{"0001":{"id":"0001"}}}' > "$root/data-pos/orders.json"
 printf '{"registered":true,"fakeFixture":true}' > "$root/baileys_auth_info/creds.json"
 printf '{"access":"preserved"}' > "$root/.tars-app-admins.json"
 mkdir -p "$root/node_modules"
 touch "$root/node_modules/previous"
 printf 'old lock' > "$root/package-lock.json"
 sha256sum "$root/business.json" "$root/data-pos/orders.json" "$root/baileys_auth_info/creds.json" "$root/.tars-app-admins.json" > "$HOME/before.sha"
 case "$scenario" in
  success) bash "$repo/server/installer/upgrade.sh"; cmp "$repo/server/installer/runtime.cjs" "$root/runtime.cjs"; cmp "$repo/server/commercial/autonomous-agent.js" "$root/autonomous-agent.js" ;;
  check-failure|start-failure|auth-failure)
   export TARS_TEST_FAIL=1
   if [[ "$scenario" == auth-failure ]]; then export TARS_TEST_FAIL=3; fi
   if [[ "$scenario" == start-failure ]]; then export TARS_TEST_FAIL=2; fi
   if bash "$repo/server/installer/upgrade.sh"; then echo "Fallo esperado en $scenario" >&2; exit 1; fi
   grep -q 'previous runtime' "$root/runtime.cjs"
   grep -q 'previous' "$root/commercial.js"
   [[ ! -e "$root/autonomous-agent.js" && ! -e "$root/pos-dialogue.js" ]]
   unset TARS_TEST_FAIL
   ;;
 esac
 if [[ "$scenario" == success ]];then
  for module in pos-dialogue autonomous-turn-metrics sqlite-preflight inbound-ledger;do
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
  [[ ! -e "$root/autonomous-turn-metrics.js" && ! -e "$root/sqlite-preflight.js" && ! -e "$root/inbound-ledger.js" ]]
 fi
 if [[ "$scenario" == success ]];then
  [[ -f "$root/node_modules/pino/package.json" && ! -e "$root/node_modules/previous" ]]
  cmp "$root/package-lock.json" "$repo/server/installer/runtime-deps/package-lock.json"
 else
  [[ -f "$root/node_modules/previous" ]]
  grep -q 'old lock' "$root/package-lock.json"
 fi
 sha256sum -c "$HOME/before.sha"
 backup=( "$HOME"/tars-respaldos/pre-r5.* )
 (cd "${backup[0]}"; sha256sum -c SHA256SUMS)
done
echo "Upgrade R5: respaldo, éxito y rollback tras errores verificados con supervisor simulado."
