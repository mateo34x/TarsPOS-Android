#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd -P)"
temp="$(mktemp -d)"
trap 'kill "${proxy:-}" "${origin:-}" 2>/dev/null || true; rm -rf "$temp"' EXIT
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -subj /CN=127.0.0.2 -addext subjectAltName=IP:127.0.0.2 -keyout "$temp/key" -out "$temp/cert" 2>/dev/null
node -e 'require("node:http").createServer((q,r)=>{if(q.headers.authorization!=="Bearer sample"){r.writeHead(401);return r.end("denied")}r.end("TEST")}).listen(8766,"127.0.0.1")' & origin=$!
TARS_TLS_TEST=1 node "$repo/server/termux/private-tls.cjs" 127.0.0.2 "$temp/cert" "$temp/key" & proxy=$!
for i in {1..30}; do
  if curl --noproxy '*' -sS --max-time 1 --cacert "$temp/cert" https://127.0.0.2:8766/ -o /dev/null 2>/dev/null; then break; fi
  sleep .2
done
test "$(curl --noproxy '*' -sS --max-time 5 --cacert "$temp/cert" -o /dev/null -w '%{http_code}' https://127.0.0.2:8766/)" = 401
test "$(curl --noproxy '*' -sS --max-time 5 --cacert "$temp/cert" -H 'Authorization: Bearer sample' https://127.0.0.2:8766/)" = TEST
if curl --noproxy '*' -fsS --max-time 3 -H 'Authorization: Bearer sample' https://127.0.0.2:8766/; then echo 'Certificado no confiable aceptado'; exit 1; fi
if curl --noproxy '*' -fsS --max-time 3 http://127.0.0.2:8766/; then echo 'HTTP sin TLS aceptado'; exit 1; fi
echo 'Private TLS transport tests passed'
