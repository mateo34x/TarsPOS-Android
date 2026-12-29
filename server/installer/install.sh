#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
repo="$(cd "$here/../.." && pwd -P)"
prefix="${PREFIX:?Ejecuta en Termux}"
root="$HOME/.tars-pos-installer"
svc="$prefix/var/service"
name=tars-installer-pos
state="$HOME/.tars-services"
export SVDIR="$svc"
cmd="${1:-all}"
fail(){ echo "$*" >&2; exit 1; }
need(){ for t in "$@"; do command -v "$t" >/dev/null || fail "Falta $t; instala los paquetes de la guía."; done; }
guard(){ [[ ! -e "$HOME/TarsXWhatsapp/TarsPOS" && ! -e "$svc/tars-commercial" && ! -L "$svc/tars-commercial" ]] || fail 'Detecté la instalación anterior. Usa un Android nuevo; no se sobrescribe.'; }
ready(){ test -f "$root/business.json" && test -f "$root/runtime.cjs" || fail 'Ejecuta prepare primero.'; }
case "$cmd" in
 delivery)
  guard;ready
  if [[ -f "$root/business-settings.js" ]]; then
   echo 'Abre TARS POS → Ajustes → Configuración del negocio → Configuración de domicilios.'
  else
   bash "$here/delivery-setup.sh"
  fi
  ;;
 upgrade)
  guard;ready;bash "$here/upgrade.sh"
  ;;
 control)
  ready;bash "$here/control-service.sh"
  ;;
 all)
  guard
  bash "$here/setup-all.sh"
  ;;
 menu)
  echo 'TARS POS Installer · 1.0.0 candidato'
  echo 'all | upgrade | delivery | control | prepare | pair | service | start | stop | status | key NOMBRE | backup | tls IP | tunnel | boot | printer-install | printer'
  ;;
 prepare)
  guard;need node npm flock
  [[ ! -e "$root" ]] || fail 'Ya existe una instalación. No se sobrescribe.'
  read -r -p 'Nombre del negocio [TARS POS]: ' business
  business="${business:-TARS POS}"
  read -r -p 'Dirección de recogida (opcional, se puede completar en la app): ' address
  phone='' # Contacto comercial opcional: se configura en la aplicación.
  stage="$(mktemp -d "$HOME/.tars-setup.XXXXXX")"
  trap 'rm -rf "$stage"' EXIT
  for n in access app-api payment-accounts auth-store business-settings catalog commercial draft-flow draft-store order-change order-interpreter payment whatsapp-menu emergency-alert read-model reconnect-policy recovery-store session-guard smart-orders usb-printer intelligence pii-redactor autonomous-agent autonomous-turn-metrics sqlite-preflight inbound-ledger tool-schemas tars-brain tars-runtime-bridge rt-runtime rt-schema rt-store rt-domain-pos rt-agent; do cp "$repo/server/commercial/$n.js" "$stage/"; done
  cp "$here/"{config.cjs,runtime.cjs,control.cjs,recover-control.sh} "$stage/"
  cp "$here/"{central-enroll.sh,supervisor-ready.sh} "$stage/"
  cp "$repo/central/agent.mjs" "$stage/pos-central-agent.mjs"
  cp "$repo/central/agent-ready.mjs" "$stage/pos-central-ready.mjs"
  node - "$stage" "$business" "$address" "$phone" <<'JS'
