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
