import {test} from 'node:test';
import assert from 'node:assert/strict';
import {privateIP,emailOK,configured,provisionStep,connectorToken,cloudAPI,checkTunnelAbsent,canRecoverTunnel,diagnostic,ProviderError} from './provision.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('only canonical RFC1918 host and single explicit email',()=>{
 for(const ip of ['127.0.0.1','8.8.8.8','192.168.1.0','192.168.1.255','192.168.01.2','192.168.1.2/24','100.64.1.2'])assert.equal(privateIP(ip),false);
 assert.equal(privateIP('192.168.1.2'),true);assert.equal(emailOK('*@example.com,foo@bar.com'),false);
 assert.equal(configured({}),false);
});
test('route is last, non-default network and exact deny/allow verified',async()=>{
 const r={networkName:'tars-pos-'+id(1),ip:'192.168.1.2',email:'owner@example.com'};
 const calls=[],apps={};
 const api=async(method,p,body)=>{
  calls.push([method,p,body]);
  if(p.startsWith('/cfd_tunnel?'))return {result:[],info:{page:1,total_count:0}};
  if(p==='/cfd_tunnel')return{id:id(2),name:body.name,config_src:'cloudflare'};
  if(p==='/teamnet/virtual_networks')return{id:id(3),name:body.name,is_default_network:false};
  if(p==='/access/apps'){const x={...body,id:body.name.endsWith('-deny')?id(4):id(5)};apps[x.id]=x;return x;}
  if(p.endsWith('/policies'))return apps[p.split('/')[3]].policies;
  if(p.startsWith('/access/apps/'))return apps[p.split('/')[3]];
  if(p==='/teamnet/routes')return{id:id(6),...body};
  throw Error(p);
 };
 for(let i=0;i<4;i++)Object.assign(r,await provisionStep(r,api));
 assert.equal(calls.some(x=>x[1]==='/teamnet/routes'),false);
 apps[id(5)].policies[0].include=[{everyone:{}}];
 await assert.rejects(provisionStep(r,api));assert.equal(calls.some(x=>x[1]==='/teamnet/routes'),false);
 apps[id(5)].policies[0].include=[{email:{email:r.email}}];
 Object.assign(r,await provisionStep(r,api));
 assert.equal(r.routeId,id(6));assert.equal(calls.at(-1)[2].network,'192.168.1.2/32');assert.equal(calls.at(-1)[2].virtual_network_id,id(3));
});
test('token only for own prepared route and exact IP',async()=>{
 const r={state:'ready',ip:'10.1.2.3',email:'owner@example.com',networkName:'tars-pos-'+id(1),tunnelId:id(2),routeId:id(3),vnetId:id(4),denyId:id(5),allowId:id(6)};
 let calls=0,unsafe=false;
 const api=async(m,p)=>{
  calls++;
  if(p.endsWith('/token'))return 'eyJ'+'a'.repeat(60);
  if(p.startsWith('/teamnet/routes/'))return{network:r.ip+'/32',tunnel_id:r.tunnelId,virtual_network_id:r.vnetId};
  const allow=p.includes(r.allowId);
  if(p.endsWith('/policies'))return[{decision:allow?'allow':'deny',include:allow&&!unsafe?[{email:{email:r.email}}]:[{everyone:{}}]}];
  return{name:r.networkName+(allow?'-pos':'-deny'),type:'self_hosted',allow_authenticate_via_warp:true,destinations:[{type:'private',cidr:r.ip+'/32',vnet_id:r.vnetId,...(allow?{port_range:'8766',l4_protocol:'tcp'}:{})}]};
 };
 await assert.rejects(connectorToken(r,api,'10.1.2.4'));assert.equal(calls,0);
 assert.match(await connectorToken(r,api,r.ip),/^eyJ/);assert.equal(calls,6);
 unsafe=true;await assert.rejects(connectorToken(r,api,r.ip));
 await assert.rejects(connectorToken({...r,state:'disabled'},api,r.ip));
});
test('provider secret is sent only to exact Cloudflare origin and redirects prohibited',async()=>{
 const env={TARS_CF_ACCOUNT_ID:'a'.repeat(32),TARS_CF_API_TOKEN:'secret'.repeat(8),TARS_CF_PRIVATE_READY:'true'};
 const api=cloudAPI(env,async(url,req)=>{assert.equal(new URL(url).origin,'https://api.cloudflare.com');assert.equal(req.redirect,'manual');assert.equal(req.headers.Authorization,'Bearer '+env.TARS_CF_API_TOKEN);return {ok:true,json:async()=>({success:true,result:{id:id(1)}})}});
 assert.equal((await api('POST','/cfd_tunnel',{name:'test'})).id,id(1));
});

