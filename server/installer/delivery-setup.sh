#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pos-installer"
export SVDIR="$PREFIX/var/service"
[[ -t 0 ]] || { echo 'Ejecuta en Termux interactivo';exit 1; }
exec 9>"$HOME/.tars-setup.lock";flock -n 9
[[ -f "$root/business.json" && -f "$root/config.cjs" ]] || { echo 'Instalación no preparada';exit 1; }
echo 'Configura las tarifas propias de tu negocio. El modo automático se activa luego desde TARS POS.'
read -r -s -p 'Clave Geoapify (no se muestra): ' key;printf '\n'
read -r -p 'Latitud del negocio (punto decimal): ' lat
read -r -p 'Longitud del negocio (punto decimal): ' lng
read -r -p 'Tarifa base COP: ' base
read -r -p 'Kilómetros incluidos en la tarifa base: ' inc
read -r -p 'COP por km adicional (redondeo hacia arriba): ' per
read -r -p 'Distancia máxima en km: ' max
read -r -p 'Recargo sábado/domingo COP (0 si no aplica): ' surcharge
skm=7;start=16:00
if [[ "$surcharge" != 0 ]];then
 read -r -p 'Recargo a partir de más de cuántos km: ' skm
 read -r -p 'Hora inicial del recargo (HH:MM): ' start
fi
node --check "$here/config.cjs"
stage="$(mktemp -d "$root/.delivery.XXXXXX")";trap 'rm -rf "$stage"' EXIT
printf '%s\0' "$key" "$lat" "$lng" "$base" "$inc" "$per" "$max" "$surcharge" "$skm" "$start" | node -e '
const fs=require("node:fs"),[cfgPath,root,stage]=process.argv.slice(1),cfg=require(cfgPath);
const [key,...v]=fs.readFileSync(0,"utf8").split("\0");if(v.slice(0,8).some(x=>!x.trim()))throw Error("Completa todos los valores");
const [lat,lng,base,included,per,max,surcharge,surchargeKm]=v.slice(0,8).map(Number);
const d={key,lat,lng,base,included,per,max,surcharge,surchargeKm,surchargeStart:v[8]};
cfg.validateDelivery(d);const c={...cfg.read(root),delivery:d};cfg.validate(c);
fs.writeFileSync(stage+"/business.json",JSON.stringify(c,null,2),{mode:0o600,flag:"wx"});
' "$here/config.cjs" "$root" "$stage"
unset key
echo 'Se reiniciará solamente el servicio POS para cargar las tarifas. No se borran pedidos ni WhatsApp.'
read -r -p '¿Aplicar ahora? [s/N] ' answer
[[ "$answer" == s || "$answer" == S ]] || exit 0
name=tars-installer-pos
was=0;if sv status "$name" | grep -q '^run:';then was=1;fi
sv -w 30 stop "$name"
cp -p "$root/business.json" "$stage/old-business.json"
cp -p "$root/config.cjs" "$stage/old-config.cjs"
install -m 600 "$here/config.cjs" "$stage/config.cjs"
if ! { mv -T "$stage/business.json" "$root/business.json" && mv -T "$stage/config.cjs" "$root/config.cjs" && node "$root/runtime.cjs" --check; };then
 mv -T "$stage/old-business.json" "$root/business.json";mv -T "$stage/old-config.cjs" "$root/config.cjs"
 if [[ "$was" == 1 ]];then sv start "$name";fi
 echo 'No se pudo configurar; restaurada configuración anterior.' >&2;exit 1
fi
if [[ "$was" == 1 ]];then sv -w 20 start "$name";fi
echo 'Tarifas guardadas. En la APK, modo REAL > Domicilios > Automático (Geoapify). Comprueba una cotización real de prueba antes de aceptar pedidos.'
