#!/usr/bin/env bash
set -euo pipefail
umask 077
ip="$1"
pin="744dbf6e2d5c67deb3d6be487bf7aeed77f639d1"
branch="pet-intelligence-v021"
folder="TARS-Pet"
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
printf '%s\n' "$ip" | bash "$repo/pet/remote-setup.sh"
echo 'Comprueba desde iPhone con datos móviles y Cloudflare One. No compartas las credenciales.'
read -r -p 'Pulsa Enter para cerrar.' _ || true
