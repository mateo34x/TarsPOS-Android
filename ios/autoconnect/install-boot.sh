#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
dir="$(cd "$(dirname "$0")" && pwd)"
command -v node >/dev/null
command -v cloudflared >/dev/null
command -v flock >/dev/null
test -f "$HOME/.tars-autoconnect/config.json"
mkdir -p "$HOME/.termux/boot" "$HOME/.tars-autoconnect"
chmod 700 "$HOME/.tars-autoconnect"
# Termux:Boot must be installed and opened once, and Android must permit it.
printf '%s\n' "$dir" > "$HOME/.tars-autoconnect/source-dir"
cat > "$HOME/.termux/boot/tars-autoconnect" <<'SH'
#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
root="$HOME/.tars-autoconnect"
dir="$(cat "$root/source-dir")"
cd "$dir"
exec 9>"$root/boot.lock"
flock -n 9 || exit 0
while true; do
  node run.mjs >>"$root/boot.log" 2>&1 || true
  sleep 15
done
SH
chmod 700 "$HOME/.termux/boot/tars-autoconnect"
echo "Inicio piloto configurado. No inicia ni modifica el bot comercial."
echo "Abre Termux:Boot una vez. Reinicia solo durante una ventana de prueba."
