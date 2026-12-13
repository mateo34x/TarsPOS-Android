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
 if [[ -d "$dest" ]]; then
  [[ -x "$dest/run" && -x "$dest/log/run" ]] && grep -Fq "$root/control.cjs" "$dest/run" || { echo 'Supervisor previo requiere revisión';exit 1; }
  ln -sT "$dest" "$SVDIR/$name"
 else
 stage="$(mktemp -d "$state/.control.XXXXXX")"
 trap 'rm -rf "$stage"' EXIT
 mkdir "$stage/log"
 printf '#!%s/bin/bash\nset -e\numask 077\nexec 2>&1\ncd %q\nexec node %q\n' "$PREFIX" "$root" "$root/control.cjs" > "$stage/run"
 printf '#!%s/bin/bash\nsleep 5\n' "$PREFIX" > "$stage/finish"
 printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$PREFIX" "$state/log/$name" > "$stage/log/run"
 printf 's100000\nn3\n' > "$state/log/$name/config"
 chmod 700 "$stage/run" "$stage/finish" "$stage/log/run"
 mv -T "$stage" "$dest"
 ln -sT "$dest" "$SVDIR/$name"
 fi
fi
bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"' 9>&- || true
for i in $(seq 1 25);do if sv status "$name" >/dev/null 2>&1;then break;fi;sleep 1;done
sv-enable "$name"
sv -w 15 start "$name"
