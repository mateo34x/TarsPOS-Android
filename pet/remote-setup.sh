#!/usr/bin/env bash
# Run only against a validated Central backend with Pet remote explicitly enabled.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pet"
state="$HOME/.tars-pet-services"
export SVDIR="$PREFIX/var/service"
name=tars-pet-tunnel
dest="$state/$name"
token="$root/tunnel/token"
[[ -f "$root/pet-mode" && -f "$root/.setup-iphone-key" && -f "$root/tls/cert.pem" && -f "$HOME/.tars-pet-central-agent/config.json" ]] || { echo 'Completa primero la instalación Pet, TLS local y activación Central.';exit 1; }
exec 8>"$root/.remote.lock";flock -n 8
source "$here/../server/installer/supervisor-ready.sh"
command -v cloudflared >/dev/null || { echo 'Instala cloudflared desde Termux antes de continuar.';exit 1; }
[[ -L "$SVDIR/tars-pet-tls" && "$(readlink "$SVDIR/tars-pet-tls")" == "$state/tars-pet-tls" ]] || exit 1
read -r -p 'IPv4 Wi-Fi reservada del servidor Pet: ' ip
node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("net").isIPv4(h)||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip"
openssl x509 -in "$root/tls/cert.pem" -noout -checkip "$ip" | grep -F 'does match certificate'
openssl x509 -in "$root/tls/cert.pem" -noout -checkend 86400
node "$here/verify-tls.cjs" "$root" "$ip"
node "$here/fetch-tunnel.mjs" "$ip"
if [[ -e "$SVDIR/$name" || -L "$SVDIR/$name" ]];then
 [[ -L "$SVDIR/$name" && "$(readlink "$SVDIR/$name")" == "$dest" ]] || exit 1
fi
if [[ ! -d "$dest" ]];then
 # Refuse an occupied metrics port without touching another service.
 node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(20256,"127.0.0.1",()=>s.close())'
 stage="$(mktemp -d "$state/.tunnel.XXXXXX")";trap 'rm -rf "$stage"' EXIT
 mkdir "$stage/log";mkdir -p "$state/log-$name"
 printf '#!%s/bin/bash\nset -e\numask 077\nexec 2>&1\nexec cloudflared tunnel --metrics 127.0.0.1:20256 run --token-file %q\n' "$PREFIX" "$token" > "$stage/run"
 printf '#!%s/bin/bash\nsleep 5\n' "$PREFIX" > "$stage/finish"
 printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$PREFIX" "$state/log-$name" > "$stage/log/run"
 chmod 700 "$stage/run" "$stage/finish" "$stage/log/run";touch "$stage/down";mv -T "$stage" "$dest"
fi
grep -Fq '127.0.0.1:20256' "$dest/run"
grep -Fq "$token" "$dest/run"
if [[ ! -L "$SVDIR/$name" ]];then ln -sT "$dest" "$SVDIR/$name";fi
tars_start_service "$name"
ready=no
for i in $(seq 1 20);do
 if [[ "$(curl --noproxy '*' -s --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:20256/ready || true)" == 200 ]];then ready=yes;break;fi
 sleep 2
done
[[ "$ready" == yes ]] || { echo 'Borde Cloudflare no confirmado; no se modifican credenciales.';exit 1; }
tars_enable_service "$name"
node "$here/verify-tls.cjs" "$root" "$ip"
echo 'PET_EDGE_READY · falta comprobar acceso externo y aislamiento desde dispositivos autorizados y no autorizados.'
echo "URL iPhone: https://$ip:8866"
printf 'Huella SHA-256: ';openssl x509 -in "$root/tls/cert.pem" -outform DER | sha256sum | cut -d' ' -f1
echo 'Usa la clave iPhone Pet existente. No compartas claves ni tokens.'
