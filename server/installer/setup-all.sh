#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pos-installer"
prefix="${PREFIX:?Termux requerido}"
export SVDIR="$prefix/var/service"
name=tars-installer-pos
step(){ printf '\n=== %s ===\n' "$*"; }
run(){ bash "$here/install.sh" "$@"; }
[[ -t 0 ]] || { echo 'Abre una terminal interactiva de Termux.';exit 1; }
[[ ! -e "$HOME/TarsXWhatsapp/TarsPOS" && ! -e "$SVDIR/tars-commercial" && ! -L "$SVDIR/tars-commercial" ]] || { echo 'Instalación anterior detectada; no se sobrescribe.';exit 1; }
step '1/6 Dependencias'
pkg update
pkg install git nodejs-lts termux-services termux-api cloudflared openssl-tool coreutils util-linux tar curl clang libusb pkg-config -y
exec 9>"$HOME/.tars-setup.lock"
flock -n 9 || { echo 'Ya hay un instalador ejecutándose.';exit 1; }
step '2/6 Negocio y base de datos vacía'
if [[ -f "$root/runtime.cjs" && ! -f "$root/business-settings.js" && -L "$SVDIR/$name" ]]; then
 echo 'Instalación existente. Se utilizará la actualización privada con respaldo.'
 flock -u 9
 run upgrade
 flock -n 9
fi
if [[ -d "$root" ]]; then
 if ! node - "$root" <<'JS'
const fs=require('fs'),p=process.argv[2];const d=JSON.parse(fs.readFileSync(p+'/data-pos/orders.json'));process.exit(d.catalog?0:1);
JS
 then
  [[ ! -e "$SVDIR/$name" && ! -L "$SVDIR/$name" && ! -e "$root/baileys_auth_info" ]] || { echo 'La versión anterior está vinculada o instalada; requiere migración manual.';exit 1; }
  node - "$root" <<'JS'
const fs=require('fs'),p=process.argv[2];const d=JSON.parse(fs.readFileSync(p+'/data-pos/orders.json'));if(d.next!==1||Object.keys(d.orders||{}).length||Object.keys(d.whatsappDrafts||{}).length||Object.keys(d.active||{}).length)throw Error('No es una base vacía');
JS
  read -r -p 'Preparación antigua vacía detectada. ¿Apartarla y crear catálogo vacío? [s/N] ' answer
  [[ "$answer" == s || "$answer" == S ]] || exit 1
  backup="$(mktemp -d "$HOME/.tars-preparacion-anterior.XXXXXX")"
  mv "$root" "$backup/pos"
  echo "Preparación anterior conservada en $backup"
 fi
fi
if [[ ! -d "$root" ]];then run prepare;else node "$root/runtime.cjs" --check;fi
step '3/6 Vincular WhatsApp'
linked(){ node - "$root" <<'JS'
const fs=require('fs');try{const c=JSON.parse(fs.readFileSync(process.argv[2]+'/baileys_auth_info/creds.json'));process.exit(c.registered||c.account?0:1)}catch{process.exit(1)}
JS
}
if ! linked;then
 echo 'WhatsApp > Dispositivos vinculados > Vincular con número de teléfono. Introduce el código que aparece a continuación.'
 run pair
fi
linked || { echo 'Vinculación no confirmada; vuelve a ejecutar este mismo comando tras revisar WhatsApp.';exit 1; }
step '4/6 Impresora y supervisor'
if [[ ! -x "$HOME/TarsPOS/printer_dynamic" ]];then run printer-install;fi
if [[ ! -e "$SVDIR/$name" ]];then run service;fi
if [[ ! -f "$root/control.cjs" ]];then echo 'Instalación R2 existente: ejecuta install.sh upgrade para conservar todo.';exit 1;fi
run control 9>&-
# Source in a child shell without inherited nounset/errexit; runit may already be up.
bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"' 9>&- || true
for i in $(seq 1 25);do if sv status "$name" >/dev/null 2>&1;then break;fi;sleep 1;done
run start
for i in $(seq 1 30);do
 if [[ "$(curl --noproxy '*' -s --max-time 2 -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8766/api/dashboard?mode=test' || true)" == 401 ]];then break;fi
 sleep 1
