#!/usr/bin/env bash
# Run after local HTTPS validation, with a version-pinned checkout. Never change Central policies.
set -euo pipefail
umask 077
ip="$1"
pin="f5af4b22e075acdbf8d89f0e5a97070c191b0b7e"
branch="integration/pos-termux-20261217"
folder="TARS-POS"
repo=""
command -v git >/dev/null || pkg install git -y
command -v cloudflared >/dev/null || pkg install cloudflared -y
for candidate in "$HOME/$folder" "$HOME/$folder"-Update.* "$HOME/$folder"-Remote.*;do
 if [[ -d "$candidate/.git" && "$(git -C "$candidate" rev-parse HEAD)" == "$pin" && -z "$(git -C "$candidate" status --porcelain --untracked-files=no)" ]];then repo="$candidate";break;fi
done
if [[ -z "$repo" ]];then
 repo="$(mktemp -d "$HOME/$folder-Remote.XXXXXX")"
 git clone --branch "$branch" --single-branch https://github.com/mateo34x/TarsPOS-Android.git "$repo"
 git -C "$repo" checkout --detach "$pin"
fi
bash "$repo/server/installer/setup-remote.sh" --remote
echo 'Comprueba desde iPhone con datos móviles y Cloudflare One. No compartas las credenciales.'
read -r -p 'Pulsa Enter para cerrar.' _ || true
