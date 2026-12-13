'use strict';
// Local authenticated readiness, with certificate validation and no secrets in process arguments.
const fs=require('node:fs'),https=require('node:https'),path=require('node:path');
const {X509Certificate,createHash}=require('node:crypto');
function fingerprint(pem,ip){
 const cert=new X509Certificate(pem);
 if(!cert.checkIP(ip)||Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now())throw Error('Certificado no válido para la IP.');
 return createHash('sha256').update(cert.raw).digest('hex');
}
function request({ip,port=8766,pem,key}){
 return new Promise((resolve,reject)=>{
  const req=https.get({hostname:ip,port,path:'/api/dashboard?mode=test',ca:pem,rejectUnauthorized:true,headers:key?{Authorization:'Bearer '+key}:{}},res=>{
   let chunks=[],size=0;
   res.on('data',b=>{size+=b.length;if(size>8*1024*1024){req.destroy(Error('Respuesta demasiado grande'));return;}chunks.push(b);});
   res.on('error',reject);
   res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString('utf8')}));
  });
  req.setTimeout(5000,()=>req.destroy(Error('Tiempo de espera agotado')));
  req.on('error',reject);
 });
}
async function verify({ip,port,pem,key,requestFn=request}){
 const pin=fingerprint(pem,ip);
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Formato de clave iPhone inválido.');
 const base={ip,port,pem};
 const denied=await requestFn(base);
 if(denied.status!==401)throw Error('Se esperaba HTTP 401 sin credenciales; no se confirmó la protección.');
 const allowed=await requestFn({...base,key});
 if(allowed.status!==200)throw Error('Autenticación iPhone no validada (HTTP '+allowed.status+').');
 let d;try{d=JSON.parse(allowed.body)}catch{throw Error('Respuesta JSON inválida.');}
 if(d.deployment!=='commercial'||!Number.isInteger(d.catalogRevision)||!Array.isArray(d.products))throw Error('API comercial incompatible.');
 return pin;
}
if(require.main===module)(async()=>{
 const [root,certFile,ip]=process.argv.slice(2);
 const key=fs.readFileSync(path.join(root,'.setup-iphone-key'),'utf8');
 const access=require(path.join(root,'access.js'));
 if(access.identify(root,'Bearer '+key)?.role!=='admin')throw Error('Clave iPhone revocada o no autorizada; no se reemplazó.');
 console.log(await verify({ip,pem:fs.readFileSync(certFile),key}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={fingerprint,verify,request};
