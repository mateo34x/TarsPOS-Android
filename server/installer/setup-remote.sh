#!/usr/bin/env bash
# Resumable local onboarding. Cloudflare route and device identity are pre-provisioned per business.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pos-installer"
export SVDIR="$PREFIX/var/service"
state="$HOME/.tars-private"
[[ -f "$root/runtime.cjs" && -f "$root/access.js" ]] || { echo "Primero prepara el POS."; exit 1; }
exec 8>"$HOME/.tars-remote.lock"
while true;do
 code=0;flock -w 10 -E 75 8 || code=$?
 [[ "$code" != 0 ]] || break
 [[ "$code" == 75 ]] || exit "$code"
 echo 'Otra configuración remota POS está activa. No se detendrán servicios.'
 read -r -p 'Cierra el asistente anterior. Enter para reintentar, q para salir: ' retry || exit 75
 [[ "$retry" != q && "$retry" != Q ]] || exit 75
done
tokenfile="$HOME/.tars-tunnel/token"
keyfile="$root/.setup-iphone-key"
run(){ bash "$here/install.sh" "$@" 8>&- 9>&-; }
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
source "$here/supervisor-ready.sh"
mode="${1:---remote}"
[[ "$mode" == --remote || "$mode" == --local ]] || fail "Modo inválido."
echo 'Acceso iPhone: TLS, autenticación y conector privado. No se publican puertos WAN.'
ip="$(node -e 'const a=(require("os").networkInterfaces().wlan0||[]).filter(x=>x.family==="IPv4"&&!x.internal);if(a.length===1)console.log(a[0].address)' 2>/dev/null || true)"
while ! node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("node:net").isIPv4(h)||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip";do
 [[ -z "$ip" ]] || echo 'IPv4 incompleta o inválida. Introduce los cuatro números.'
 read -r -p 'Introduce la IPv4 privada del Android servidor: ' ip || exit 1
done
echo "IP detectada: $ip. Reserva esta IP en el router antes de usar acceso remoto."
if [[ ! -e "$SVDIR/tars-private-tls" && ! -L "$SVDIR/tars-private-tls" ]]; then
 run tls "$ip"
fi
[[ -s "$state/cert.pem" && -s "$state/key.pem" ]] || fail 'TLS existente incompleto: requiere recuperación; no se reemplaza automáticamente.'
openssl x509 -in "$state/cert.pem" -noout -checkip "$ip" || fail 'La IP cambió: actualiza la ruta y rota el certificado de forma controlada; no se modifica la instalación.'
openssl x509 -in "$state/cert.pem" -noout -checkend 86400 || fail 'Certificado vencido o próximo a vencer; requiere rotación.'
cmp <(openssl x509 -in "$state/cert.pem" -pubkey -noout) <(openssl pkey -in "$state/key.pem" -pubout) || fail 'El certificado no coincide con su clave.'
tars_start_service tars-private-tls || fail 'No se confirmó TLS.'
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
pin="$(node "$here/remote-ready.cjs" "$root" "$state/cert.pem" "$ip")" || fail 'No se confirmó el dashboard comercial autenticado.'
[[ "$pin" =~ ^[a-f0-9]{64}$ && "$pin" != e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 ]] || fail 'Huella inválida.'
tars_enable_service tars-private-tls || fail 'Arranque persistente TLS no confirmado.'
echo 'HTTPS y autenticación TEST comprobados. TLS habilitado al arrancar Termux.'
if [[ "$mode" == --remote ]]; then
 command -v cloudflared >/dev/null || fail 'Falta cloudflared; ejecuta el instalador completo.'
 mkdir -p -m 700 "$HOME/.tars-tunnel"
 if [[ ! -s "$tokenfile" ]]; then
  echo "Preparando con Central el túnel privado para $ip (no necesitas copiar tokens)."
  node "$here/../../central/fetch-tunnel.mjs" "$ip" || fail "En TARS Central > Negocio > Acceso privado, prepara la IP $ip y el correo autorizado. Reintenta desde este asistente."

 fi
 [[ "$(stat -c %a "$tokenfile")" == 600 ]] || fail 'Permisos inseguros del token.'
 if [[ ! -e "$SVDIR/tars-private-tunnel" && ! -L "$SVDIR/tars-private-tunnel" ]]; then run tunnel; fi
 tars_start_service tars-private-tunnel || fail 'No se confirmó el conector.'
 wait_code 200 http://127.0.0.1:20246/ready || { sv status tars-private-tunnel || true; fail 'Cloudflared no confirmó conexión al borde. Revisa el túnel y repite la instalación; no se regenera la clave ni se borra la sesión.'; }
 tars_enable_service tars-private-tunnel || fail 'Arranque persistente del túnel no confirmado.'
 echo 'Conector conectado al borde y habilitado al arrancar Termux.'
 wait_code 200 http://127.0.0.1:20246/ready || fail 'Se perdió el borde Cloudflare.'
 checked_pin="$(node "$here/remote-ready.cjs" "$root" "$state/cert.pem" "$ip")" || fail 'Se perdió HTTPS autenticado.'
 [[ "$checked_pin" == "$pin" ]] || fail 'El certificado cambió.'
 remote_status=EDGE_READY
 echo 'PENDIENTE: verificar identidad WARP, ruta privada y acceso real desde el iPhone usando datos móviles.'
else
 remote_status=LOCAL_ONLY
 echo 'Acceso remoto omitido explícitamente: solo Wi-Fi local. Repite el asistente cuando tengas el túnel.'
fi
echo '=== DATOS PARA EL DUEÑO DEL NEGOCIO ==='
echo "Estado: $remote_status (EDGE_READY no verifica todavía WARP externo)"
echo 'Conexión: Cloudflare Private'
echo "URL iPhone: $url"
printf 'Huella SHA-256: %s\n' "$pin"
echo 'Certificado PEM: opcional, dejar vacío si se usa la huella.'
echo 'Cloudflare One: iniciar sesión en la organización autorizada de este negocio.'
echo 'Clave individual iPhone (copiar directamente; no compartir):'
cat "$keyfile"; printf '\n'
echo 'Completa los campos en TARS POS > Ajustes y prueba en modo TEST. Abre Termux:Boot y valida un reinicio físico.'
