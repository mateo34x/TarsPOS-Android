#!/usr/bin/env bash
# TARS Pet only. Never touch POS files, ports, or Central credentials.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
repo="$(cd "$here/.." && pwd -P)"
root="$HOME/.tars-pet"
state="$HOME/.tars-pet-services"
test -n "$PREFIX"
export SVDIR="$PREFIX/var/service"
source "$repo/server/installer/supervisor-ready.sh"
[[ -t 0 ]] || { echo 'Ejecuta desde Termux interactivo.';exit 1; }
command -v flock >/dev/null || pkg install util-linux -y
# The flock parent owns the lock; no supervisor or Termux child inherits its FD.
if [[ "${1:-}" != --locked-install ]];then
 while true;do
  code=0
  echo 'Comprobando disponibilidad del instalador PET...'
  flock -w 10 -o -E 75 "$HOME/.tars-pet-setup.lock" bash "$here/install.sh" --locked-install || code=$?
  if [[ "$code" != 75 ]];then exit "$code";fi
  echo 'Otra instalación o configuración PET conserva el bloqueo. No se borrarán datos ni se detendrán servicios.'
  read -r -p 'Cierra o cancela el asistente anterior. Enter para reintentar aquí, q para salir: ' retry || exit 75
  [[ "$retry" != q && "$retry" != Q ]] || exit 75
 done
fi
shift
echo '1/5 · Preparando dependencias PET'
pkg install nodejs-lts termux-services util-linux coreutils curl openssl-tool -y
echo '2/5 · Comprobando instalación y datos conservados'
[[ ! -L "$root" && ! -L "$state" ]] || exit 1
mkdir -p -m 700 "$state" "$SVDIR"
if [[ -e "$root" && ! -f "$root/pet-mode" ]];then echo 'Directorio inesperado, no se modifica.';exit 1;fi
for name in tars-pet-runtime tars-pet-control tars-pet-tls;do
 if [[ -e "$SVDIR/$name" || -L "$SVDIR/$name" ]];then
  [[ -L "$SVDIR/$name" && "$(readlink "$SVDIR/$name")" == "$state/$name" ]] || { echo 'Servicio no reconocido: '"$name";exit 1; }
 fi
done
if [[ ! -d "$root" ]];then
 node - <<'JS'
 const net=require('node:net');(async()=>{for(const port of [8866,8868])await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(port,'127.0.0.1',()=>s.close(resolve));});})().catch(()=>{console.error('Puerto Pet ocupado. No se modifica ningún servicio.');process.exitCode=1;});
JS
 read -r -p 'Nombre de la peluquería [TARS Pet]: ' business
 [[ -n "$business" ]] || business='TARS Pet'
 read -r -p 'Dirección (opcional): ' address
 stage="$(mktemp -d "$HOME/.tars-pet-stage.XXXXXX")"
 trap 'rm -rf "$stage"' EXIT
 cp "$repo/server/commercial/"*.js "$stage/"
 cp "$repo/server/installer/"{runtime.cjs,config.cjs,control.cjs} "$stage/"
 cp "$repo/server/installer/runtime-deps/"{package.json,package-lock.json} "$stage/"
 cp "$here/tls.cjs" "$stage/pet-tls.cjs"
 mkdir -m 700 "$stage/central"
 cp "$here/"{central-setup.sh,central-agent.mjs,central-check.mjs} "$stage/central/"
 cp "$repo/server/installer/supervisor-ready.sh" "$stage/central/"
 touch "$stage/pet-mode"
 node - "$stage" "$business" "$address" <<'JS'
 const [root,name,address]=process.argv.slice(2);require(root+'/config.cjs').create(root,{name,address,phone:''});
JS
 (cd "$stage";npm ci --omit=dev --ignore-scripts --no-audit --no-fund;node runtime.cjs --check)
 mv -T "$stage" "$root"
else
 for f in runtime.cjs config.cjs control.cjs;do cmp -s "$root/$f" "$repo/server/installer/$f" || { echo 'Versión Pet distinta; se requiere migración explícita. Datos conservados.';exit 1; };done
 for f in pet.js pet-management.js app-api.js usb-printer.js intelligence.js pet-booking.js pet-intake.js autonomous-agent.js autonomous-turn-metrics.js sqlite-preflight.js inbound-ledger.js;do cmp -s "$root/$f" "$repo/server/commercial/$f" || { echo "Servidor PET distinto ($f). Usa Actualizar PET existente; datos conservados.";exit 1; };done
