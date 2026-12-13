#!/usr/bin/env bash
# Wait for runsvdir discovery, never restart unrelated services.
tars_supervisor_bootstrap(){
 [[ -r "$PREFIX/etc/profile.d/start-services.sh" ]] || return 1
 bash -c 'source "$PREFIX/etc/profile.d/start-services.sh"' 8>&- 9>&-
}
tars_wait_supervisor(){
 local name="$1" i
 [[ -d "$SVDIR/$name" && -x "$SVDIR/$name/run" ]] || return 1
 for ((i=0;i<45;i++));do
  if [[ -p "$SVDIR/$name/supervise/ok" ]] && sv status "$name" >/dev/null 2>&1;then return 0;fi
  if ((i==0||i==15||i==30));then tars_supervisor_bootstrap || true;fi
  sleep 1
 done
 echo "Supervisor no detectó $name tras los reintentos." >&2;return 1
}
tars_start_service(){
 local name="$1" i status
 for ((i=0;i<3;i++));do
  tars_wait_supervisor "$name" || return 1
  if sv -w 20 start "$name" 8>&- 9>&-;then
   status="$(sv status "$name" 2>/dev/null)" || status=''
   if [[ "$status" == run:* ]];then return 0;fi
  fi
  sleep 2
 done
 echo "No se confirmó el arranque de $name." >&2;return 1
}
tars_enable_service(){
 local name="$1" status
 tars_start_service "$name" || return 1
 sv-enable "$name" 8>&- 9>&- || return 1
 [[ ! -e "$SVDIR/$name/down" ]] || return 1
 status="$(sv status "$name" 2>/dev/null)" || return 1
 [[ "$status" == run:* ]]
}