done
[[ "$(curl --noproxy '*' -s --max-time 3 -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8766/api/dashboard?mode=test' || true)" == 401 ]] || { run status || true;echo 'API no disponible; no se emiten claves.';exit 1; }
step '5/6 Clave Android y comprobación'
# Keep local bootstrap key private for resumable setup; never send to external services.
keyfile="$root/.setup-android-key"
if [[ ! -f "$keyfile" ]];then
 flock -n "$root/.access-lock" node - "$root" "$keyfile" <<'JS'
const fs=require('fs'),[root,file]=process.argv.slice(2);const a=require(root+'/access');const label='android-setup-'+require('crypto').randomBytes(4).toString('hex');const key=a.issue(root,label);fs.writeFileSync(file,key,{flag:'wx',mode:0o600});
JS
fi
node - "$keyfile" <<'JS'
const key=require('fs').readFileSync(process.argv[2],'utf8');
(async()=>{const r=await fetch('http://127.0.0.1:8766/api/dashboard?mode=test',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(5000)});const d=await r.json();if(!r.ok||d.deployment!=='commercial'||!Number.isInteger(d.catalogRevision))throw Error('API incompatible o clave revocada');console.log('API autenticada. Productos activos: '+d.products.filter(p=>p.active!==false).length);let connected=false;for(let i=0;i<25;i++){const h=await fetch('http://127.0.0.1:8766/api/session-health?mode=real',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(3000)}).then(x=>x.json());if(['connected_unverified','receiving','degraded'].includes(h.state)){connected=h.state!=='degraded';break;}await new Promise(r=>setTimeout(r,1000));}console.log(connected?'WhatsApp conectado; falta prueba de mensaje real.':'WhatsApp aún no confirmado. Revisa el estado antes de activar el bot.');})().catch(e=>{console.error(e.message);process.exitCode=1});
JS
if [[ ! -f "$HOME/.termux/boot/tars-installer" ]];then run boot;fi
echo 'En la APK: IP 127.0.0.1 y clave individual (no compartir):'
cat "$keyfile";printf '\n'
read -r -p '¿Deseas copiar la clave al portapapeles local? [s/N] ' copy
if [[ "$copy" == s || "$copy" == S ]];then termux-clipboard-set < "$keyfile" || echo 'No se pudo copiar; usa la clave mostrada.';fi
step '6/6 Acceso iPhone opcional'
echo 'Cloudflare requiere crear un túnel privado propio, autorizar el iPhone y reservar la IP del Android. No se crean servicios públicos.'
read -r -p '¿Tienes la ruta /32, políticas de acceso y token del túnel listos? [s/N] ' remote
if [[ "$remote" == s || "$remote" == S ]];then
 read -r -p 'IP privada del Android (ej. 192.168.1.2): ' ip
 if [[ ! -e "$SVDIR/tars-private-tls" ]];then run tls "$ip";fi
 sv start tars-private-tls
 mkdir -p -m 700 "$HOME/.tars-tunnel"
 if [[ ! -f "$HOME/.tars-tunnel/token" ]];then
  read -r -s -p 'Token de cloudflared (solo local, sin mostrar): ' token;printf '\n'
  [[ -n "$token" ]] || exit 1
  printf '%s' "$token" > "$HOME/.tars-tunnel/token";unset token
 fi
 if [[ ! -e "$SVDIR/tars-private-tunnel" ]];then run tunnel;fi
 sv start tars-private-tunnel
 [[ "$(curl --noproxy '*' -s --max-time 5 --cacert "$HOME/.tars-private/cert.pem" -o /dev/null -w '%{http_code}' "https://$ip:8766/api/dashboard?mode=test" || true)" == 401 ]] || { echo 'TLS no validado. Revisa la IP y no uses modo Real.';exit 1; }
 echo "iPhone: https://$ip:8766"
 openssl x509 -in "$HOME/.tars-private/cert.pem" -outform DER | sha256sum
 run key "iphone-$(date +%s)"
 echo 'Activa WARP y verifica acceso desde otra red antes de habilitar los servicios remotos al arrancar.'
fi
echo 'TARS POS preparado y servidor iniciado. Completa Ajustes > Configuración del negocio y crea el catálogo en Productos. El bot está desactivado hasta que lo habilites.'
echo 'Prueba impresora, recepción de WhatsApp y reinicio antes de usar pedidos reales. Para reanudar ejecuta el mismo comando all.'
