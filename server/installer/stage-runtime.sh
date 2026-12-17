# Sourced by the upgrader. Build the complete dependency tree away from live data.
prepare_runtime() {
 local candidate="$stage/candidate" f
 for f in node_modules package.json package-lock.json; do
  [[ ! -L "$root/$f" ]] || { echo "Enlace inesperado: $f" >&2; return 1; }
 done
 [[ ! -e "$root/node_modules" || -d "$root/node_modules" ]] || return 1
 mkdir -m 700 "$candidate"
 cp "$repo/server/installer/runtime-deps/"{package.json,package-lock.json} "$stage/new/"
 cp "$stage/new/"* "$candidate/"
 (
  cd "$candidate"
  export HOME="$candidate" npm_config_cache="${npm_config_cache:-$root/../.npm}"
  npm ci --prefer-offline --omit=dev --ignore-scripts --no-audit --no-fund --fetch-retries=1 --fetch-timeout=30000
  node -e "require('./config.cjs').create('.', {name:'TARS QA',address:'',phone:''})"
  if [[ -f "$root/pet-mode" ]]; then
   touch pet-mode
   node -e "require('node:assert/strict').equal(typeof require('./pet').createPet,'function')"
  fi
  node runtime.cjs --check
 )
}
activate_dependencies() {
 if [[ -d "$root/node_modules" ]]; then
  mv -T "$root/node_modules" "$stage/previous_modules"
 fi
 mv -T "$stage/candidate/node_modules" "$root/node_modules"
}
restore_dependencies() {
 if [[ ! -d "$stage/candidate/node_modules" && -d "$root/node_modules" ]]; then
  mv -T "$root/node_modules" "$stage/rejected_modules" || return 1
 fi
 if [[ -d "$stage/previous_modules" ]]; then
  mv -T "$stage/previous_modules" "$root/node_modules" || return 1
 fi
}
verify_snapshot() {
 local archive="$1"
 (
  cd "$backup"
  tar -tf "$archive" >/dev/null || exit 1
  tar -df "$archive" -C "$root" || exit 1
  local f
  local -a candidates=(.tars-intelligence/config.json) private=()
  case "$archive" in
   pos.tar) candidates+=(.tars-central-agent/config.json .tars-private/cert.pem .tars-private/key.pem .tars-tunnel/token) ;;
   pet.tar) candidates+=(.tars-pet-central-agent/config.json) ;;
   *) exit 1 ;;
  esac
  for f in "${candidates[@]}";do
   [[ ! -L "$HOME/${f%/*}" && ! -L "$HOME/$f" ]] || exit 1
   [[ -e "$HOME/$f" ]] || continue
   [[ -f "$HOME/$f" ]] || exit 1
   private+=("$f")
  done
  set -- "$archive"
  if (( ${#private[@]} ));then
   tar -C "$HOME" -cf private.tar -- "${private[@]}" || exit 1
   chmod 600 private.tar || exit 1
   tar -df private.tar -C "$HOME" || exit 1
   set -- "$@" private.tar
  fi
  if [[ -f "$stage/driver.new" ]]; then
   cp -p "$driver" printer_dynamic.previous
   set -- "$@" printer_dynamic.previous
  fi
  sha256sum "$@" > SHA256SUMS
  sha256sum -c SHA256SUMS
 )
}