fi
service(){
 local name="$1" mode="$2" dest="$state/$1"
 if [[ -e "$dest" ]];then
  [[ -x "$dest/run" && -x "$dest/log/run" ]] || return 1
 else
  local s; s="$(mktemp -d "$state/.service.XXXXXX")"
  mkdir "$s/log";mkdir -p "$state/log-$name"
  printf '#!%s/bin/bash\nset -e\numask 077\nexec 2>&1\ncd %q\n' "$PREFIX" "$root" > "$s/run"
  case "$mode" in
   runtime) printf 'exec flock -n -E 73 --no-fork %q node %q\n' "$root/.lock" "$root/runtime.cjs" >> "$s/run";;
   control) printf 'exec node %q\n' "$root/control.cjs" >> "$s/run";;
   tls) printf 'exec node %q %q %q %q\n' "$root/pet-tls.cjs" "$ip" "$root/tls/cert.pem" "$root/tls/key.pem" >> "$s/run";;
  esac
  printf '#!%s/bin/bash\nif [[ "$1" == 73 || "$1" == 78 ]]; then touch down; sv down .; else sleep 5; fi\n' "$PREFIX" > "$s/finish"
  printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$PREFIX" "$state/log-$name" > "$s/log/run"
  printf 's100000\nn3\n' > "$state/log-$name/config"
  chmod 700 "$s/run" "$s/finish" "$s/log/run";touch "$s/down";mv -T "$s" "$dest"
 fi
 if [[ ! -L "$SVDIR/$name" ]];then ln -sT "$dest" "$SVDIR/$name";fi
 tars_enable_service "$name"
}
issue(){
 local label="$1" file="$2"
 if [[ ! -f "$file" ]];then
  flock -n "$root/.access-lock" node - "$root" "$label" "$file" <<'JS'
 const fs=require('fs'),[root,label,file]=process.argv.slice(2);const a=require(root+'/access');const k=a.issue(root,label+'-'+require('crypto').randomBytes(4).toString('hex'));fs.writeFileSync(file,k,{flag:'wx',mode:0o600});
JS
 fi
}
echo '3/5 · Iniciando servicios PET y comprobando API'
termux-wake-lock || true
service tars-pet-runtime runtime
service tars-pet-control control
issue android "$root/.setup-android-key"
node - "$root" <<'JS'
const fs=require('fs'),root=process.argv[2],key=fs.readFileSync(root+'/.setup-android-key','utf8');
(async()=>{for(let i=0;i<40;i++){try{
 const r=await fetch('http://127.0.0.1:8866/api/pet-agenda?mode=test',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{"action":"management"}',signal:AbortSignal.timeout(1500)});
 if(r.ok){const d=await r.json();if(Array.isArray(d.owners)&&Array.isArray(d.due)&&Array.isArray(d.services)&&Object.hasOwn(d,'current')){console.log('PET autenticado · Caja, clientes e historial disponibles.');return;}}
 }catch{}await new Promise(r=>setTimeout(r,500));}throw Error('Servidor PET de gestión no confirmado; no continúes con la configuración');})().catch(e=>{console.error(e.message);process.exitCode=1;});
JS
mkdir -p "$HOME/.termux/boot"
if [[ ! -e "$HOME/.termux/boot/tars-pet" ]];then printf '#!%s/bin/bash\ntermux-wake-lock\nsource "%s/etc/profile.d/start-services.sh"\n' "$PREFIX" "$PREFIX" > "$HOME/.termux/boot/tars-pet";chmod 700 "$HOME/.termux/boot/tars-pet";fi
echo 'Android: 127.0.0.1 (TARS Pet usa puerto 8866). Clave individual privada:'
cat "$root/.setup-android-key";printf '\n'
echo '4/5 · Configuración de conexión'
read -r -p '¿Configurar iPhone por Wi-Fi local con TLS? [s/N] ' lan
if [[ "$lan" == s || "$lan" == S ]];then
 while true;do
  read -r -p 'IPv4 Wi-Fi actual del Android servidor: ' ip
  if node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("net").isIPv4(h)||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip";then break;fi
  echo 'IPv4 incompleta o inválida. Introduce los cuatro números (ej. 192.168.1.20).'
 done
 mkdir -p -m 700 "$root/tls"
 if [[ ! -e "$root/tls/cert.pem" && ! -e "$root/tls/key.pem" ]];then
  openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj "/CN=$ip" -addext "subjectAltName=IP:$ip" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature,keyEncipherment" -addext "extendedKeyUsage=serverAuth" -keyout "$root/tls/key.pem" -out "$root/tls/cert.pem"
 fi
 openssl x509 -in "$root/tls/cert.pem" -noout -checkip "$ip" | grep -F 'does match certificate'
 openssl x509 -in "$root/tls/cert.pem" -noout -checkend 86400
 cmp <(openssl x509 -in "$root/tls/cert.pem" -pubkey -noout) <(openssl pkey -in "$root/tls/key.pem" -pubout)
 issue iphone "$root/.setup-iphone-key"
 service tars-pet-tls tls
 node "$here/verify-tls.cjs" "$root" "$ip"
 echo "iPhone: https://$ip:8866 · clave individual privada:"
 cat "$root/.setup-iphone-key";printf '\n'
 printf 'Huella SHA-256: ';openssl x509 -in "$root/tls/cert.pem" -outform DER | sha256sum | cut -d' ' -f1
fi
echo '5/5 · Preparación de impresora'
read -r -p '¿Preparar controlador de impresora USB PET? [s/N] ' usb
if [[ "$usb" == s || "$usb" == S ]];then bash "$here/prepare-printer.sh" || echo 'Controlador pendiente. Puedes instalarlo desde la guía sin reinstalar PET.';fi
echo 'TARS Pet listo para pruebas locales. Bot desactivado inicialmente. Vincula una cuenta distinta del POS desde Control del servidor.'
echo 'Central: vinculación disponible desde el controlador compatible; acceso remoto aún requiere validación.'
