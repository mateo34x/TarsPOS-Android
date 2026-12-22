import {remoteView} from './provision.mjs';
// Pure API state transitions; executed inside a synchronous SQLite transaction.
export const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const equal=(a,b)=>hex64(a)&&hex64(b)&&[...a].reduce((n,c,i)=>n|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0;
const choice=(v,allowed)=>allowed.includes(v)?v:'unknown';
// Only bounded aggregate counters are accepted from agents.
export function intelligenceSummary(x){
 const v=x?.metrics?.autonomousTurns;if(!v||!['synthetic_lab','business_tools'].includes(v.mode)||v.unit!=='agent_turn')return undefined;
 const n=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:null;
 const turns=n(v.turns,500);if(turns===null)return undefined;
 const out={turns,mode:v.mode};
 for(const key of ['modelCalls','callsWithoutUsage','knownInputTokens','knownOutputTokens','p50ms','p95ms'])out[key]=n(v[key],10000000000);
 out.updatedAt=n(v.updatedAt,8640000000000000);
 return out;
}
const health=x=>({server:choice(x.server,['running','stopped','unavailable','not_configured']),api:x.api===true,whatsapp:choice(x.whatsapp,['connected_unverified','receiving','degraded','disconnected','unavailable','connecting']),tunnel:choice(x.tunnel,['connected','disconnected','unavailable']),printer:x.printer===true,database:x.database===true,remoteRestart:x.remoteRestart===true,autonomousTurns:intelligenceSummary(x.intelligence),version:typeof x.version==='string'&&/^[0-9.a-z-]{1,40}$/i.test(x.version)?x.version:'unknown'});
export const intervals=[60,120,180,300,600,900];
const interval=b=>intervals.includes(b.intervalSeconds)?b.intervalSeconds:60;
export function controlInterval(count){return count<=4?10:count<=8?20:count<=12?30:count<=24?60:120;}

export const initial=()=>({businesses:[],jobs:[],audit:[]});
export function transition(db,{route,method,authHash,adminHash,body={},codeHash,newHash,newToken,newId,now}){
 const controlPollSeconds=controlInterval(db.businesses.filter(b=>b.agentHash&&!b.revoked).length);
 const policy=b=>({paused:b.paused===true,nextPollSeconds:b.paused===true?300:interval(b),healthEvents:true,controlPollSeconds});
 const response=(status,data,changed=false)=>({status,data,changed});
 const fail=(status,error)=>response(status,{error});
 const admin=equal(authHash,adminHash);
 const agent=admin?null:db.businesses.find(b=>!b.revoked&&equal(b.agentHash,authHash));
 const online=b=>!!b.lastSeen&&b.paused!==true&&b.lastSeen>=(b.resumedAt||0)&&now-b.lastSeen<Math.max(90000,interval(b)*2000+15000)&&!b.revoked;
 const view=b=>({id:b.id,name:b.name,created:b.created,lastSeen:b.lastSeen??null,healthAt:b.healthAt??b.lastSeen??null,resumedAt:b.resumedAt??null,online:online(b),revoked:!!b.revoked,enrolled:!!b.agentHash,health:b.health??null,paused:b.paused===true,intervalSeconds:interval(b),remote:remoteView(b.remote)});
 const audit=(business,event)=>{db.audit.push({business,event,at:now});db.audit=db.audit.slice(-1000);};
 const expire=jobs=>{for(const j of jobs){if(j.expires<=now){if(j.state==='queued')j.state='expired';if(j.state==='leased')j.state='uncertain';}}};
 if(route==='/v1/enroll'&&method==='POST'){
  const b=db.businesses.find(x=>!x.revoked&&!x.agentHash&&x.activationExpires>now&&equal(x.activationHash,codeHash));
  if(!b)return fail(401,'Activación inválida o vencida');
  b.agentHash=newHash;delete b.activationHash;delete b.activationExpires;audit(b.id,'enrolled');return response(200,{id:b.id,key:newToken},true);
 }
 if(route==='/v1/agent/poll'&&method==='POST'&&agent){
  // Paused clients only receive control policy; no new diagnostics or jobs are stored.
  if(agent.paused===true)return response(200,{job:null,...policy(agent),reported:false});
  if(body.controlOnly===true)return response(200,{job:null,...policy(agent),reported:false,reportRequired:body.policyOnly===true?!online(agent):true});
  if(agent.lastSeen&&agent.lastSeen>=(agent.resumedAt||0)&&now-agent.lastSeen<30000)return fail(429,'Espera antes de volver a consultar');
  if(agent.lastSeen&&agent.lastSeen>=(agent.resumedAt||0)&&now-agent.lastSeen<Math.max(30000,(interval(agent)-5)*1000))return response(200,{job:null,...policy(agent),reported:false});
  agent.lastSeen=now;agent.healthAt=now;agent.health=health(body);
  const jobs=db.jobs.filter(j=>j.business===agent.id);expire(jobs);
  let j=jobs.find(j=>j.state==='queued');
  if(j&&!agent.health.remoteRestart){j.state='denied';audit(agent.id,'restart_denied');j=null;}
  if(j){j.state='leased';j.expires=now+120000;audit(agent.id,'restart_leased');}
  return response(200,{job:j?{id:j.id,action:'restart'}:null,...policy(agent),reported:true},true);
 }
 if(route==='/v1/agent/health'&&method==='POST'&&agent){
  if(body.product!=='pos')return fail(409,'Agente incompatible');
  if(agent.paused===true)return response(200,{...policy(agent),reported:false});
  if(!online(agent))return response(409,{error:'Se requiere señal periódica vigente'});
  const next=health(body);
  if(!['running','stopped','unavailable','not_configured'].includes(next.server))return fail(400,'Estado de servidor inválido');
  if(JSON.stringify(agent.health)===JSON.stringify(next))return response(200,{...policy(agent),reported:true});
  if(agent.healthEventAt&&now-agent.healthEventAt<5000)return fail(429,'Espera antes de reportar otro cambio');
  agent.health=next;agent.healthAt=now;agent.healthEventAt=now;
  return response(200,{...policy(agent),reported:true},true);
 }
 if(route==='/v1/agent/result'&&method==='POST'&&agent){
  const j=db.jobs.find(x=>x.business===agent.id&&x.id===body.id);
  if(!j||!['leased','uncertain'].includes(j.state)||!['done','failed','denied','uncertain'].includes(body.state))return fail(409,'Resultado no válido');
  j.state=body.state;audit(agent.id,'restart_'+j.state);return response(200,{ok:true},true);
 }
 if(!admin)return fail(401,'Acceso no autorizado');
 if(route==='/v1/businesses'&&method==='GET')return response(200,{businesses:db.businesses.map(view)});
 if(route==='/v1/businesses'&&method==='POST'){
  const name=typeof body.name==='string'?body.name.trim():'';
  if(name.length<2||name.length>80||/[\x00-\x1f]/.test(name))return fail(400,'Nombre inválido');
  if(db.businesses.filter(b=>!b.revoked).length>=40||db.businesses.length>=100)return fail(409,'Límite piloto Free alcanzado');
  const b={id:newId,name,created:now,activationHash:newHash,activationExpires:now+86400000};
  db.businesses.push(b);audit(b.id,'registered');return response(201,{business:view(b),code:newToken},true);
 }
 const m=route.match(/^\/v1\/businesses\/([a-f0-9-]{36})\/(restart|revoke|activation|events|monitor)$/);
 if(!m)return fail(404,'Ruta no disponible');
 const b=db.businesses.find(x=>x.id===m[1]);if(!b)return fail(404,'Negocio no encontrado');
 const op=m[2],jobs=db.jobs.filter(j=>j.business===b.id);
 if(op==='events'&&method==='GET')return response(200,{events:db.audit.filter(x=>x.business===b.id).slice(-50),jobs:jobs.slice(-20)});
 if(method!=='POST'||op==='events')return fail(405,'Método inválido');
 if(op==='monitor'){
  if(b.revoked)return fail(409,'Negocio revocado');
  if(!['true','false'].includes(body.paused)||typeof body.intervalSeconds!=='string'||!intervals.includes(Number(body.intervalSeconds)))return fail(400,'Intervalo o estado inválido');
  const paused=body.paused==='true',wasPaused=b.paused===true;
  b.intervalSeconds=Number(body.intervalSeconds);b.paused=paused;
  if(paused){for(const j of jobs)if(j.state==='queued')j.state='denied';}
  if(wasPaused&&!paused)b.resumedAt=now;
  audit(b.id,paused?'monitor_paused':wasPaused?'monitor_resumed':'monitor_interval_'+b.intervalSeconds);
  return response(200,{business:view(b)},true);
 }
 if(op==='activation'){
  if(b.revoked||b.agentHash)return fail(409,'Negocio vinculado o revocado');
  b.activationHash=newHash;b.activationExpires=now+86400000;audit(b.id,'activation_rotated');return response(200,{code:newToken},true);
 }
 if(op==='revoke'){
  if(b.remote&&b.remote.state!=='disabled')return fail(409,'Primero deshabilita acceso privado en Central');
  b.revoked=true;delete b.agentHash;delete b.activationHash;delete b.activationExpires;
  for(const j of jobs)if(j.state==='queued')j.state='denied';
  audit(b.id,'revoked');return response(200,{ok:true},true);
 }
 if(b.revoked||!b.agentHash||!online(b)||!b.health?.remoteRestart)return fail(409,'Requiere agente en línea y permiso local');
 // Expired leased jobs are uncertain, and may not be reissued blindly.
 expire(jobs);
 if(jobs.some(j=>['queued','leased','uncertain'].includes(j.state)))return response(409,{error:'Operación pendiente o incierta; revisar localmente'},true);
 db.jobs=db.jobs.filter(j=>!['done','failed','denied','expired'].includes(j.state)||now-j.created<604800000);
 if(db.jobs.length>=500)return fail(409,'Límite de operaciones alcanzado');
 const j={id:newId,business:b.id,action:'restart',state:'queued',created:now,expires:now+120000};
 db.jobs.push(j);audit(b.id,'restart_requested');return response(202,{job:j},true);
}
