# stdout contains only the selected address. Return 2 to defer LAN setup.
tars_lan_address() {
 local ip
 ip="$(node -e 'const a=(require("node:os").networkInterfaces().wlan0||[]).filter(x=>x.family==="IPv4"&&!x.internal);if(a.length===1)console.log(a[0].address)' 2>/dev/null || true)"
 while true;do
  if [[ -n "$ip" ]];then
   if node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("node:net").isIPv4(h)||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip";then
    printf '%s\n' "$ip";return 0
   fi
   echo 'IPv4 privada inválida. Puedes continuar sin Wi-Fi.' >&2
  fi
  read -r -p 'IPv4 privada del servidor [Enter para omitir]: ' ip || return 2
  [[ -n "$ip" ]] || return 2
 done
}

tars_connection_mode(){
 local selection
 while true;do
  read -r -p 'Conexión [1 automática, 2 local, 3 remota con datos móviles]: ' selection || return 1
  case "$selection" in
   ''|1) echo auto;return ;;
   2) echo local;return ;;
   3) echo remote;return ;;
   *) echo 'Elige 1, 2 o 3.' >&2 ;;
  esac
 done
}
