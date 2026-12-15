// Private-only provisioning. No DNS, public hostname, billing or global Gateway changes.
export const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export const privateIP=v=>{
 if(typeof v!=='string'||!/^(\d{1,3}\.){3}\d{1,3}$/.test(v))return false;
 const a=v.split('.').map(Number);if(a.some(x=>x>255)||a.join('.')!==v||a[3]===0||a[3]===255)return false;
 return a[0]===10||(a[0]===172&&a[1]>=16&&a[1]<=31)||(a[0]===192&&a[1]===168);
};
export const emailOK=v=>typeof v==='string'&&v.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_{}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(v);
export const remoteProduct=r=>{const m=/^tars-([a-z][a-z0-9]{1,15})-([a-f0-9-]{36})$/.exec(r?.networkName||'');if(!m||!uuid(m[2]))throw Error('Red inválida');return m[1];};
export const remotePort=r=>{const p=remoteProduct(r);if(p==='pos')return '8766';if(p==='pet')return '8866';if(!Number.isInteger(r.port)||r.port<1024||r.port>65535)throw Error('Puerto no autorizado');return String(r.port);};
export const remoteNameValid=r=>{try{remoteProduct(r);return true;}catch{return false;}};
export const configured=env=>/^[a-f0-9]{32}$/i.test(env.TARS_CF_ACCOUNT_ID||'')&&typeof env.TARS_CF_API_TOKEN==='string'&&env.TARS_CF_API_TOKEN.length>=20&&env.TARS_CF_PRIVATE_READY==='true';
export const remoteView=r=>r?{state:r.state,ip:r.ip,email:r.email,networkName:r.networkName,stage:r.stage??null,diagnostic:r.diagnostic??null,recoverable:canRecoverRemote(r),cleanup:r.cleanup??null}:null;
export class ProviderError extends Error{
 constructor(status,codes=[],hint=null){super('Cloudflare HTTP '+status);this.status=status;this.codes=codes.filter(x=>Number.isSafeInteger(x)&&x>=0&&x<=999999999).slice(0,5);this.hint=hint;}
}
// Extract only fixed, non-sensitive diagnostic categories from provider messages.
export function providerHint(errors){
 const messages=errors.filter(x=>typeof x?.message==='string').map(x=>x.message.slice(0,500).toLowerCase());
 const text=messages.join(' ');
 if(/already exists|duplicate|already in use|already taken|not unique/.test(text))return 'Cloudflare indica que el recurso o nombre ya existe.';
 if(/name/.test(text)&&/length|too long|characters|maximum|max length|shorter/.test(text))return 'Cloudflare indica una restricción de longitud o caracteres del nombre.';
 if(/name/.test(text)&&/invalid|not valid|not allowed|must|cannot|required/.test(text))return 'Cloudflare indica una restricción del nombre de la red.';
 if(/default/.test(text))return 'Cloudflare indica un problema con la red predeterminada.';
 if(/quota|entitlement|subscription|plan|limit reached|maximum number/.test(text))return 'Cloudflare indica un límite o restricción de la cuenta.';
 if(/permission|unauthorized|not authorized|forbidden|authentication/.test(text))return 'Cloudflare indica un problema de permisos o autenticación.';
 if(/invalid|malformed|required|missing|unknown field|unrecognized|unsupported/.test(text))return 'Cloudflare indica un campo inválido, incompatible o faltante.';
 return null;
}
export class SetupError extends Error{constructor(kind){super(kind);this.kind=kind;}}
// Fixed operation labels, never echo URLs, headers, or raw provider errors.
function operationLabel(method,path){
 const endpoint=path.split('?')[0];
 if(endpoint==='/teamnet/virtual_networks')return method==='GET'?'Consultar redes virtuales':'Crear red virtual';
 if(endpoint.startsWith('/cfd_tunnel/')&&!endpoint.endsWith('/token'))return 'Verificar túnel registrado';
 if(endpoint==='/cfd_tunnel')return method==='GET'?'Consultar túneles':'Crear túnel';
 if(endpoint.startsWith('/access/apps'))return method==='POST'?'Crear aplicación Access':'Verificar aplicación Access';
 if(endpoint.startsWith('/teamnet/routes'))return method==='POST'?'Crear ruta privada':'Consultar o retirar ruta privada';
 if(endpoint.endsWith('/token'))return 'Obtener credencial del túnel';
 return 'Consultar Cloudflare';
}
function withOperation(error,operation){error.operation=operation;return error;}
// Keep only diagnostic vocabulary from provider text for the network-create operation.
// Unknown words, credentials, identifiers and other arbitrary values never reach the UI.
function networkErrorDetail(errors){
 const allowed=new Set(('invalid request body json malformed missing required field parameter name comment is_default is_default_network default network virtual networks boolean string true false expected must be not empty null cannot create failed to parse decode deserialize deserialise unmarshal unknown unsupported duplicate already exists maximum minimum length characters long short too many number limit exceeded reached quota account plan subscription permission denied authorized unauthorized forbidden provided value type syntax unexpected error validation problem with a an the of for in on and or is was are this only at least more than less first another present provided specified set allowed valid configuration conflict reserved unique exceeded found internal server please try again use instead deprecated').split(' '));
 const summaries=[];
 for(const e of errors.slice(0,3)){
  if(typeof e?.message!=='string')continue;
  const words=e.message.slice(0,600).toLowerCase().match(/[a-z0-9_]+(?:[-.@:/=][a-z0-9_]+)*/g)||[];
  const safe=words.map(w=>allowed.has(w)?w:'[omitido]').join(' ').replace(/(?:\[omitido\] ){2,}/g,'[omitido] ').slice(0,250);
  if(safe&&safe!=='[omitido]')summaries.push(safe);
 }
 return summaries.join('; ').slice(0,400);
}
function safeFieldHint(errors){
 const fields=['name','comment','is_default','is_default_network','is_deleted','page','per_page','tunnel_id','virtual_network_id','account_id','cidr','port_range','l4_protocol','destinations','type','policies'];
 for(const e of errors){
  const pointer=e?.source?.pointer;
  if(typeof pointer==='string'){
   const last=pointer.split('/').at(-1);
   if(fields.includes(last))return ' Campo señalado: '+last+'.';
  }
  if(typeof e?.message==='string'){
   const msg=e.message.toLowerCase().slice(0,500);
   for(const field of fields){
    if(msg.includes('"'+field+'"')||msg.includes("'"+field+"'")||msg.includes('field '+field)||msg.includes('parameter '+field))return ' Campo mencionado: '+field+'.';
   }
  }
 }
 return '';
}
export function diagnostic(e,stage){
 const status=e instanceof ProviderError?e.status:null,codes=e instanceof ProviderError?e.codes:[];
 let kind='unconfirmed',message='Respuesta o recurso no confirmado. Se detuvo la preparación.';
 if(e instanceof ProviderError){
  kind='provider';message=status===401||status===403?'Cloudflare rechazó la autorización. Comprueba token, cuenta y permisos.':status===429?'Cloudflare limitó las solicitudes. Comprueba los límites antes de reintentar.':status===400||status===422?'Cloudflare rechazó los parámetros. Revisa los códigos de la API.':status===409?'Cloudflare detectó un conflicto de recursos.':'Cloudflare no confirmó la operación.';
  if(codes.includes(12130)&&['deny','allow'].includes(stage))message='Configura la duración de sesión en Zero Trust > Access controls > Access settings > Authenticate with Cloudflare One Client. Código 12130: comprueba la sesión WARP de la cuenta.';
  else if(e.hint)message+=' '+e.hint;
 }else if(e instanceof SetupError){
  kind=e.kind;
  message=({transport:'Falló la conexión del Worker con la API de Cloudflare.',timeout:'La API de Cloudflare excedió el tiempo de espera.',request_type:'El entorno Worker rechazó la solicitud HTTP antes de confirmar una respuesta.',redirect:'Cloudflare devolvió una redirección inesperada; se bloqueó para proteger la credencial.',invalid_response:'Cloudflare devolvió una respuesta no interpretable.',existing_tunnel:'Ya existe un túnel con el nombre del negocio. No se modificará ni se duplicará.',existing_network:'Ya existe una red virtual con el nombre del negocio. No se modificará ni se duplicará.',existing_app:'Ya existe una aplicación Access con ese nombre. No se modificará ni se duplicará.',network_mismatch:'La red virtual registrada no coincide o no está aislada. Revisión manual necesaria.',tunnel_mismatch:'El túnel registrado no coincide con el negocio o fue eliminado. Revisión manual necesaria.',lookup_incomplete:'No se pudo confirmar una lista completa de túneles.',missing_stage:'No se confirmó la etapa de preparación.'})[kind]||message;
 }
 if(e?.operation)message=e.operation+': '+message;
 return {stage:stages.includes(stage)?stage:'tunnel',kind,status,codes,message,at:Date.now()};
}
export function canRecoverTunnel(r){
 return !!r && ['uncertain','creating'].includes(r.state)&&r.stage==='tunnel'&&
 !['tunnelId','networkId','vnetId','denyId','allowId','routeId'].some(k=>r[k]);
}
export function canRecoverNetwork(r){
 return !!r && ['uncertain','creating'].includes(r.state)&&r.stage==='network'&&uuid(r.tunnelId)&&
 !['networkId','vnetId','denyId','allowId','routeId'].some(k=>r[k]);
}
export function canRecoverAccess(r){
 return !!r&&['uncertain','creating'].includes(r.state)&&['deny','allow'].includes(r.stage)&&
 uuid(r.tunnelId)&&uuid(r.networkId)&&r.networkId===r.vnetId&&!r.routeId&&!r.allowId&&
 (r.stage==='deny'?!r.denyId:uuid(r.denyId));
}
export function canRecoverRemote(r){return canRecoverTunnel(r)||canRecoverNetwork(r)||canRecoverAccess(r);}
async function checkAccessAbsent(r,api,stage){
 if(!['deny','allow'].includes(stage)||!uuid(r.tunnelId)||!uuid(r.networkId)||r.networkId!==r.vnetId||r.routeId)throw new SetupError('missing_stage');
 const tunnel=await api('GET','/cfd_tunnel/'+r.tunnelId);
 if(tunnel?.id!==r.tunnelId||tunnel.name!==r.networkName||tunnel.config_src!=='cloudflare'||tunnel.deleted_at)throw new SetupError('tunnel_mismatch');
 const network=await api('GET','/teamnet/virtual_networks/'+r.vnetId);
 if(network?.id!==r.vnetId||network.name!==r.networkName||network.is_default_network!==false||network.deleted_at)throw new SetupError('network_mismatch');
 if(stage==='allow'){
  if(!uuid(r.denyId))throw new SetupError('missing_stage');
  verifyApp(await api('GET','/access/apps/'+r.denyId),await api('GET','/access/apps/'+r.denyId+'/policies'),r,false);
 }
 const page=await api('GET','/access/apps?page=1&per_page=1000',undefined,true);
 if(!Array.isArray(page?.result)||page.result.some(a=>typeof a?.name!=='string'))throw new SetupError('lookup_incomplete');
 if(page.result.some(a=>a.name===appName(r,stage==='allow')))throw new SetupError('existing_app');
 const info=page.info;
 if(!info||info.page!==1||!Number.isSafeInteger(info.total_count)||info.total_count!==page.result.length||page.result.length>=1000)throw new SetupError('lookup_incomplete');
 return true;
}
export async function checkNetworkAbsent(r,api){
 if(!remoteNameValid(r)||!uuid(r.tunnelId))throw new SetupError('missing_stage');
 const tunnel=await api('GET','/cfd_tunnel/'+r.tunnelId);
 if(tunnel?.id!==r.tunnelId||tunnel.name!==r.networkName||tunnel.config_src!=='cloudflare'||tunnel.deleted_at)throw new SetupError('tunnel_mismatch');
 // Use documented unfiltered list; compare exact names locally, never rely on filter support.
 const page=await api('GET','/teamnet/virtual_networks',undefined,true);
 if(!Array.isArray(page?.result)||page.result.some(t=>typeof t?.name!=='string'))throw new SetupError('lookup_incomplete');
 if(page.result.some(t=>t.name===r.networkName&&!t.deleted_at))throw withOperation(new SetupError('existing_network'),'Consultar redes virtuales');
 const info=page.info;
 if(!info||info.page!==1||!Number.isSafeInteger(info.total_count)||info.total_count!==page.result.length||page.result.length>=1000)throw withOperation(new SetupError('lookup_incomplete'),'Consultar redes virtuales');
 return true;
}
export async function checkRecoveryAbsent(r,api){
 if(canRecoverTunnel(r))return checkTunnelAbsent(r,api);
 if(canRecoverNetwork(r))return checkNetworkAbsent(r,api);
 if(canRecoverAccess(r))return checkAccessAbsent(r,api,r.stage);
 throw new SetupError('missing_stage');
}
export async function checkTunnelAbsent(r,api){
 if(!remoteNameValid(r))throw new SetupError('missing_stage');
 const page=await api('GET','/cfd_tunnel?name='+encodeURIComponent(r.networkName)+'&is_deleted=false&page=1&per_page=100',undefined,true);
 if(!Array.isArray(page?.result)||page.result.some(t=>typeof t?.name!=='string'))throw new SetupError('lookup_incomplete');
 if(page.result.some(t=>t.name===r.networkName))throw new SetupError('existing_tunnel');
 const info=page.info;
 // Never conclude absence from a truncated or unverified response.
 if(!info||info.page!==1||!Number.isSafeInteger(info.total_count)||info.total_count!==page.result.length||page.result.length>=100)throw new SetupError('lookup_incomplete');
 return true;
}
export function cloudAPI(env,fetcher=(url,options)=>globalThis.fetch(url,options)){
 if(!configured(env))throw new Error('Cloudflare no autorizado');
 return async (method,path,body,withInfo=false)=>{
  const operation=operationLabel(method,path);
  let r;try{r=await fetcher('https://api.cloudflare.com/client/v4/accounts/'+env.TARS_CF_ACCOUNT_ID+path,{method,headers:{Authorization:'Bearer '+env.TARS_CF_API_TOKEN,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'manual',signal:AbortSignal.timeout(10000)});}catch(e){throw withOperation(new SetupError(e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':e?.name==='TypeError'?'request_type':'transport'),operation);}
  // Workers with compatibility dates before 2026-12-22 require opt-in for redirect:error.
  // Manual mode never follows a redirect; reject all 3xx before reading response content.
  if(r.status>=300&&r.status<400)throw withOperation(new SetupError('redirect'),operation);
  let j;try{j=await r.json();}catch{if(!r.ok)throw withOperation(new ProviderError(r.status),operation);throw withOperation(new SetupError('invalid_response'),operation);}
  if(!r.ok||j?.success!==true){const errors=Array.isArray(j?.errors)?j.errors:[];const detail=method==='POST'&&['/teamnet/virtual_networks','/access/apps'].includes(path)?networkErrorDetail(errors):'';throw withOperation(new ProviderError(r.status,errors.map(x=>x?.code),((providerHint(errors)||'')+safeFieldHint(errors)+(detail?' Detalle API (filtrado): '+detail:'' )).trim()||null),operation);}
  return withInfo?{result:j.result,info:j.result_info}:j.result;
 };
}
const resource=(r)=>{if(!uuid(r?.id))throw new Error('Identificador inválido');return r.id};
const dest=(r,port)=>({type:'private',cidr:r.ip+'/32',vnet_id:r.vnetId,...(port?{port_range:remotePort(r),l4_protocol:'tcp'}:{})});
const appName=(r,allow)=>r.networkName+(allow?'-'+remoteProduct(r):'-deny');
const appBody=(r,allow)=>({name:appName(r,allow),type:'self_hosted',destinations:[dest(r,allow)],allow_authenticate_via_warp:true,app_launcher_visible:false,session_duration:'24h',policies:[{name:allow?'Propietario autorizado':'Bloquear otros puertos',decision:allow?'allow':'deny',include:allow?[{email:{email:r.email}}]:[{everyone:{}}],precedence:1}]});
function verifyApp(app,policies,r,allow){
 const expected=dest(r,allow),d=app?.destinations?.[0],p=policies?.[0],rule=p?.include?.[0];
 if(app?.name!==appName(r,allow)||app?.type!=='self_hosted'||app?.allow_authenticate_via_warp!==true||app.destinations.length!==1||!d||Object.entries(expected).some(([k,v])=>d[k]!==v)||(!allow&&(d.port_range||d.l4_protocol))||policies?.length!==1||p.decision!==(allow?'allow':'deny')||p.include.length!==1||(p.exclude||[]).length||(p.require||[]).length||Object.keys(rule||{}).length!==1||(allow?rule?.email?.email!==r.email:!rule?.everyone))throw new Error('Política privada no confirmada');
}
export const stages=['tunnel','network','deny','allow','route'];
export async function provisionStep(r,api){
 if(!privateIP(r.ip)||!emailOK(r.email)||!remoteNameValid(r))throw new Error('Configuración inválida');
 const stage=stages.find(x=>!r[x+'Id']);
 if(!stage)throw new Error('Ya preparado');
 if(stage==='tunnel'){
  await checkTunnelAbsent(r,api);
  const t=await api('POST','/cfd_tunnel',{name:r.networkName,config_src:'cloudflare'});
  if(t.name!==r.networkName||t.config_src!=='cloudflare')throw new Error('Túnel no confirmado');
  return {tunnelId:resource(t)};
 }
 if(stage==='network'){
  await checkNetworkAbsent(r,api);
  // Legacy documented request form; explicitly prevent changing the default network.
  const n=await api('POST','/teamnet/virtual_networks',{name:r.networkName,comment:'TARS '+remoteProduct(r).toUpperCase()+' private network',is_default:false});
  if(n.name!==r.networkName||n.is_default_network!==false)throw new Error('Red no aislada');
  return {networkId:resource(n),vnetId:n.id};
 }
 if(stage==='deny'||stage==='allow'){
  await checkAccessAbsent(r,api,stage);
  const app=await api('POST','/access/apps',appBody(r,stage==='allow'));return {[stage+'Id']:resource(app)};
 }
 // Read back both exact policies before creating any route. If verification fails, no route.
 for(const allow of [false,true]){
  const id=allow?r.allowId:r.denyId;
  const app=await api('GET','/access/apps/'+id);
  const policies=await api('GET','/access/apps/'+id+'/policies');
  verifyApp(app,policies,r,allow);
 }
 const rt=await api('POST','/teamnet/routes',{network:r.ip+'/32',tunnel_id:r.tunnelId,virtual_network_id:r.vnetId,comment:r.networkName});
 if(rt.network!==r.ip+'/32'||rt.tunnel_id!==r.tunnelId||rt.virtual_network_id!==r.vnetId)throw new Error('Ruta no confirmada');
 return {routeId:resource(rt)};
}
export async function verifyPrivateRoute(r,api,ip){
 if(!remoteNameValid(r)||r?.state!=='ready'||ip!==r.ip||!uuid(r.tunnelId)||!uuid(r.routeId))throw new Error('Ruta privada pendiente');
 const route=await api('GET','/teamnet/routes/'+r.routeId);
 if(route.deleted_at||route.network!==r.ip+'/32'||route.virtual_network_id!==r.vnetId||route.tunnel_id!==r.tunnelId)throw new Error('Ruta ya no válida');
 // Recheck both policies before handing a connector credential to the agent.
 for(const allow of [false,true]){
  const id=allow?r.allowId:r.denyId;
  if(!uuid(id))throw new Error('Política faltante');
  verifyApp(await api('GET','/access/apps/'+id),await api('GET','/access/apps/'+id+'/policies'),r,allow);
 }
}
export async function connectorToken(r,api,ip){
 await verifyPrivateRoute(r,api,ip);
 const token=await api('GET','/cfd_tunnel/'+r.tunnelId+'/token');
 if(typeof token!=='string'||!/^eyJ[A-Za-z0-9+/=_-]{30,2048}$/.test(token))throw new Error('Token inválido');
 return token;
}
