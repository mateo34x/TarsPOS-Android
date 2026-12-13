import {test} from 'node:test';
import assert from 'node:assert/strict';
import {privateIP,emailOK,configured,provisionStep,connectorToken,cloudAPI} from './provision.mjs';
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
 const r={state:'ready',ip:'10.1.2.3',tunnelId:id(2),routeId:id(3),vnetId:id(4)};
 let calls=0;const api=async(m,p)=>{calls++;return p.endsWith('/token')?'eyJ'+'a'.repeat(60):{network:r.ip+'/32',tunnel_id:r.tunnelId,virtual_network_id:r.vnetId}};
 await assert.rejects(connectorToken(r,api,'10.1.2.4'));assert.equal(calls,0);
 assert.match(await connectorToken(r,api,r.ip),/^eyJ/);assert.equal(calls,2);
 await assert.rejects(connectorToken({...r,state:'disabled'},api,r.ip));
});
test('provider secret is sent only to exact Cloudflare origin and redirects prohibited',async()=>{
 const env={TARS_CF_ACCOUNT_ID:'a'.repeat(32),TARS_CF_API_TOKEN:'secret'.repeat(8),TARS_CF_PRIVATE_READY:'true'};
 const api=cloudAPI(env,async(url,req)=>{assert.equal(new URL(url).origin,'https://api.cloudflare.com');assert.equal(req.redirect,'error');assert.equal(req.headers.Authorization,'Bearer '+env.TARS_CF_API_TOKEN);return {ok:true,json:async()=>({success:true,result:{id:id(1)}})}});
 assert.equal((await api('POST','/cfd_tunnel',{name:'test'})).id,id(1));
});
