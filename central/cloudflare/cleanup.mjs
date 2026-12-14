import {uuid,privateIP,ProviderError,remotePort,remoteProduct} from './provision.mjs';
export const cleanupStages=['tunnel','allow','deny','network'];
export class CleanupError extends Error{}
const stop=m=>{throw new CleanupError(m)};
const ids=['tunnelId','networkId','denyId','allowId','routeId'];
export function validateCleanup(b,all){
 const r=b?.remote;
 if(!b?.revoked||!uuid(b.id)||r?.state!=='disabled'||r.networkName!=='tars-'+(b.product==='pet'?'pet':'pos')+'-'+b.id||!privateIP(r.ip)||r.vnetId!==r.networkId||!ids.every(k=>uuid(r[k]))||new Set(ids.map(k=>r[k])).size!==ids.length)stop('Solo se limpian negocios revocados con ruta deshabilitada e identificadores completos.');
 if(!Array.isArray(all)||all.some(x=>x.id!==b.id&&x.remote&&ids.some(k=>ids.some(j=>x.remote[j]===r[k]||x.remote.vnetId===r[k]))))stop('Identificador compartido con otro negocio. Revisión manual.');
 const done=r.cleanup?.done??[];
 if(!Array.isArray(done)||done.length>cleanupStages.length||done.some((s,i)=>s!==cleanupStages[i]))stop('Registro de limpieza inconsistente.');
 return done;
}
async function complete(api,path){
 const p=await api('GET',path,undefined,true),a=p?.result,i=p?.info;
 if(!Array.isArray(a)||!i||i.page!==1||!Number.isSafeInteger(i.total_count)||i.total_count!==a.length||a.length>=1000||a.some(x=>!uuid(x?.id)))stop('Cloudflare no confirmó una lista completa de recursos. No se eliminó esta etapa.');
 return a;
}
const live=x=>!x.deleted_at;
async function routesAbsent(r,api){
 const a=await complete(api,'/teamnet/routes?is_deleted=false&page=1&per_page=1000');
 if(a.some(x=>live(x)&&(x.id===r.routeId||x.tunnel_id===r.tunnelId||x.virtual_network_id===r.vnetId)))stop('Hay una ruta activa asociada al túnel o a la red. No se eliminan recursos.');
}
function exact(a,id,name){
 const named=a.filter(x=>live(x)&&x.name===name),matched=a.filter(x=>live(x)&&x.id===id);
 if(named.some(x=>x.id!==id)||matched.some(x=>x.name!==name)||matched.length>1)stop('Nombre o identificador no coincide con el registro de Central.');
 return matched[0];
}
function appMatches(a,r,allow){
 const d=a?.destinations?.[0];
 return a?.type==='self_hosted'&&a.destinations?.length===1&&d?.type==='private'&&d.cidr===r.ip+'/32'&&d.vnet_id===r.vnetId&&
 (allow?d.port_range===remotePort(r)&&d.l4_protocol==='tcp':!d.port_range&&!d.l4_protocol);
}
async function apps(r,api){
 const a=await complete(api,'/access/apps?page=1&per_page=1000');
 for(const x of a){
  if(x.id===r.allowId||x.id===r.denyId)continue;
  if(x.destinations?.some(d=>d.vnet_id===r.vnetId))stop('Otra aplicación Access utiliza esta red. Revisión manual.');
 }
 const allow=exact(a,r.allowId,r.networkName+'-'+remoteProduct(r)),deny=exact(a,r.denyId,r.networkName+'-deny');
 if((allow&&!appMatches(allow,r,true))||(deny&&!appMatches(deny,r,false)))stop('Una aplicación registrada fue modificada o tiene otros destinos.');
 return {allow,deny};
}
async function tunnels(r,api){
 const a=await complete(api,'/cfd_tunnel?name='+encodeURIComponent(r.networkName)+'&is_deleted=false&page=1&per_page=100');
 return exact(a,r.tunnelId,r.networkName);
}
async function networks(r,api){
 const a=await complete(api,'/teamnet/virtual_networks');
 const n=exact(a,r.networkId,r.networkName);
 if(n&&n.is_default_network!==false)stop('La red es predeterminada o no se confirmó su aislamiento.');
 return n;
}
// Cloudflare's GET configuration schema makes ingress optional. A private-only
// tunnel can have an explicit empty config, without any public hostname rules.
// Never equate missing whole response, malformed ingress or mismatched ID with absence.
export function verifyPrivateTunnelConfig(c,id){
 const cfg=c?.config;
 if(!c||typeof c!=='object'||Array.isArray(c)||c.tunnel_id!==id||(c.source!==undefined&&c.source!=='cloudflare'))stop('Identidad de configuración del túnel no confirmada.');
 if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))stop('Cloudflare no confirmó el objeto de configuración del túnel.');
 const ingress=cfg.ingress;
 if(ingress===undefined)return true;
 if(!Array.isArray(ingress))stop('Formato de reglas ingress no verificable; no se elimina el túnel.');
 if(ingress.some(x=>!x||typeof x!=='object'||Array.isArray(x)||x.hostname||x.path||x.service!=='http_status:404'))stop('El túnel contiene reglas de publicación o servicios distintos de HTTP 404; requiere revisión manual.');
 return true;
}
// One delete at most per step. Always read back absence, including after lost response on retry.
export async function cleanupStep(b,all,api){
 const done=validateCleanup(b,all),r=b.remote,stage=cleanupStages[done.length];
 if(!stage)return done;
 await routesAbsent(r,api);
 const a=await apps(r,api),t=await tunnels(r,api),n=await networks(r,api);
 if(done.includes('tunnel')&&t||done.includes('allow')&&a.allow||done.includes('deny')&&a.deny)stop('Un recurso previamente retirado reapareció. Revisión manual.');
 if(stage==='tunnel'&&t){
  if(t.config_src!=='cloudflare'||!['down','inactive'].includes(t.status))stop('Detén el conector del negocio en Android; el túnel todavía está activo o su estado no está confirmado.');
  const c=await api('GET','/cfd_tunnel/'+r.tunnelId+'/configurations');
  verifyPrivateTunnelConfig(c,r.tunnelId);
  await api('DELETE','/cfd_tunnel/'+r.tunnelId);
  if(await tunnels(r,api))stop('La eliminación del túnel no se confirmó.');
 }else if(stage==='allow'||stage==='deny'){
  if(t)stop('Primero debe retirarse el túnel.');
  const app=a[stage];
  if(app){
   await api('DELETE','/access/apps/'+app.id);
   if((await apps(r,api))[stage])stop('La eliminación de Access no se confirmó.');
  }
 }else if(stage==='network'){
  if(t||a.allow||a.deny)stop('Aún existen dependencias de la red.');
  if(n){
   await api('DELETE','/teamnet/virtual_networks/'+r.networkId);
   if(await networks(r,api))stop('La eliminación de la red no se confirmó.');
  }
 }
 return [...done,stage];
}
export function cleanupMessage(e){
 if(e instanceof CleanupError)return e.message;
 if(e instanceof ProviderError)return 'Cloudflare HTTP '+e.status+(e.codes.length?' · Código '+e.codes.join(', '):'')+'. Reintenta la comprobación; no se fuerza la eliminación.';
 return 'Operación no confirmada. Reintenta para comprobar el estado real antes de eliminar.';
}
