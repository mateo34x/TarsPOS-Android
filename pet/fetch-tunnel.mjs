import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
const ip=process.argv[2],home=os.homedir(),root=path.join(home,'.tars-pet'),dir=path.join(root,'tunnel');
const cfg=JSON.parse(fs.readFileSync(path.join(home,'.tars-pet-central-agent','config.json'),'utf8'));
if(!fs.existsSync(path.join(root,'pet-mode'))||cfg.product!=='pet'||!/^[a-f0-9]{64}$/.test(cfg.key)||!/^[a-f0-9-]{36}$/.test(cfg.id)||!net.isIPv4(ip))throw Error('Configuración Pet inválida');
const u=new URL(cfg.origin);
if(u.protocol!=='https:'||u.origin!==cfg.origin)throw Error('Origen Central inválido');
const r=await fetch(u.origin+'/v1/agent/tunnel',{method:'POST',headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json'},body:JSON.stringify({ip}),redirect:'error',signal:AbortSignal.timeout(60000)});
if(!r.ok)throw Error('Central HTTP '+r.status+' · verifica que el acceso privado Pet esté autorizado.');
const d=await r.json();
if(d.networkName!=='tars-pet-'+cfg.id||!/^[a-f0-9-]{36}$/.test(d.tunnelId)||typeof d.token!=='string'||!/^eyJ[A-Za-z0-9+/=_-]{30,2048}$/.test(d.token))throw Error('Identidad del túnel Pet inválida');
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const token=path.join(dir,'token'),identity=path.join(dir,'identity.json');
if(fs.existsSync(token)||fs.existsSync(identity)){
 if(!fs.existsSync(token)||!fs.existsSync(identity))throw Error('Credencial parcial; revisión manual.');
 const old=JSON.parse(fs.readFileSync(identity,'utf8'));
 if(old.ip!==ip||old.id!==cfg.id||old.tunnelId!==d.tunnelId||fs.readFileSync(token,'utf8')!==d.token)throw Error('Identidad o token cambiado; no se sustituye automáticamente.');
}else{
 fs.writeFileSync(token,d.token,{mode:0o600,flag:'wx'});
 fs.writeFileSync(identity,JSON.stringify({ip,id:cfg.id,tunnelId:d.tunnelId,networkName:d.networkName}),{mode:0o600,flag:'wx'});
}
if((fs.statSync(token).mode&0o777)!==0o600)throw Error('Permisos inseguros del token');
console.log('Red autorizada: '+d.networkName+' · token conservado en privado.');
