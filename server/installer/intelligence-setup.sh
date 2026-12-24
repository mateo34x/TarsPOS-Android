#!/usr/bin/env bash
# Configuration remains in Termux private storage. Never paste secrets into chat.
set -euo pipefail
umask 077
dir="$HOME/.tars-intelligence"
mkdir -p "$dir"
chmod 700 "$dir"
case "${1:-setup}" in
status) node - "$dir" <<'JS'
const fs=require('node:fs'),p=process.argv[2];let c={};try{c=JSON.parse(fs.readFileSync(p+'/config.json'))}catch{}
let n=0;try{n=fs.readdirSync(p+'/usage/'+new Date().toISOString().slice(0,10)).filter(x=>/^\d+\.call$/.test(x)).length}catch{}
console.log(JSON.stringify({enabled:c.enabled===true,configured:!!c.token,used:n,limit:300,reset:'UTC 00:00'},null,2))
JS
;;
off|on)
 node - "$dir" "$1" <<'JS'
const fs=require('node:fs'),[p,op]=process.argv.slice(2),f=p+'/config.json',c=JSON.parse(fs.readFileSync(f));
if(op==='on'&&c.freePlanConfirmed!==true)throw Error('Confirma primero el plan gratuito.');
c.enabled=op==='on';fs.writeFileSync(f+'.new',JSON.stringify(c),{mode:0o600});fs.renameSync(f+'.new',f);console.log(c.enabled?'IA habilitada':'IA deshabilitada. El bot tradicional sigue funcionando.')
JS
;;
setup)
 echo 'Usa una cuenta Cloudflare Workers Free sin facturación de Workers AI y un token restringido a Workers AI.'
 read -r -p 'Confirmas plan gratuito y autorizas enviar consultas filtradas a Cloudflare (SI): ' confirm
 [[ "$confirm" == SI ]] || { echo 'Sin cambios.';exit 0; }
 read -r -p 'Cloudflare Account ID: ' account
 read -r -s -p 'API Token (no se muestra): ' token;echo
 printf '%s\n%s\n' "$account" "$token" | node -e '
 const fs=require("node:fs"),p=process.argv[1],v=fs.readFileSync(0,"utf8").split("\n");
 if(!/^[a-f0-9]{32}$/i.test(v[0])||!/^[A-Za-z0-9_-]{20,200}$/.test(v[1]))throw Error("Credenciales con formato inválido");
 const f=p+"/config.json";fs.writeFileSync(f+".new",JSON.stringify({enabled:true,freePlanConfirmed:true,account:v[0],token:v[1]}),{mode:0o600});fs.renameSync(f+".new",f);console.log("Configuración privada guardada. No se ha probado el token aún.");
 ' "$dir"
 unset token
;;
*) echo 'Uso: bash intelligence-setup.sh [setup|status|on|off]';exit 2;;
esac
