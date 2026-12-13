#!/usr/bin/env bash
# Resumable local onboarding. Cloudflare route and device identity are pre-provisioned per business.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pos-installer"
export SVDIR="$PREFIX/var/service"
state="$HOME/.tars-private"
tokenfile="$HOME/.tars-tunnel/token"
keyfile="$root/.setup-iphone-key"
run(){ bash "$here/install.sh" "$@"; }
fail(){ echo "$*" >&2; exit 1; }
http_code(){ curl --noproxy '*' -s --max-time 5 -o /dev/null -w '%{http_code}' "$@" || true; }
wait_code(){
 local expected="$1"; shift
 for i in $(seq 1 20); do
  if [[ "$(http_code "$@")" == "$expected" ]]; then return 0; fi
  sleep 2
 done
 return 1
}
echo 'Acceso iPhone: configura TLS local y, si eliges remoto, el túnel privado del negocio.'
ip="$(node -e 'const a=(require("os").networkInterfaces().wlan0||[]).filter(x=>x.family==="IPv4"&&!x.internal);if(a.length===1)console.log(a[0].address)' 2>/dev/null || true)"
if [[ -z "$ip" ]]; then
 read -r -p 'No se detectó la IP Wi-Fi. Introduce la IPv4 privada del Redmi: ' ip
fi
node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("node:net").isIPv4(h)||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip" || fail 'IPv4 privada inválida.'
echo "IP detectada: $ip. Reserva esta IP en el router antes de usar acceso remoto."
if [[ ! -e "$SVDIR/tars-private-tls" && ! -L "$SVDIR/tars-private-tls" ]]; then
 run tls "$ip"
fi
[[ -s "$state/cert.pem" && -s "$state/key.pem" ]] || fail 'TLS existente incompleto: requiere recuperación; no se reemplaza automáticamente.'
openssl x509 -in "$state/cert.pem" -noout -checkip "$ip" || fail 'La IP cambió: actualiza la ruta y rota el certificado de forma controlada; no se modifica la instalación.'
openssl x509 -in "$state/cert.pem" -noout -checkend 86400 || fail 'Certificado vencido o próximo a vencer; requiere rotación.'
cmp <(openssl x509 -in "$state/cert.pem" -pubkey -noout) <(openssl pkey -in "$state/key.pem" -pubout) || fail 'El certificado no coincide con su clave.'
sv start tars-private-tls
url="https://$ip:8766"
endpoint="$url/api/dashboard?mode=test"
wait_code 401 --cacert "$state/cert.pem" "$endpoint" || fail 'TLS local no validado: se conservan los datos y la sesión.'
# Persist only the bootstrap credential locally (0600); never use the tunnel token as an API key.
if [[ ! -f "$keyfile" ]]; then
 flock -n "$root/.access-lock" node - "$root" "$keyfile" <<'JS'
const fs=require('fs'),[root,file]=process.argv.slice(2);const a=require(root+'/access');const label='iphone-setup-'+require('crypto').randomBytes(8).toString('hex');const key=a.issue(root,label);fs.writeFileSync(file,key,{flag:'wx',mode:0o600});
JS
fi
[[ "$(stat -c %a "$keyfile")" == 600 ]] || fail 'Permisos inseguros de la clave local.'
key="$(cat "$keyfile")"
[[ "$key" =~ ^[a-f0-9]{64}$ ]] || fail 'Clave local inválida.'
# Read secret from stdin rather than exposing it in the curl process arguments.
code="$(printf 'header = "Authorization: Bearer %s"\n' "$key" | http_code --config - --cacert "$state/cert.pem" "$endpoint")"
unset key
[[ "$code" == 200 ]] || fail "Autenticación local no validada (HTTP $code); revisa el acceso sin generar duplicados."
sv-enable tars-private-tls
echo 'HTTPS y autenticación TEST comprobados. TLS habilitado al arrancar Termux.'
remote=n
if [[ -s "$tokenfile" || -e "$SVDIR/tars-private-tunnel" || -L "$SVDIR/tars-private-tunnel" ]]; then
 remote=s
else
 read -r -p '¿Configurar acceso remoto privado de este negocio? [s/N] ' remote
fi
if [[ "$remote" == s || "$remote" == S ]]; then
 command -v cloudflared >/dev/null || fail 'Falta cloudflared; ejecuta el instalador completo.'
 mkdir -p -m 700 "$HOME/.tars-tunnel"
 if [[ ! -s "$tokenfile" ]]; then
  echo 'Usa exclusivamente el token del túnel privado preconfigurado para este negocio (ruta /32 y políticas WARP).'
  read -r -s -p 'Token del túnel: ' token; printf '\n'
  [[ -n "$token" ]] || fail 'Token vacío. Repite el instalador para reanudar.'
  tmp="$(mktemp "$HOME/.tars-tunnel/.token.XXXXXX")"
  trap 'rm -f "$tmp"' EXIT
  printf '%s' "$token" > "$tmp"; unset token
  chmod 600 "$tmp"; mv -T "$tmp" "$tokenfile"; trap - EXIT
 fi
 [[ "$(stat -c %a "$tokenfile")" == 600 ]] || fail 'Permisos inseguros del token.'
 if [[ ! -e "$SVDIR/tars-private-tunnel" && ! -L "$SVDIR/tars-private-tunnel" ]]; then run tunnel; fi
 sv start tars-private-tunnel
 wait_code 200 http://127.0.0.1:20246/ready || { sv status tars-private-tunnel || true; fail 'Cloudflared no confirmó conexión al borde. Revisa el túnel y repite la instalación; no se regenera la clave ni se borra la sesión.'; }
 sv-enable tars-private-tunnel
 echo 'Conector conectado al borde y habilitado al arrancar Termux.'
 echo 'PENDIENTE: verificar identidad WARP, ruta privada y acceso real desde el iPhone usando datos móviles.'
else
 echo 'Acceso remoto omitido: solo conexión en la red local. Repite este asistente cuando tengas el túnel.'
fi
echo "URL iPhone: $url"
printf 'Huella SHA-256: '
openssl x509 -in "$state/cert.pem" -outform DER | sha256sum | cut -d' ' -f1
echo 'Clave individual iPhone (copiar directamente; no compartir):'
cat "$keyfile"; printf '\n'
echo 'Completa los campos en TARS POS > Ajustes y prueba en modo TEST. Abre Termux:Boot y valida un reinicio físico.'
