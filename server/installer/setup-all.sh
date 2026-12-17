#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pos-installer"
prefix="${PREFIX:?Termux requerido}"
export SVDIR="$prefix/var/service"
name=tars-installer-pos
source "$here/supervisor-ready.sh"
step(){ printf '\n=== %s ===\n' "$*"; }
# The parent alone owns fd 9; children and persistent supervisors must not inherit it.
run(){ bash "$here/install.sh" "$@" 9>&-; }
acquire_setup(){
 local code retry
 while true;do
  code=0
  flock -w 10 -E 75 9 || code=$?
  [[ "$code" != 0 ]] || return 0
  [[ "$code" == 75 ]] || return "$code"
  echo 'Otra instalación POS conserva el bloqueo. No se borrarán datos ni se detendrán servicios.'
  read -r -p 'Cierra o cancela el asistente anterior. Enter para reintentar aquí, q para salir: ' retry || return 75
  [[ "$retry" != q && "$retry" != Q ]] || return 75
 done
}
[[ -t 0 ]] || { echo 'Abre una terminal interactiva de Termux.';exit 1; }
[[ ! -e "$HOME/TarsXWhatsapp/TarsPOS" && ! -e "$SVDIR/tars-commercial" && ! -L "$SVDIR/tars-commercial" ]] || { echo 'Instalación anterior detectada; no se sobrescribe.';exit 1; }
step '1/7 Dependencias'
pkg update
pkg install git nodejs-lts termux-services termux-api cloudflared openssl-tool coreutils util-linux tar curl clang libusb pkg-config -y
exec 9>"$HOME/.tars-setup.lock"
acquire_setup
step '2/7 Negocio y base de datos vacía'
if [[ -f "$root/runtime.cjs" ]] && { ! cmp -s "$root/runtime.cjs" "$here/runtime.cjs" || ! cmp -s "$root/control.cjs" "$here/control.cjs"; }; then
 echo 'Instalación existente. Se actualizará el código con respaldo, sin cambiar pedidos ni WhatsApp.'
 flock -u 9
 run upgrade
 acquire_setup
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
step '3/7 Vincular WhatsApp'
linked(){ node - "$root" <<'JS'
const fs=require('fs');try{const c=JSON.parse(fs.readFileSync(process.argv[2]+'/baileys_auth_info/creds.json'));process.exit(c.registered||c.account?0:1)}catch{process.exit(1)}
JS
}
if ! linked;then
 if [[ -e "$SVDIR/$name" || -L "$SVDIR/$name" ]];then
  echo 'Servidor ya preparado. WhatsApp se vincula desde TARS POS > Control del servidor.'
 else
  read -r -p '¿Vincular WhatsApp ahora? [s/N; N = más tarde] ' link_now
  if [[ "$link_now" == s || "$link_now" == S ]];then
   echo 'WhatsApp > Dispositivos vinculados > Vincular con número de teléfono.'
   if ! run pair;then echo 'WhatsApp no confirmado; el POS puede continuar sin conexión.';fi
  fi
 fi
fi
if linked;then echo 'Credenciales WhatsApp presentes; falta confirmar conexión real.';else echo 'WhatsApp pendiente. Puedes vincularlo desde Control del servidor. Continuando sin WhatsApp.';fi
step '4/7 Impresora y supervisor'
if [[ ! -x "$HOME/TarsPOS/printer_dynamic" ]];then run printer-install;fi
if [[ ! -e "$SVDIR/$name" ]];then run service;fi
if [[ ! -f "$root/control.cjs" ]];then echo 'Instalación R2 existente: ejecuta install.sh upgrade para conservar todo.';exit 1;fi
run control 9>&-
termux-wake-lock
tars_start_service "$name" || { echo 'Inicio POS no confirmado; instalación incompleta.' >&2;exit 1; }
step '5/7 Clave Android y comprobación'
# Keep local bootstrap key private for resumable setup; never send to external services.
keyfile="$root/.setup-android-key"
if [[ ! -f "$keyfile" ]];then
 flock -n "$root/.access-lock" node - "$root" "$keyfile" <<'JS'
