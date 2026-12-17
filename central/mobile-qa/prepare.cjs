'use strict';
// Run from a disposable Termux installation. Never read or alter Central enrollment.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function prepare(home,product,origin,now=Date.now()){
 if(!['pos','pet'].includes(product)||!/^https:\/\/tars-mobile-qa[.][a-z0-9][a-z0-9-]{0,62}[.]workers[.]dev$/.test(origin))
  throw Error('Usa pos o pet y el origen HTTPS del Worker de prueba');
 const root=path.join(home,product==='pet'?'.tars-pet':'.tars-pos-installer');
 if(!fs.lstatSync(root).isDirectory()||fs.existsSync(root+'/pet-mode')!==(product==='pet')||
    fs.existsSync(root+'/baileys_auth_info/creds.json')||!fs.existsSync(root+'/.setup-iphone-key'))
  throw Error('Usa un servidor de prueba sin WhatsApp vinculado y prepara primero la identidad móvil');
 const dir=path.join(root,'mobile-qa'),file=path.join(dir,'config.json');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(!fs.lstatSync(dir).isDirectory()||(fs.statSync(dir).mode&0o077))throw Error('Carpeta privada no válida');
 if(!fs.existsSync(file)){
  const cfg={origin,product,id:crypto.randomUUID(),key:crypto.randomBytes(32).toString('hex'),expires:now+86400000};
  fs.writeFileSync(file,JSON.stringify(cfg),{mode:0o600,flag:'wx'});
 }
 const st=fs.lstatSync(file);
 if(!st.isFile()||(st.mode&0o077))throw Error('Archivo de prueba no protegido');
 const cfg=JSON.parse(fs.readFileSync(file));
 if(cfg.origin!==origin||cfg.product!==product||!Number.isSafeInteger(cfg.expires)||cfg.expires<=now||
    !/^[0-9a-f-]{36}$/.test(cfg.id)||!/^[0-9a-f]{64}$/.test(cfg.key))
  throw Error('Configuración distinta o vencida. Se conserva el archivo original.');
 const agentHash=crypto.createHash('sha256').update(cfg.key).digest('hex');
 return {url:origin+'/v1/mobile/'+cfg.id+'/client',registry:{[cfg.id]:{product,agentHash,expires:cfg.expires}}};
}
module.exports={prepare};
if(require.main===module){
 const result=prepare(require('node:os').homedir(),process.argv[2],process.argv[3]);
 console.log('URL para el cliente',result.url);
 console.log('Registro para QA_REGISTRY del Worker aislado. No contiene claves en claro.');
 console.log(JSON.stringify(result.registry));
}
