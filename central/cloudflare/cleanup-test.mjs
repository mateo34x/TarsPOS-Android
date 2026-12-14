import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanupStep,validateCleanup,verifyPrivateTunnelConfig} from './cleanup.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const b={id:id(1),revoked:true,remote:{state:'disabled',networkName:'tars-pos-'+id(1),ip:'192.168.1.2',tunnelId:id(2),networkId:id(3),vnetId:id(3),allowId:id(4),denyId:id(5),routeId:id(6)}};
 const r=b.remote;
 const state={routes:[],tunnels:[{id:r.tunnelId,name:r.networkName,config_src:'cloudflare',status:'down'}],networks:[{id:r.vnetId,name:r.networkName,is_default_network:false}],apps:[true,false].map(a=>({id:a?r.allowId:r.denyId,name:r.networkName+(a?'-pos':'-deny'),type:'self_hosted',destinations:[{type:'private',cidr:r.ip+'/32',vnet_id:r.vnetId,...(a?{port_range:'8766',l4_protocol:'tcp'}:{})}]})),config:{ingress:[{service:'http_status:404'}]}};
 const deletes=[];
 const api=async(m,p)=>{
  if(p.endsWith('/configurations'))return {tunnel_id:r.tunnelId,source:'cloudflare',config:state.config};
  const group=p.startsWith('/teamnet/routes')?'routes':p.startsWith('/teamnet/virtual_networks')?'networks':p.startsWith('/access/apps')?'apps':'tunnels';
  if(m==='GET')return {result:state[group],info:{page:1,total_count:state[group].length}};
  if(m==='DELETE'){deletes.push(p);state[group]=state[group].filter(x=>x.id!==p.split('/').at(-1));return {};}
  throw Error(p);
 };
 return {b,state,deletes,api};
}
test('revoked disabled business cleanup in order, preserves unrelated resources',async()=>{
 const {b,state,deletes,api}=fixture();
 state.tunnels.push({id:id(7),name:'tars-commercial',status:'healthy'});
 state.networks.push({id:id(8),name:'default',is_default_network:true});
 state.apps.push({id:id(9),name:'other',destinations:[]});
 for(let i=0;i<4;i++)b.remote.cleanup={done:await cleanupStep(b,[b],api)};
 assert.deepEqual(b.remote.cleanup.done,['tunnel','allow','deny','network']);
 assert.deepEqual(deletes,['/cfd_tunnel/'+id(2),'/access/apps/'+id(4),'/access/apps/'+id(5),'/teamnet/virtual_networks/'+id(3)]);
 assert.equal(state.tunnels[0].name,'tars-commercial');assert.equal(state.networks[0].name,'default');assert.equal(state.apps[0].name,'other');
 await cleanupStep(b,[b],api);assert.equal(deletes.length,4);
});
test('no deletion of active, modified, shared or non-revoked infrastructure',async()=>{
 for(const alter of [x=>x.b.revoked=false,x=>x.b.remote.state='ready',x=>x.state.tunnels[0].status='healthy',x=>x.state.routes.push({id:id(9),tunnel_id:id(2)}),x=>x.state.networks[0].is_default_network=true,x=>x.state.apps[0].destinations.push({type:'public'}),x=>x.state.apps.push({id:id(10),name:'other',destinations:[{vnet_id:id(3)}]}),x=>x.state.config.ingress.push({hostname:'public.example',service:'http://localhost'})]){
  const f=fixture();alter(f);await assert.rejects(cleanupStep(f.b,[f.b],f.api));assert.equal(f.deletes.length,0);
 }
 const f=fixture();assert.throws(()=>validateCleanup(f.b,[f.b,{id:id(10),remote:{vnetId:id(3)}}]),/compartido/);
});
test('retry reconciles already absent tunnel and incomplete list blocks deletion',async()=>{
 const f=fixture();f.state.tunnels=[];assert.deepEqual(await cleanupStep(f.b,[f.b],f.api),['tunnel']);assert.equal(f.deletes.length,0);
 await assert.rejects(cleanupStep(f.b,[f.b],async(m,p)=>p.startsWith('/teamnet/routes')?{result:[],info:{page:1,total_count:3}}:f.api(m,p)),/lista completa/);
});

test('Cloudflare private-only explicit config without optional ingress is safe',async()=>{
 for(const config of [{},{'warp-routing':{enabled:true}},{ingress:[]}]){
  const f=fixture();f.state.config=config;
  assert.deepEqual(await cleanupStep(f.b,[f.b],f.api),['tunnel']);
  assert.equal(f.deletes.length,1);
 }
});
test('missing or malformed configuration and public service remain blocked',()=>{
 const i=id(2);
 for(const c of [null,{}, {tunnel_id:i},{tunnel_id:id(3),config:{}},{tunnel_id:i,source:'local',config:{}},{tunnel_id:i,config:[]},{tunnel_id:i,config:{ingress:null}},{tunnel_id:i,config:{ingress:{}}},{tunnel_id:i,config:{ingress:[null]}},{tunnel_id:i,config:{ingress:[{hostname:'example.com',service:'http_status:404'}]}},{tunnel_id:i,config:{ingress:[{service:'http://localhost:8766'}]}}])assert.throws(()=>verifyPrivateTunnelConfig(c,i));
});

test('Pet cleanup verifies product and distinct port',async()=>{
 const f=fixture();f.b.product='pet';const r=f.b.remote,old=r.networkName;r.networkName='tars-pet-'+f.b.id;
 f.state.tunnels[0].name=r.networkName;f.state.networks[0].name=r.networkName;
 for(const a of f.state.apps){a.name=a.name.replace(old,r.networkName);if(a.id===r.allowId){a.name=r.networkName+'-pet';a.destinations[0].port_range='8866';}}
 f.state.apps[0].destinations[0].port_range='8766';await assert.rejects(cleanupStep(f.b,[f.b],f.api));assert.equal(f.deletes.length,0);
 f.state.apps[0].destinations[0].port_range='8866';assert.deepEqual(await cleanupStep(f.b,[f.b],f.api),['tunnel']);
});