const fs=require('fs'),[root,file]=process.argv.slice(2);const a=require(root+'/access');const label='android-setup-'+require('crypto').randomBytes(4).toString('hex');const key=a.issue(root,label);fs.writeFileSync(file,key,{flag:'wx',mode:0o600});
JS
fi
if ! node "$here/wait-ready.cjs" "$root";then
 echo "Diagnóstico de servicios (sin mostrar claves):"
 sv status tars-installer-control "$name" || true
 exit 1
fi
if [[ ! -f "$HOME/.termux/boot/tars-installer" ]];then run boot;fi
[[ -x "$HOME/.termux/boot/tars-installer" ]] || { echo "Hook Termux:Boot inválido." >&2;exit 1; }
tars_enable_service "$name" || { echo "Arranque POS no confirmado." >&2;exit 1; }
tars_enable_service tars-installer-control || { echo "Arranque supervisor no confirmado." >&2;exit 1; }
echo 'En la APK: IP 127.0.0.1 y clave individual (no compartir):'
cat "$keyfile";printf '\n'
read -r -p '¿Deseas copiar la clave al portapapeles local? [s/N] ' copy
if [[ "$copy" == s || "$copy" == S ]];then termux-clipboard-set < "$keyfile" || echo 'No se pudo copiar; usa la clave mostrada.';fi
step '6/7 Vinculación desde la aplicación'
echo 'En TARS POS > Control del servidor > Vincular con Central, introduce el código individual.'
echo 'No se solicita un código en Termux. La instalación local permanece operativa.'
step '7/7 Acceso privado y verificación final'
source "$here/connection.sh"
connection="$(tars_connection_mode)"
if [[ "$connection" == remote ]];then
 bash "$here/mobile-identity.sh" pos
 echo 'No se requiere IPv4. Falta probar la conexión móvil desde la aplicación y Central.'
 exit 0
fi
iphone=s
if [[ "$connection" == local ]];then iphone=n;fi
if [[ "$connection" == auto && ! -f "$HOME/.tars-central-agent/config.json" ]];then iphone=n;echo 'Acceso privado pendiente de vinculación desde la app.';fi
if [[ "$iphone" == s && ! -s "$HOME/.tars-tunnel/token" && ! -e "$SVDIR/tars-private-tls" && ! -L "$SVDIR/tars-private-tls" ]]; then
 read -r -p '¿Preparar acceso remoto iPhone? [S/n; n = solo Android local] ' iphone
fi
if [[ "$iphone" != n && "$iphone" != N ]];then
 until bash "$here/setup-remote.sh" --remote 9>&-;do
  if [[ "$?" == 2 ]];then echo "Instalación local operativa. Sin acceso privado por IP.";exit 0;fi
  echo 'Acceso remoto INCOMPLETO. Se conservan POS, WhatsApp, certificado y claves.'
  echo 'Revisa Wi-Fi, Internet y que el túnel del negocio esté autorizado.'
  read -r -p '¿Reintentar ahora sin salir del instalador? [S/n] ' retry
  if [[ "$retry" == n || "$retry" == N ]];then
   echo 'Instalación local operativa; acceso remoto pendiente.' >&2
   exit 1
  fi
 done
 echo 'RESULTADO: POS, HTTPS autenticado y Cloudflare conectado al borde.'
 echo 'Falta verificar WARP desde otra red y arranque tras reinicio físico.'
else
 if [[ "$connection" == local ]];then
  read -r -p '¿Preparar también Wi-Fi local con TLS? [s/N] ' lan
  if [[ "$lan" == s || "$lan" == S ]];then
   bash "$here/setup-remote.sh" --local 9>&- || { status=$?;[[ "$status" == 2 ]] || exit "$status"; }
  fi
 fi
 echo 'Android local operativo. No se activó acceso remoto.'
fi
echo 'INSTALACIÓN LOCAL: API verificada; vinculación Central desde la app si aún está pendiente.'
echo 'TARS POS preparado. Completa Ajustes > Configuración del negocio y Productos.'
echo 'El bot está desactivado hasta que lo habilites. Valida impresora, WhatsApp y reinicio físico antes de pedidos reales.'
