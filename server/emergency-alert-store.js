'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
async function createAlertStore(dir){
 await fs.mkdir(dir,{recursive:true,mode:0o700});
 const file=id=>path.join(dir,crypto.createHash('sha256').update(String(id)).digest('hex')+'.json');
 return {
 async reserve(id){let h;try{h=await fs.open(file(id),'wx',0o600);}catch(e){if(e.code==='EEXIST')return false;throw e;}try{await h.writeFile(JSON.stringify({state:'pending',at:Date.now()}));await h.sync();}finally{await h.close();}return true;},
 async finish(id,state){if(!['sent','uncertain'].includes(state))throw Error('Invalid state');const dest=file(id),tmp=dest+'.'+crypto.randomUUID();let h;try{h=await fs.open(tmp,'wx',0o600);await h.writeFile(JSON.stringify({state,at:Date.now()}));await h.sync();await h.close();h=null;await fs.rename(tmp,dest);}finally{if(h)await h.close();await fs.unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e;});}},
 async release(id){await fs.unlink(file(id));}
 };
}
module.exports={createAlertStore};