const [root,name,address,phone]=process.argv.slice(2);
require(root+'/config.cjs').create(root,{name,address,phone});
JS
  cp "$here/runtime-deps/"{package.json,package-lock.json} "$stage/"
  (cd "$stage"; npm ci --omit=dev --ignore-scripts --no-audit --no-fund; node runtime.cjs --check)
  mv -T "$stage" "$root"
  echo 'Instalación limpia preparada. Bot desactivado. WhatsApp puede vincularse más tarde.'
  ;;
 pair)
  guard;ready;need flock
  [[ ! -e "$svc/$name" && ! -L "$svc/$name" ]] || fail 'Servicio ya instalado. No vuelvas a vincular sin diagnóstico.'
  read -r -p 'Número WhatsApp (prefijo internacional, solo dígitos): ' pair_phone
  [[ "$pair_phone" =~ ^[1-9][0-9]{7,14}$ ]] || fail 'Número internacional inválido.'
  printf '%s\n' "$pair_phone" | flock -n -E 73 --no-fork "$root/.lock" node "$root/runtime.cjs" --pair
  unset pair_phone
  ;;
 service)
  guard;ready;need sv svlogd flock
  mkdir -p -m 700 "$state" "$state/log/$name" "$svc"
  dest="$state/$name"
  if [[ -e "$svc/$name" || -L "$svc/$name" ]]; then
   [[ -L "$svc/$name" && "$(readlink "$svc/$name")" == "$dest" && -x "$dest/run" ]] || fail 'Servicio existente requiere revisión.'
   exit 0
  fi
  if [[ -d "$dest" ]]; then
   [[ -x "$dest/run" && -x "$dest/log/run" ]] && grep -Fq "$root/runtime.cjs" "$dest/run" || fail 'Servicio existente requiere revisión.'
   ln -sT "$dest" "$svc/$name"
   exit 0
  fi
  stage="$(mktemp -d "$state/.install.XXXXXX")";trap 'rm -rf "$stage"' EXIT
  mkdir "$stage/log"
  printf 's250000\nn5\n' > "$state/log/$name/config"
  printf '#!%s/bin/bash\nset -e\numask 077\nexec 2>&1\ncd %q\nexec flock -n -E 73 --no-fork %q node %q\n' "$prefix" "$root" "$root/.lock" "$root/runtime.cjs" > "$stage/run"
  printf '#!%s/bin/bash\nif [[ "$1" == 73 || "$1" == 78 ]]; then touch down; sv down .; else sleep 5; fi\n' "$prefix" > "$stage/finish"
  printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$prefix" "$state/log/$name" > "$stage/log/run"
  chmod 700 "$stage/run" "$stage/finish" "$stage/log/run";touch "$stage/down"
  mv -T "$stage" "$dest";ln -sT "$dest" "$svc/$name"
  echo 'Servicio instalado, detenido. Abre una sesión nueva de Termux y ejecuta start.'
  ;;
 start) ready;termux-wake-lock;sv start "$name";;
 stop) sv -w 30 stop "$name";;
 status) sv status "$name"; tail -n 20 "$state/log/$name/current" 2>/dev/null || true;;
 key)
  ready;label="${2:?Indica nombre de dispositivo}"
  # Access registry uses atomic writes. Serialize installer-side issuance.
  flock -n "$root/.access-lock" node - "$root" "$label" <<'JS'
const [root,label]=process.argv.slice(2);const a=require(root+'/access');if(Object.hasOwn(a.read(root),label))throw Error('Nombre existente; no se sustituye');console.log('Clave individual (no compartir): '+a.issue(root,label));
JS
  ;;
 backup)
  ready;need flock tar sha256sum
  if [[ -e "$svc/$name" ]]; then sv -w 30 stop "$name";fi
  mkdir -p -m 700 "$HOME/tars-respaldos"
  out="$(mktemp -d "$HOME/tars-respaldos/installer.XXXXXX")"
  flock -n "$root/.lock" tar --exclude=node_modules --exclude=.lock --exclude=.access-lock -C "$root" -cf "$out/pos.tar" .
  (cd "$out";sha256sum pos.tar > SHA256SUMS;sha256sum -c SHA256SUMS)
  echo "Respaldo privado: $out (sesión y datos sensibles; no enviar a terceros)"
  ;;
 tls) ready;bash "$repo/server/termux/install-private.sh" tls "${2:?IP privada del nuevo Android}";;
 tunnel) ready;bash "$repo/server/termux/install-private.sh" tunnel;;
 boot)
  ready;need sv-enable;test -L "$svc/$name"
  dir="$HOME/.termux/boot";mkdir -p -m 700 "$dir"
  [[ ! -e "$dir/tars-installer" ]] || fail 'Hook existente.'
  printf '#!%s/bin/bash\ntermux-wake-lock\nsource "%s/etc/profile.d/start-services.sh"\n' "$prefix" "$prefix" > "$dir/tars-installer"
  chmod 700 "$dir/tars-installer";sv-enable "$name"
  echo 'Abre Termux:Boot (misma distribución) y valida arranque físico.'
  ;;
 printer-install)
  guard;ready;need clang pkg-config
  mkdir -p -m 700 "$HOME/TarsPOS"
  [[ ! -e "$HOME/TarsPOS/printer_dynamic" ]] || fail 'Controlador existente; no se sobrescribe.'
  target="$(mktemp "$HOME/TarsPOS/.printer.XXXXXX")";trap 'rm -f "$target"' EXIT
  clang -std=gnu11 -O2 -Wall -Wextra -Werror "$here/printer_dynamic.c" -o "$target" $(pkg-config --cflags --libs libusb-1.0)
  chmod 700 "$target";mv -T "$target" "$HOME/TarsPOS/printer_dynamic"
  echo 'Controlador USB Printer Class instalado. Falta comprobar hardware físico.'
  ;;
 printer)
  ready;need termux-usb
  termux-usb -l
  if [[ ! -x "$HOME/TarsPOS/printer_dynamic" ]]; then fail 'Falta el controlador USB printer_dynamic compatible; no se simula impresión real.';fi
  echo 'Controlador presente. Concede permiso USB y prueba un comprobante controlado.'
  ;;
 *) fail 'Comando desconocido. Ejecuta menu.';;
esac
