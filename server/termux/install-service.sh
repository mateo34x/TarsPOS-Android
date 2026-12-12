#!/usr/bin/env bash
set -euo pipefail
umask 077

prefix="${PREFIX:?Ejecuta desde Termux}"
state="$HOME/.tars-services"
services="$prefix/var/service"
mode="${1:?Uso: bash install-service.sh pilot RUTA_AUTOCONNECT | commercial RUTA_PAQUETE RUTA_BOT ARCHIVO_ENV}"
source_dir="$(cd "${2:?Indica la ruta de la versión}" && pwd -P)"
for tool in sv svlogd; do command -v "$tool" >/dev/null; done

case "$mode" in
 pilot)
  name=tars-autoconnect
  test -f "$source_dir/run.mjs"
  test -f "$HOME/.tars-autoconnect/config.json"
  command -v cloudflared >/dev/null
  if [[ -e "$HOME/.termux/boot/tars-autoconnect" ]]; then
   echo 'Retira el lanzador piloto antiguo de ~/.termux/boot antes de configurar el supervisor.' >&2
   exit 2
  fi
  ;;
 commercial)
  name=tars-commercial
  bot="$(cd "${3:?Indica el árbol comercial}" && pwd -P)"
  config="$(realpath "${4:?Indica el archivo privado de configuración}")"
  test -f "$config"
  test "$(stat -c %a "$config")" = 600
  bash "$source_dir/preflight.sh" "$bot"
  ;;
 *) echo 'Servicio desconocido.' >&2; exit 2 ;;
esac

mkdir -p -m 700 "$state" "$state/log" "$services"
destination="$state/$name"
logs="$state/log/$name"
if [[ -e "$services/$name" || -L "$services/$name" || -e "$destination" || -L "$destination" ]]; then
 echo "El servicio ya existe: $name" >&2
 exit 2
fi
mkdir -p -m 700 "$logs"
printf 's250000\nn5\n' > "$logs/config"
stage="$(mktemp -d "$state/.service.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/log"
cat > "$stage/run" <<RUN
#!$prefix/bin/bash
set -euo pipefail
umask 077
exec 2>&1
RUN
if [[ "$mode" == pilot ]]; then
 printf 'exec node %q\n' "$source_dir/run.mjs" >> "$stage/run"
else
 {
  printf 'cd %q\n' "$bot"
  printf 'set -a\nsource %q\nset +a\n' "$config"
  printf 'exec bash %q %q\n' "$source_dir/start.sh" "$bot"
 } >> "$stage/run"
fi
{
 printf '#!%s/bin/bash\n' "$prefix"
 cat <<'FINISH'
# Require inspection for an existing process or a session/configuration stop.
if [[ "$1" == 73 || "$1" == 78 ]]; then
    touch down
    sv down .
else
    sleep 5
fi
FINISH
} > "$stage/finish"
printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$prefix" "$logs" > "$stage/log/run"
chmod 700 "$stage/run" "$stage/finish" "$stage/log/run"
touch "$stage/down"
mv -T "$stage" "$destination"
ln -sT "$destination" "$services/$name"
echo "Supervisor instalado y detenido: $name"
