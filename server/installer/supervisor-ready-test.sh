#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
source "$here/supervisor-ready.sh"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
export SVDIR="$temp/services"
mkdir -p "$SVDIR/test/supervise"
touch "$SVDIR/test/down"
printf '#!/bin/sh\nexit 0\n' > "$SVDIR/test/run";chmod 700 "$SVDIR/test/run"
attempts=0;starts=0;running=0;boots=0
tars_supervisor_bootstrap(){ boots=$((boots+1)); }
sleep(){ attempts=$((attempts+1));if ((attempts==3));then mkfifo "$SVDIR/test/supervise/ok";fi; }
sv(){
 if [[ "$1" == status ]];then
  [[ -p "$SVDIR/$2/supervise/ok" ]] || return 1
  if ((running));then echo 'run: test: (pid 1) 1s';else echo 'down: test: 1s';fi
 elif [[ "$1" == -w && "$3" == start ]];then
  [[ -p "$SVDIR/$4/supervise/ok" ]] || return 1
  starts=$((starts+1));if ((starts==1));then return 1;fi
  running=1
 else return 1;fi
}
sv-enable(){ rm -f "$SVDIR/$1/down"; }
tars_enable_service test
[[ "$attempts" -ge 3 && "$starts" -eq 2 && "$boots" -ge 1 && ! -e "$SVDIR/test/down" ]]
rm "$SVDIR/test/supervise/ok"
attempts=10;starts=0
if tars_start_service test;then echo 'Expected failure for missing supervisor';exit 1;fi
[[ "$starts" -eq 0 ]]
echo 'Supervisor readiness and persistent startup regression passed'
