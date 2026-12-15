#!/usr/bin/env bash
# TARS APP · local TLS only. No Cloudflare, WAN rules, updates or bot restarts.
set -euo pipefail
umask 077
trap 'echo "Configuración no confirmada. No borres los datos; revisa la IP y los servicios." >&2' ERR
ip="$1"
[[ -t 0 && -n "$PREFIX" && -n "$HOME" ]]
root="$HOME/.tars-pos-installer"
state="$HOME/.tars-private"
certdir="$state"
export SVDIR="$PREFIX/var/service"
[[ -d "$root" && ! -L "$root" && -f "$root/control.cjs" && -f "$root/access.js" && -f "$root/.setup-android-key" ]] || { echo 'Instala primero el servidor de este producto.';exit 1; }
[[ ! -e "$root/pet-mode" ]]
for t in node openssl flock sv sv-enable svlogd;do command -v "$t" >/dev/null || { echo "Falta $t en Termux. Completa la instalación original.";exit 1; };done
node -e 'const h=process.argv[1],v=h.split(".").map(Number);if(!require("net").isIPv4(h)||v[3]===0||v[3]===255||!(v[0]===10||(v[0]===172&&v[1]>=16&&v[1]<=31)||(v[0]===192&&v[1]===168)))process.exit(1)' "$ip"
exec 8>"$HOME/.tars-remote.lock";flock -n 8 || { echo 'Ya hay una configuración en curso; cierra el asistente anterior y vuelve a intentar.' >&2;exit 1; }
[[ ! -L "$state" && ! -L "$certdir" ]] || exit 1
mkdir -p -m 700 "$state" "$certdir" "$SVDIR"
name=tars-private-tls
dest="$state/$name"
cert="$certdir/cert.pem"
priv="$certdir/key.pem"
keyfile="$root/.setup-iphone-key"
log="$state/log-$name"
if [[ -e "$SVDIR/$name" || -L "$SVDIR/$name" ]];then
 [[ -L "$SVDIR/$name" && "$(readlink "$SVDIR/$name")" == "$dest" ]] || { echo 'Servicio TLS no reconocido; no se modifica.';exit 1; }
