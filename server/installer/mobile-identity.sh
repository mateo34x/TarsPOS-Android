#!/usr/bin/env bash
# Prepare an identity only. This never enrolls, opens a port or starts an agent.
set -euo pipefail
umask 077
case "${1:-}" in
 pos) root="$HOME/.tars-pos-installer";lan="$HOME/.tars-private";[[ ! -e "$root/pet-mode" ]] ;;
 pet) root="$HOME/.tars-pet";lan="$root/tls";[[ -f "$root/pet-mode" ]] ;;
 *) exit 64 ;;
esac
[[ -d "$root" && ! -L "$root" && -f "$root/access.js" && ! -L "$lan" ]]
exec 7>"$root/.access-lock"
flock -w 10 -E 75 7
dir="$root/mobile-tls"
[[ ! -L "$dir" ]]
if [[ ! -e "$dir" ]];then
 if [[ -e "$lan/cert.pem" || -e "$lan/key.pem" || -L "$lan/cert.pem" || -L "$lan/key.pem" ]];then
  dir="$lan"
 else
  tmp="$(mktemp -d "$root/.mobile-tls.XXXXXX")"
  trap 'rm -rf "$tmp"' EXIT
  openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj '/CN=tars.invalid' \
   -addext 'subjectAltName=DNS:tars.invalid' -addext 'basicConstraints=critical,CA:FALSE' \
   -addext 'extendedKeyUsage=serverAuth' -keyout "$tmp/key.pem" -out "$tmp/cert.pem"
  mv -T "$tmp" "$dir"
 fi
fi
node - "$root" "$dir" <<'JS'
const [root,dir]=process.argv.slice(2),fs=require('node:fs'),crypto=require('node:crypto');
const access=require(root+'/access.js');
function read(file,secret=false){
 const s=fs.lstatSync(file);
 if(!s.isFile()||(secret&&(s.mode&0o077)))throw Error('Archivo o permisos no válidos');
 return fs.readFileSync(file);
}
const cert=new crypto.X509Certificate(read(dir+'/cert.pem'));
if(!cert.checkPrivateKey(crypto.createPrivateKey(read(dir+'/key.pem',true)))||
 !cert.verify(cert.publicKey)||!(Date.parse(cert.validFrom)<=Date.now()&&Date.parse(cert.validTo)>Date.now()+86400000))
 throw Error('Certificado existente inválido. No se reemplaza.');
const file=root+'/.setup-iphone-key';
if(!fs.lstatSync(file,{throwIfNoEntry:false})){
 const label='mobile-'+crypto.randomBytes(8).toString('hex');
 const key=access.issue(root,label);
 try{fs.writeFileSync(file,key,{flag:'wx',mode:0o600});}
 catch(e){access.revoke(root,label);throw e;}
}
if(!access.identify(root,'Bearer '+read(file,true).toString().trim()))throw Error('Clave revocada. Se conserva el registro.');
console.log('Huella SHA-256',cert.fingerprint256.replaceAll(':','').toLowerCase());
console.log('Identidad preparada. El acceso remoto sigue pendiente de verificación.');
JS