test('recovery never mutates provider, only first stage with no recorded resources',async()=>{
 const r={state:'uncertain',stage:'tunnel',networkName:'tars-pos-'+id(1)};
 assert.equal(canRecoverTunnel(r),true);
 assert.equal(canRecoverTunnel({...r,tunnelId:id(2)}),false);
 assert.equal(canRecoverTunnel({...r,stage:'network'}),false);
 assert.equal(canRecoverTunnel({...r,state:'ready'}),false);
 const api=async(m,p,b,info)=>{assert.equal(m,'GET');assert.equal(info,true);assert.match(p,/is_deleted=false/);return {result:[],info:{page:1,total_count:0}}};
 assert.equal(await checkTunnelAbsent(r,api),true);
 await assert.rejects(checkTunnelAbsent(r,async()=>({result:[{name:r.networkName}],info:{page:1,total_count:1}})),/existing_tunnel/);
 await assert.rejects(checkTunnelAbsent(r,async()=>({result:[],info:{page:1,total_count:1}})),/lookup_incomplete/);
 await assert.rejects(checkTunnelAbsent(r,async()=>({result:[]})),/lookup_incomplete/);
 let posts=0;await assert.rejects(provisionStep({...r,ip:'10.0.0.2',email:'owner@example.com'},async(m)=>{if(m==='POST')posts++;return {result:[{name:r.networkName}],info:{page:1,total_count:1}}}));assert.equal(posts,0);
});
test('provider error retains numeric codes but never exposes raw message or secrets',async()=>{
 const env={TARS_CF_ACCOUNT_ID:'a'.repeat(32),TARS_CF_API_TOKEN:'secret'.repeat(8),TARS_CF_PRIVATE_READY:'true'};
 const api=cloudAPI(env,async()=>({ok:false,status:403,json:async()=>({success:false,errors:[{code:10000,message:'DO_NOT_EXPOSE_TOKEN'},{code:'SECRET'}]})}));
 try{await api('GET','/cfd_tunnel');assert.fail('expected rejection')}catch(e){
  assert.ok(e instanceof ProviderError);
  const d=diagnostic(e,'tunnel');assert.equal(d.status,403);assert.deepEqual(d.codes,[10000]);assert.equal(d.stage,'tunnel');assert.equal(JSON.stringify(d).includes('DO_NOT_EXPOSE_TOKEN'),false);assert.equal(JSON.stringify(d).includes('SECRET'),false);
 }
});

test('manual redirect mode supports existing Workers compatibility date; redirect is blocked before body and no credential forwarding',async()=>{
 const env={TARS_CF_ACCOUNT_ID:'a'.repeat(32),TARS_CF_API_TOKEN:'secret'.repeat(8),TARS_CF_PRIVATE_READY:'true'};
 for(const status of [301,302,303,307,308]){
  let calls=0,reads=0;
  const api=cloudAPI(env,async(url,req)=>{
   calls++;assert.equal(new URL(url).origin,'https://api.cloudflare.com');assert.equal(req.redirect,'manual');
   return {status,ok:false,headers:new Headers({location:'https://untrusted.example'}),json:async()=>{reads++;throw Error('must not read')}};
  });
  await assert.rejects(api('GET','/cfd_tunnel'),/redirect/);assert.equal(calls,1);assert.equal(reads,0);
 }
});
test('transport errors are classified without reflecting exception messages',async()=>{
 const env={TARS_CF_ACCOUNT_ID:'a'.repeat(32),TARS_CF_API_TOKEN:'secret'.repeat(8),TARS_CF_PRIVATE_READY:'true'};
 for(const [error,kind] of [[new TypeError('hidden token'), 'request_type'],[new DOMException('hidden token','TimeoutError'),'timeout'],[new Error('hidden token'),'transport']]){
  const api=cloudAPI(env,async()=>{throw error});
  try{await api('GET','/cfd_tunnel');assert.fail('expected failure')}catch(e){const d=diagnostic(e,'tunnel');assert.equal(d.kind,kind);assert.equal(JSON.stringify(d).includes('hidden token'),false);}
 }
});