fi
[[ ! -L "$dest" && ! -L "$cert" && ! -L "$priv" && ! -L "$keyfile" ]] || exit 1
# Verify the existing local API is really the intended commercial product before changing TLS.
node - "$root" <<'TARS_NODE_LOCAL'
const fs=require('node:fs'),root=process.argv[2],key=fs.readFileSync(root+'/.setup-android-key','utf8');
(async()=>{
 if(!/^[a-f0-9]{64}$/.test(key)||require(root+'/access.js').identify(root,'Bearer '+key)?.role!=='admin')throw Error('Clave local no válida');
 const r=await fetch('http://127.0.0.1:8766/api/dashboard?mode=test',{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error('Inicia el servidor local antes de habilitar Wi-Fi');
 const d=await r.json();if(!(d.deployment==='commercial'&&d.petAvailable!==true&&Number.isInteger(d.catalogRevision)&&Array.isArray(d.products)))throw Error('Servidor incompatible');
})().catch(e=>{console.error(e.message);process.exitCode=1});
TARS_NODE_LOCAL
if [[ ! -e "$cert" && ! -e "$priv" ]];then
 [[ ! -e "$dest" ]] || { echo 'Servicio existente sin certificado; revisión necesaria.';exit 1; }
 tmp="$(mktemp -d "$certdir/.wifi-cert.XXXXXX")"
 trap 'rm -rf "$tmp"' EXIT
 openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj "/CN=$ip" -addext "subjectAltName=IP:$ip" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature,keyEncipherment" -addext "extendedKeyUsage=serverAuth" -keyout "$tmp/key.pem" -out "$tmp/cert.pem"
 mv "$tmp/key.pem" "$priv";mv "$tmp/cert.pem" "$cert";rmdir "$tmp";trap - EXIT
fi
[[ -s "$cert" && -s "$priv" ]] || { echo 'Certificado incompleto; no se reemplaza.';exit 1; }
openssl x509 -in "$cert" -noout -checkip "$ip" | grep -F 'does match certificate'
openssl x509 -in "$cert" -noout -checkend 86400
cmp <(openssl x509 -in "$cert" -pubkey -noout) <(openssl pkey -in "$priv" -pubout)
chmod 600 "$priv" "$cert"
if [[ ! -e "$keyfile" ]];then
 flock -n "$root/.access-lock" node - "$root" "$keyfile" <<'TARS_NODE_KEY'
const fs=require('node:fs'),[root,file]=process.argv.slice(2),a=require(root+'/access.js');
const key=a.issue(root,'iphone-setup-'+require('node:crypto').randomBytes(8).toString('hex'));
fs.writeFileSync(file,key,{flag:'wx',mode:0o600});
TARS_NODE_KEY
fi
[[ "$(stat -c %a "$keyfile")" == 600 ]]
node - "$root" "$keyfile" <<'TARS_NODE_KEYCHECK'
const fs=require('node:fs'),[root,file]=process.argv.slice(2),key=fs.readFileSync(file,'utf8');
if(!/^[a-f0-9]{64}$/.test(key)||require(root+'/access.js').identify(root,'Bearer '+key)?.role!=='admin')throw Error('Clave individual revocada; no se sustituye automáticamente.');
TARS_NODE_KEYCHECK
if [[ ! -e "$dest" ]];then
 # Use the bundled, product-specific TLS implementation from the installed APK.
 transport="$state/tars-app-local-tls.cjs"
 [[ ! -L "$transport" ]] || exit 1
 tmp="$(mktemp "$state/.transport.XXXXXX")"
 trap 'rm -f "$tmp"' EXIT
 cat > "$tmp" <<'TARS_TLS_JS'
'use strict';
// TLS transport only: never load the bot, its session, or its database.
const tls=require('node:tls'),net=require('node:net'),fs=require('node:fs');
const {X509Certificate}=require('node:crypto');
const [host,certFile,keyFile]=process.argv.slice(2);
const v=String(host).split('.').map(Number);
const privateIP=net.isIPv4(host) && (v[0]===10 || (v[0]===172 && v[1]>=16 && v[1]<=31) || (v[0]===192&&v[1]===168));
if(!privateIP && !(process.env.TARS_TLS_TEST==='1'&&host==='127.0.0.2')) throw Error('IP privada IPv4 requerida');
const cert=fs.readFileSync(certFile),key=fs.readFileSync(keyFile);
const x=new X509Certificate(cert);
if(!x.checkIP(host) || Date.parse(x.validFrom)>Date.now() || Date.parse(x.validTo)<=Date.now()) throw Error('Certificado no válido para la IP');
const sockets=new Set();
const server=tls.createServer({cert,key,minVersion:'TLSv1.2',handshakeTimeout:10000},client=>{
  const upstream=net.connect({host:'127.0.0.1',port:8766});
  sockets.add(upstream);
  const close=()=>{client.destroy();upstream.destroy();};
  client.on('error',close);upstream.on('error',close);
  client.on('close',close);upstream.on('close',()=>{sockets.delete(upstream);close()});
  client.setTimeout(180000,close);upstream.setTimeout(180000,close);
  client.pipe(upstream);upstream.pipe(client);
});
server.maxConnections=48;
server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));});
server.on('tlsClientError',()=>{}); // Do not log client payload or credentials.
server.on('error',e=>{console.error('TARS Private TLS:',e.code||'ERROR');process.exitCode=1;});
server.listen(8766,host,()=>console.log('TARS Private TLS activo en '+host+':8766'));
function stop(){server.close();for(const s of sockets)s.destroy();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
TARS_TLS_JS
 node --check "$tmp" >/dev/null 2>&1 || node -e 'new Function(require("fs").readFileSync(process.argv[1],"utf8"))' "$tmp"
 if [[ -e "$transport" ]];then cmp -s "$tmp" "$transport" || { echo 'Transporte existente distinto; no se sobrescribe.';exit 1; };rm "$tmp";else mv -T "$tmp" "$transport";fi
 trap - EXIT
 mkdir -p -m 700 "$log"
 stage="$(mktemp -d "$state/.wifi-service.XXXXXX")";trap 'rm -rf "$stage"' EXIT
 mkdir "$stage/log";printf 's100000\nn3\n' > "$log/config"
 printf '#!%s/bin/bash\nset -e\numask 077\nexec 2>&1\nexec node %q %q %q %q\n' "$PREFIX" "$transport" "$ip" "$cert" "$priv" > "$stage/run"
 printf '#!%s/bin/bash\nsleep 5\n' "$PREFIX" > "$stage/finish"
 printf '#!%s/bin/bash\nexec svlogd -tt %q\n' "$PREFIX" "$log" > "$stage/log/run"
 chmod 700 "$stage/run" "$stage/finish" "$stage/log/run";touch "$stage/down";mv -T "$stage" "$dest";trap - EXIT
fi
[[ -x "$dest/run" && -x "$dest/log/run" ]] || exit 1
grep -Fq "$ip" "$dest/run";grep -Fq "$cert" "$dest/run";grep -Fq "$priv" "$dest/run"
if [[ ! -L "$SVDIR/$name" ]];then ln -sT "$dest" "$SVDIR/$name";fi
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
tars_start_service "$name"
# Verify both refusal without key and authenticated product on the actual LAN address.
node - "$root" "$cert" "$ip" "$keyfile" <<'TARS_NODE_VERIFY'
const fs=require('node:fs'),https=require('node:https'),{X509Certificate,createHash}=require('node:crypto');
const [root,certFile,ip,keyFile]=process.argv.slice(2),pem=fs.readFileSync(certFile),key=fs.readFileSync(keyFile,'utf8');
const cert=new X509Certificate(pem);
function request(auth){return new Promise((resolve,reject)=>{const req=https.get({hostname:ip,port:8766,path:'/api/dashboard?mode=test',ca:pem,rejectUnauthorized:true,headers:auth?{Authorization:'Bearer '+key}:{}},r=>{let chunks=[],size=0;r.on('data',b=>{size+=b.length;if(size>8*1024*1024)req.destroy(Error('Respuesta demasiado extensa'));else chunks.push(b);});r.on('error',reject);r.on('end',()=>resolve({status:r.statusCode,body:Buffer.concat(chunks).toString('utf8')}));});req.setTimeout(5000,()=>req.destroy(Error('Tiempo de espera TLS')));req.on('error',reject);});}
(async()=>{
 if(!cert.checkIP(ip))throw Error('Certificado no coincide');
 let last;
 for(let i=0;i<6;i++){try{
  if((await request(false)).status!==401)throw Error('No se confirmó protección');
  const a=await request(true);if(a.status!==200)throw Error('Autenticación no confirmada');const d=JSON.parse(a.body);if(!(d.deployment==='commercial'&&d.petAvailable!==true&&Number.isInteger(d.catalogRevision)&&Array.isArray(d.products)))throw Error('Producto incorrecto');
  console.log('HTTPS autenticado.');return;
 }catch(e){last=e;await new Promise(r=>setTimeout(r,1000));}}
 throw last;
})().catch(e=>{console.error(e.message);process.exitCode=1});
TARS_NODE_VERIFY
tars_enable_service "$name"
printf '\n=== ACCESO WI-FI LOCAL · TARS POS ===\nURL: https://%s:8766\n' "$ip"
printf 'Huella SHA-256: ';openssl x509 -in "$cert" -outform DER | sha256sum | cut -d ' ' -f1
echo 'Clave individual del propietario (no compartir fuera del negocio):'
cat "$keyfile";printf '\n'
echo 'Sin VPN en la misma red Wi-Fi. No se ha creado ni modificado ningún túnel.'
echo 'Reserva la IP del servidor en el router. Prueba en modo TEST desde otro dispositivo.'
if [[ "${2:-}" != --remote ]];then read -r -p 'Pulsa Enter para cerrar cuando hayas guardado los datos.' _ || true;fi
