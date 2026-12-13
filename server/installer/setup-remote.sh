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
flock -n 8 || { echo "Ya hay una configuración remota en curso."; exit 1; }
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
# runsvdir discovers newly installed links asynchronously; wait before sv start.
start_supervised(){
 local name="$1"
 if ! sv status "$name" >/dev/null 2>&1; then
  # Do not let the service manager inherit installer locks.
  bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"' 8>&- 9>&- || true
 fi
 for i in $(seq 1 40); do
  if [[ -p "$SVDIR/$name/supervise/ok" ]] && sv status "$name" >/dev/null 2>&1; then
   sv -w 20 start "$name" || fail "No se confirmó el inicio de $name; reanuda sin borrar datos."
   return 0
  fi
  sleep 1
 done
 fail "Supervisor no detectó $name; abre una sesión nueva de Termux y repite la configuración remota."
}
echo 'Acceso iPhone: TLS, autenticación y conector privado. No se publican puertos WAN.'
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
start_supervised tars-private-tls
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
sv-enable tars-private-tls
echo 'HTTPS y autenticación TEST comprobados. TLS habilitado al arrancar Termux.'
remote=s
if [[ -s "$tokenfile" || -e "$SVDIR/tars-private-tunnel" || -L "$SVDIR/tars-private-tunnel" ]]; then
 remote=s
else
 read -r -p '¿Habilitar acceso remoto privado? [S/n; n = solo Wi-Fi local] ' remote
fi
if [[ "$remote" != n && "$remote" != N ]]; then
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
 start_supervised tars-private-tunnel
 wait_code 200 http://127.0.0.1:20246/ready || { sv status tars-private-tunnel || true; fail 'Cloudflared no confirmó conexión al borde. Revisa el túnel y repite la instalación; no se regenera la clave ni se borra la sesión.'; }
 sv-enable tars-private-tunnel
 echo 'Conector conectado al borde y habilitado al arrancar Termux.'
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
