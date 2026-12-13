import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest('hex');
const token=()=>randomBytes(32).toString('hex');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===64&&b.length===64&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const now=()=>Date.now();
const statuses=['running','stopped','unavailable','not_configured','unknown'];
const choices=(x,allowed)=>allowed.includes(x)?x:'unknown';
const clean=x=>({server:choices(x.server,statuses),api:x.api===true,whatsapp:choices(x.whatsapp,['connected_unverified','receiving','degraded','disconnected','unavailable','connecting','unknown']),tunnel:choices(x.tunnel,['connected','disconnected','unavailable','unknown']),printer:x.printer===true,database:x.database===true,remoteRestart:x.remoteRestart===true,version:typeof x.version==='string'&&/^[0-9.a-z-]{1,40}$/i.test(x.version)?x.version:'unknown'});
export function createCentral({dir,adminKey,port=8787,host='127.0.0.1'}){
 if(!valid(adminKey))throw Error('TARS_CENTRAL_ADMIN_KEY debe tener 64 caracteres hex.');
 if(host!=='127.0.0.1')throw Error('Usa un proxy HTTPS de confianza; el servidor solo escucha en loopback.');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(dir,0o700);
 const lock=path.join(dir,'server.lock'),file=path.join(dir,'state.json');
 const fd=fs.openSync(lock,'wx',0o600);fs.writeFileSync(fd,String(process.pid));fs.closeSync(fd);
 let db;
 try{db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{businesses:[],jobs:[],audit:[]};if(!Array.isArray(db.businesses)||!Array.isArray(db.jobs)||!Array.isArray(db.audit))throw Error('Registro incompatible');}catch(e){fs.unlinkSync(lock);throw e;}
 const save=()=>{const temp=path.join(dir,'.state-'+randomUUID());try{fs.writeFileSync(temp,JSON.stringify(db),{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}finally{fs.rmSync(temp,{force:true});}};
 const audit=(business,event)=>{db.audit.push({business,event,at:now()});db.audit=db.audit.slice(-1000);};
 const view=b=>({id:b.id,name:b.name,created:b.created,lastSeen:b.lastSeen??null,online:!!b.lastSeen&&now()-b.lastSeen<90000&&!b.revoked,revoked:!!b.revoked,enrolled:!!b.agentHash,health:b.health??null});
 const send=(res,code,value)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
 const body=async req=>{let parts=[],n=0;for await(const c of req){n+=c.length;if(n>8192)throw Error('body');parts.push(c);}const v=JSON.parse(Buffer.concat(parts).toString());if(!v||typeof v!=='object'||Array.isArray(v))throw Error('body');return v;};
 const adminHash=hash(adminKey);
 const server=http.createServer(async(req,res)=>{
  try{
   const p=new URL(req.url,'http://localhost').pathname,m=req.method;
   const a=(req.headers.authorization||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
   const admin=!!a&&same(hash(a),adminHash);
   const agent=a&&!admin?db.businesses.find(b=>!b.revoked&&same(b.agentHash,hash(a))):null;
   if(p==='/v1/enroll'&&m==='POST'){
    const d=await body(req);if(!valid(d.code))return send(res,401,{error:'Activación inválida'});
    const b=db.businesses.find(x=>!x.revoked&&!x.agentHash&&x.activationExpires>now()&&same(x.activationHash,hash(d.code)));
    if(!b)return send(res,401,{error:'Activación inválida o vencida'});
    const key=token();b.agentHash=hash(key);delete b.activationHash;delete b.activationExpires;audit(b.id,'enrolled');save();return send(res,200,{id:b.id,key});
   }
   if(p==='/v1/agent/poll'&&m==='POST'&&agent){
    const d=await body(req);if(agent.revoked||!same(agent.agentHash,hash(a)))return send(res,401,{error:'Agente revocado'});agent.lastSeen=now();agent.health=clean(d);
    const jobs=db.jobs.filter(j=>j.business===agent.id);
    for(const j of jobs){if(j.state==='queued'&&j.expires<now())j.state='expired';if(j.state==='leased'&&j.expires<now())j.state='uncertain';}
    let job=jobs.find(j=>j.state==='queued'&&j.expires>now());
    if(job&&!agent.health.remoteRestart){job.state='denied';audit(agent.id,'restart_denied');job=null;}
    if(job){job.state='leased';job.expires=now()+120000;audit(agent.id,'restart_leased');}
    save();return send(res,200,{job:job?{id:job.id,action:job.action}:null});
   }
   if(p==='/v1/agent/result'&&m==='POST'&&agent){
    const d=await body(req);if(agent.revoked||!same(agent.agentHash,hash(a)))return send(res,401,{error:'Agente revocado'});const j=db.jobs.find(x=>x.business===agent.id&&x.id===d.id);
    if(!j||!['leased','uncertain'].includes(j.state)||!['done','failed','denied','uncertain'].includes(d.state))return send(res,409,{error:'Resultado no válido'});
    j.state=d.state;audit(agent.id,'restart_'+j.state);save();return send(res,200,{ok:true});
   }
   if(!admin)return send(res,401,{error:'Acceso no autorizado'});
   if(p==='/v1/businesses'&&m==='GET')return send(res,200,{businesses:db.businesses.map(view)});
   if(p==='/v1/businesses'&&m==='POST'){
    const d=await body(req),name=typeof d.name==='string'?d.name.trim():'';
    if(name.length<2||name.length>80||/[\x00-\x1f]/.test(name)||db.businesses.length>=500)return send(res,400,{error:'Nombre inválido o límite alcanzado'});
    const code=token(),b={id:randomUUID(),name,created:now(),activationHash:hash(code),activationExpires:now()+86400000};db.businesses.push(b);audit(b.id,'registered');save();return send(res,201,{business:view(b),code});
   }
   const match=p.match(/^\/v1\/businesses\/([a-f0-9-]{36})\/(restart|revoke|activation|events)$/);
   if(match){
    const b=db.businesses.find(x=>x.id===match[1]);if(!b)return send(res,404,{error:'Negocio no encontrado'});
    const op=match[2];
    if(op==='events'&&m==='GET')return send(res,200,{events:db.audit.filter(x=>x.business===b.id).slice(-50),jobs:db.jobs.filter(x=>x.business===b.id).slice(-20)});
    if(m!=='POST')return send(res,405,{error:'Método inválido'});
    if(op==='revoke'){b.revoked=true;delete b.agentHash;delete b.activationHash;for(const j of db.jobs.filter(j=>j.business===b.id&&j.state==='queued'))j.state='denied';audit(b.id,'revoked');save();return send(res,200,{ok:true});}
    if(op==='activation'){if(b.revoked||b.agentHash)return send(res,409,{error:'Negocio vinculado o revocado'});const code=token();b.activationHash=hash(code);b.activationExpires=now()+86400000;audit(b.id,'activation_rotated');save();return send(res,200,{code});}
    if(b.revoked||!b.agentHash||!view(b).online||!b.health?.remoteRestart)return send(res,409,{error:'Requiere agente en línea y permiso local de reinicio'});
    for(const j of db.jobs.filter(j=>j.business===b.id)){if(j.state==='leased'&&j.expires<now())j.state='uncertain';if(j.state==='queued'&&j.expires<now())j.state='expired';}
    if(db.jobs.some(j=>j.business===b.id&&(['leased','queued','uncertain'].includes(j.state))))return send(res,409,{error:'Operación pendiente o incierta; revisar localmente'});
    if(db.jobs.length>=10000)return send(res,409,{error:'Límite de auditoría alcanzado'});
    const j={id:randomUUID(),business:b.id,action:'restart',state:'queued',created:now(),expires:now()+60000};db.jobs.push(j);audit(b.id,'restart_requested');save();return send(res,202,{job:j});
   }
   return send(res,404,{error:'Ruta no disponible'});
  }catch{return send(res,400,{error:'Solicitud no válida o almacenamiento no disponible'});}
 });
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxConnections=64;
 server.on('close',()=>fs.rmSync(lock,{force:true}));server.listen(port,host);return server;
}
if(process.argv[1]&&import.meta.url===new URL('file://'+path.resolve(process.argv[1])).href){
 const s=createCentral({dir:process.env.TARS_CENTRAL_DIR||path.resolve('central-data'),adminKey:process.env.TARS_CENTRAL_ADMIN_KEY,port:Number(process.env.PORT||8787)});
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>s.close(()=>process.exit(0)));
 console.log('TARS Central 0.0.2 · loopback HTTPS proxy requerido');
}
