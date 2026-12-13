#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
mode="${1:?Uso: install-private.sh tls IP | tunnel}"
prefix="${PREFIX:?Ejecuta en Termux}"
state="$HOME/.tars-private"
svc="$prefix/var/service"
mkdir -p -m 700 "$state" "$svc" "$HOME/.tars-services/log"
for tool in sv svlogd node; do command -v "$tool" >/dev/null; done
case "$mode" in
 tls)
  name=tars-private-tls
  ip="${2:?Indica la IPv4 privada actual del Redmi}"
  node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("node:net").isIPv4(h)||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip"
  command -v openssl >/dev/null
  test -f "$here/private-tls.cjs"
  if [[ ! -e "$state/cert.pem" && ! -e "$state/key.pem" ]]; then
    tmp="$(mktemp -d "$state/.cert.XXXXXX")"
    openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj "/CN=$ip" -addext "subjectAltName=IP:$ip" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature,keyEncipherment" -addext "extendedKeyUsage=serverAuth" -keyout "$tmp/key.pem" -out "$tmp/cert.pem"
    mv "$tmp/key.pem" "$state/key.pem"; mv "$tmp/cert.pem" "$state/cert.pem"; rmdir "$tmp"
  fi
  test -f "$state/cert.pem"; test -f "$state/key.pem"
  chmod 600 "$state/key.pem" "$state/cert.pem"
  openssl x509 -in "$state/cert.pem" -noout -checkip "$ip"
  openssl x509 -in "$state/cert.pem" -noout -checkend 86400
  cmp <(openssl x509 -in "$state/cert.pem" -pubkey -noout) <(openssl pkey -in "$state/key.pem" -pubout)
  ;;
 tunnel)
  name=tars-private-tunnel
  command -v cloudflared >/dev/null
  token="$HOME/.tars-tunnel/token"
  test -s "$token"; test "$(stat -c %a "$token")" = 600
  # Do not create another replica while the manual connector is active.
  if pgrep -f '[c]loudflared tunnel .*--token-file' >/dev/null; then
    echo 'Detén solo el conector nombrado manual antes de instalar este servicio.' >&2; exit 2
  fi
  ;;
 *) exit 2;;
esac
dest="$state/$name"; log="$HOME/.tars-services/log/$name"
if [[ -e "$dest" || -e "$svc/$name" || -L "$svc/$name" ]]; then echo 'Servicio ya existe; no se sobrescribe.' >&2; exit 2; fi
mkdir -p -m 700 "$log"
printf 's250000\nn5\n' > "$log/config"
stage="$(mktemp -d "$state/.service.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/log"
printf '#!%s/bin/bash\nset -euo pipefail\numask 077\nexec 2>&1\n' "$prefix" > "$stage/run"
if [[ "$mode" == tls ]]; then
  printf 'exec node %q %q %q %q\n' "$here/private-tls.cjs" "$ip" "$state/cert.pem" "$state/key.pem" >> "$stage/run"
else
  printf 'exec cloudflared tunnel --metrics 127.0.0.1:20246 run --token-file %q\n' "$token" >> "$stage/run"
fi
printf '#!%s/bin/bash\nsleep 5\n' "$prefix" > "$stage/finish"
printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$prefix" "$log" > "$stage/log/run"
chmod 700 "$stage/run" "$stage/finish" "$stage/log/run"
touch "$stage/down"
mv -T "$stage" "$dest"
ln -sT "$dest" "$svc/$name"
echo "Supervisor instalado y detenido: $name"
if [[ "$mode" == tls ]]; then
  printf 'URL: https://%s:8766\n' "$ip"
  pin="$(node -e 'const fs=require("node:fs"),{X509Certificate,createHash}=require("node:crypto");const cert=new X509Certificate(fs.readFileSync(process.argv[1]));if(!cert.checkIP(process.argv[2]))process.exit(1);console.log(createHash("sha256").update(cert.raw).digest("hex"))' "$state/cert.pem" "$ip")"
  [[ "$pin" =~ ^[a-f0-9]{64}$ && "$pin" != e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 ]] || { echo 'Huella TLS inválida.' >&2;exit 1; }
  printf 'Huella SHA-256 (copia directamente al iPhone): %s\n' "$pin"
fi
