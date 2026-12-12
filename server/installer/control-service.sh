#!/usr/bin/env bash
set -euo pipefail
umask 077
root="$HOME/.tars-pos-installer"
state="$HOME/.tars-services"
export SVDIR="$PREFIX/var/service"
name=tars-installer-control
mkdir -p "$SVDIR" "$state/log/$name"
dest="$state/$name"
if [[ ! -e "$SVDIR/$name" && ! -L "$SVDIR/$name" ]];then
 [[ ! -e "$dest" ]] || { echo 'Supervisor previo requiere revisión';exit 1; }
 mkdir -m 700 "$dest";mkdir "$dest/log"
 printf '#!%s/bin/bash\nset -e\numask 077\nexec 2>&1\ncd %q\nexec node %q\n' "$PREFIX" "$root" "$root/control.cjs" > "$dest/run"
 printf '#!%s/bin/bash\nsleep 5\n' "$PREFIX" > "$dest/finish"
 printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$PREFIX" "$state/log/$name" > "$dest/log/run"
 printf 's100000\nn3\n' > "$state/log/$name/config"
 chmod 700 "$dest/run" "$dest/finish" "$dest/log/run"
 ln -sT "$dest" "$SVDIR/$name"
fi
bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"' 9>&- || true
for i in $(seq 1 25);do if sv status "$name" >/dev/null 2>&1;then break;fi;sleep 1;done
sv-enable "$name"
sv -w 15 start "$name"
