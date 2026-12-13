#!/data/data/com.termux/files/usr/bin/bash
# Android RUN_COMMAND only launches this script, without arguments.
set -euo pipefail
umask 077
[[ "$#" == 0 ]]
root="$HOME/.tars-pos-installer"
export SVDIR="${PREFIX:?Termux requerido}/var/service"
name=tars-installer-control
test -f "$root/control.cjs"
test -d "$SVDIR/$name"
exec 9>"$root/.recover-control.lock"
flock -n 9 || exit 0
bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"' 9>&-
for _ in $(seq 1 15); do
 if sv status "$name" >/dev/null 2>&1; then exec sv -w 15 start "$name"; fi
 sleep 1
done
echo 'Supervisor no disponible. Revisa termux-services.' >&2
exit 1
