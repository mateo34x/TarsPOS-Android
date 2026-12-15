import {DurableObject} from 'cloudflare:workers';
import {hex64,initial,transition,productOf,productsOf} from './core.mjs';
import {configured,privateIP,emailOK,uuid,remoteView,cloudAPI,stages,provisionStep,connectorToken,diagnostic,canRecoverRemote,checkRecoveryAbsent} from './provision.mjs';
import {cleanupStep,cleanupStages,cleanupMessage,validateCleanup} from './cleanup.mjs';
import {clientEnrollmentEnabled,authorizeClient} from './client-enrollment.mjs';
const json=(v,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const digest=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const remoteEnabled=(env,p)=>p==='pos'||(p==='pet'?env.TARS_CF_PET_READY==='true':String(env.TARS_CF_VALIDATED_PRODUCTS||'').split(',').map(x=>x.trim()).includes(p));
const remoteBusinessEnabled=(env,b)=>remoteEnabled(env,productOf(b))||(productOf(b)==='pet'&&uuid(env.TARS_CF_PET_PILOT_ID)&&b.id===env.TARS_CF_PET_PILOT_ID);
const registeredRemote=(db,b)=>{const p=productsOf(db).find(x=>x.id===productOf(b));return !!p&&(!b.remote||((p.id==='pos'||p.id==='pet')?b.remote.port===undefined||b.remote.port===p.port:b.remote.port===p.port));};
const token=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function parse(req){
 if(req.method!=='POST')return {};
 if(!req.body)return {};
 const reader=req.body.getReader();let n=0,parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>8192){await reader.cancel();throw Error('body size');}parts.push(value);}}finally{reader.releaseLock();}
 const buf=new Uint8Array(n);let offset=0;for(const p of parts){buf.set(p,offset);offset+=p.byteLength;}
 const v=JSON.parse(new TextDecoder().decode(buf));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('body');return v;
}
export class CentralStore extends DurableObject {
 provisioning=new Set();
 enrollmentBusy=false;
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS registry (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');}
 read(){const row=this.ctx.storage.sql.exec('SELECT data FROM registry WHERE id=1').toArray()[0];return row?JSON.parse(row.data):initial();}
 change(id,fn,includeRevoked=false){return this.ctx.storage.transactionSync(()=>{const db=this.read(),b=db.businesses.find(x=>x.id===id&&(includeRevoked||!x.revoked));if(!b)throw Error('Negocio no encontrado');const result=fn(b,db);this.ctx.storage.sql.exec('INSERT INTO registry(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(db));return result;});}
 async remote(route,method,body,authHash,adminHash){
  const admin=authHash===adminHash,db=this.read(),api=()=>cloudAPI(this.env);
  if(route==='/v1/agent/tunnel'){
   const b=db.businesses.find(x=>!x.revoked&&hex64(authHash)&&x.agentHash===authHash);
   if(!b||method!=='POST')return json({error:'No autorizado'},401);
   if(!registeredRemote(db,b))return json({error:'Producto o puerto no registrado'},409);
   if(!remoteBusinessEnabled(this.env,b))return json({error:productOf(b)==='pet'?'Acceso remoto Pet aún no habilitado':'Acceso remoto del producto aún no habilitado'},409);
   if(b.remote?.networkName!=='tars-'+productOf(b)+'-'+b.id)return json({error:'Identidad de red incorrecta'},409);
   if(!configured(this.env))return json({error:'Aprovisionamiento no habilitado'},503);
   if(!privateIP(body.ip)||b.remote?.state!=='ready'||b.remote.ip!==body.ip)return json({error:'Prepara acceso privado del negocio en Central con esta IP'},409);
   try{const token=await connectorToken(b.remote,api(),body.ip);
    const latest=this.read().businesses.find(x=>x.id===b.id);
    if(latest?.revoked||latest?.remote?.state!=='ready'||latest.agentHash!==authHash)return json({error:'No autorizado'},401);
    return json({token,tunnelId:b.remote.tunnelId,networkName:b.remote.networkName});
   }catch{return json({error:'Ruta o token no confirmado'},503);}
  }
  const m=route.match(/^\/v1\/businesses\/([a-f0-9-]{36})\/(provision|disable-remote|recover-remote|cleanup-remote|authorize-client)$/);
  if(!m)return null;
  if(!admin||method!=='POST')return json({error:'No autorizado'},401);
  if(!configured(this.env))return json({error:'Configura autorización Cloudflare en el Worker'},503);
  const id=m[1],b=db.businesses.find(x=>x.id===id&&(m[2]==='cleanup-remote'||!x.revoked));
  if(!b||!uuid(id))return json({error:'Negocio no encontrado'},404);
  if(!registeredRemote(db,b))return json({error:'Producto o puerto no registrado'},409);
  if(!remoteBusinessEnabled(this.env,b)&&['provision','recover-remote','authorize-client'].includes(m[2]))return json({error:productOf(b)==='pet'?'Acceso remoto Pet aún no habilitado':'Acceso remoto del producto aún no habilitado'},409);
  if(b.remote&&b.remote.networkName!=='tars-'+productOf(b)+'-'+b.id)return json({error:'Identidad de red incorrecta'},409);
  if(this.provisioning.has(id))return json({error:'Operación en curso'},409);
  this.provisioning.add(id);
  try{
   if(m[2]==='authorize-client'){
    if(!clientEnrollmentEnabled(this.env))return json({error:'Configura la política dedicada de inscripción Cloudflare One'},409);
    if(b.remote?.state!=='ready'||!emailOK(b.remote.email)||body.confirm!==id||body.email!==b.remote.email||Object.keys(body).length!==2)return json({error:'Confirma el correo exacto y la ruta privada del negocio'},400);
    if(this.enrollmentBusy)return json({error:'Otra inscripción en curso'},409);
    this.enrollmentBusy=true;
    try{
     const result=await authorizeClient({env:this.env,remote:b.remote,email:body.email,api:api()});
     this.change(id,(x,db)=>{db.audit.push({business:id,event:'client_enrollment_verified',at:Date.now()});db.audit=db.audit.slice(-1000);});
     return json(result);
    }catch{return json({error:'Inscripción no confirmada. Revisa política dedicada, permisos y cupo; no se crea otro recurso.'},409);}
    finally{this.enrollmentBusy=false;}
   }
   if(m[2]==='cleanup-remote'){
    if(body.confirm!==id)return json({error:'Confirma el negocio exacto'},400);
    try{validateCleanup(b,db.businesses);}catch(e){return json({error:cleanupMessage(e)},409);}
    try{
     const done=await cleanupStep(b,db.businesses,api());
     return json({remote:this.change(id,(x,db)=>{
      x.remote.cleanup={done,state:done.length===cleanupStages.length?'complete':'pending'};
      db.audit.push({business:id,event:'remote_cleanup_'+(done.at(-1)||'none'),at:Date.now()});db.audit=db.audit.slice(-1000);
      return remoteView(x.remote);
     },true)});
    }catch(e){
     const message=cleanupMessage(e);
     this.change(id,(x,db)=>{x.remote.cleanup={done:x.remote.cleanup?.done??[],state:'blocked',message};db.audit.push({business:id,event:'remote_cleanup_blocked',at:Date.now()});db.audit=db.audit.slice(-1000);},true);
     return json({error:message},409);
    }
   }
   if(m[2]==='recover-remote'){
    if(!canRecoverRemote(b.remote))return json({error:'Solo se recuperan etapas verificables sin recursos posteriores registrados'},409);
    try{
     await checkRecoveryAbsent(b.remote,api());
     return json({remote:this.change(id,x=>{
      if(!canRecoverRemote(x.remote)||x.remote.stage!==b.remote.stage)throw Error('Estado cambiado');
      x.remote.state='pending';delete x.remote.diagnostic;return remoteView(x.remote);
     })});
    }catch(e){
     const d=diagnostic(e,b.remote.stage);
     this.change(id,x=>{x.remote.state='uncertain';x.remote.diagnostic=d;});
     return json({error:d.message,diagnostic:d},503);
    }
   }
   if(m[2]==='disable-remote'){
    if(!b.remote||b.remote.state==='disabled')return json({remote:remoteView(b.remote)});
    if(b.remote.state==='uncertain'||b.remote.state==='creating'||b.remote.state==='disabling')return json({error:'Revisión manual requerida: posible operación no confirmada'},409);
    if(!b.remote.routeId)return json({error:'Preparación parcial: revisar recursos antes de deshabilitar'},409);
    this.change(id,x=>{x.remote.state='disabling';});
    try{await api()('DELETE','/teamnet/routes/'+b.remote.routeId);}
    catch{return json({error:'Retirada de ruta no confirmada; revisar Cloudflare'},503);}
    return json({remote:this.change(id,x=>{x.remote.state='disabled';return remoteView(x.remote);})});
   }
   if(!privateIP(body.ip)||!emailOK(body.email))return json({error:'IP privada y correo exacto requeridos'},400);
   if(b.remote&&(b.remote.ip!==body.ip||b.remote.email!==body.email))return json({error:'No se cambia una red existente automáticamente'},409);
   if(['uncertain','creating','disabled','disabling'].includes(b.remote?.state))return json({error:'Revisión manual requerida; no se duplicarán recursos'},409);
   if(b.remote?.state==='ready')return json({remote:remoteView(b.remote)});
   const r=this.change(id,x=>{x.remote??={ip:body.ip,email:body.email,networkName:'tars-'+productOf(x)+'-'+id,port:productsOf(db).find(p=>p.id===productOf(x))?.port,state:'pending'};x.remote.stage=stages.find(s=>!x.remote[s+'Id']);x.remote.state='creating';delete x.remote.diagnostic;return {...x.remote};});
   try{
    const fields=await provisionStep(r,api());
    return json({remote:this.change(id,(x,db)=>{Object.assign(x.remote,fields);x.remote.state=x.remote.routeId?'ready':'pending';db.audit.push({business:id,event:'remote_'+r.stage+'_created',at:Date.now()});db.audit=db.audit.slice(-1000);return remoteView(x.remote);})});
   }catch(e){
    // A lost/ambiguous response may have created resources. Never blindly retry a create.
    const d=diagnostic(e,r.stage);
    this.change(id,(x,db)=>{x.remote.state='uncertain';x.remote.diagnostic=d;db.audit.push({business:id,event:'remote_'+r.stage+'_failed',at:Date.now()});db.audit=db.audit.slice(-1000);});
    return json({error:d.message,diagnostic:d},503);
   }
  }finally{this.provisioning.delete(id);}
 }
 async fetch(req){
  try{
   const adminKey=this.env.TARS_CENTRAL_ADMIN_KEY;
   if(!hex64(adminKey))return json({error:'Central sin configurar'},503);
   const route=new URL(req.url).pathname,method=req.method;
   const auth=req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
   if(!/^\/v1\/enroll(?:\/[a-z][a-z0-9]{1,15})?$/.test(route)&&!auth)return json({error:'Acceso no autorizado'},401);
   let body;try{body=await parse(req);}catch{return json({error:'Solicitud inválida'},400);}
   if(/^\/v1\/enroll(?:\/[a-z][a-z0-9]{1,15})?$/.test(route)&&!hex64(body.code))return json({error:'Activación inválida'},401);
   const newToken=token();
   const [authHash,adminHash,codeHash,newHash]=await Promise.all([auth?digest(auth):null,digest(adminKey),hex64(body.code)?digest(body.code):null,digest(newToken)]);
   if(route==='/v1/agent/tunnel'||/\/(provision|disable-remote|recover-remote|cleanup-remote|authorize-client)$/.test(route)){const r=await this.remote(route,method,body,authHash,adminHash);if(r)return r;}
   const result=this.ctx.storage.transactionSync(()=>{
    const row=this.ctx.storage.sql.exec('SELECT data FROM registry WHERE id=1').toArray()[0];
    const db=row?JSON.parse(row.data):initial();
    const r=transition(db,{route,method,authHash,adminHash,codeHash,newHash,newToken,newId:crypto.randomUUID(),now:Date.now(),body,petRemoteReady:configured(this.env)&&this.env.TARS_CF_PET_READY==='true',petPilotId:configured(this.env)&&uuid(this.env.TARS_CF_PET_PILOT_ID)?this.env.TARS_CF_PET_PILOT_ID:null,remoteProducts:configured(this.env)?productsOf(db).filter(p=>remoteEnabled(this.env,p.id)).map(p=>p.id):[]});
    if(r.changed)this.ctx.storage.sql.exec('INSERT INTO registry(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(db));
    return r;
   });
   return json(result.data,result.status);
  }catch{return json({error:'Central temporalmente no disponible'},503);}
 }
}
export default {async fetch(req,env){
 const p=new URL(req.url).pathname;
 if(p==='/health'&&req.method==='GET')return json({service:'TARS Central',version:'0.0.19',configured:hex64(env.TARS_CENTRAL_ADMIN_KEY),provisioning:configured(env)});
 if(!['GET','POST'].includes(req.method)||!p.startsWith('/v1/'))return json({error:'Ruta no disponible'},404);
 if(!/^\/v1\/enroll(?:\/[a-z][a-z0-9]{1,15})?$/.test(p)&&!/^Bearer [a-f0-9]{64}$/.test(req.headers.get('Authorization')||''))return json({error:'Acceso no autorizado'},401);
 return env.CENTRAL.get(env.CENTRAL.idFromName('tars-central-registry-v1')).fetch(req);
}};
