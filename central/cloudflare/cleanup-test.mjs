import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanupStep,validateCleanup} from './cleanup.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const b={id:id(1),revoked:true,remote:{state:'disabled',networkName:'tars-pos-'+id(1),ip:'192.168.1.2',tunnelId:id(2),networkId:id(3),vnetId:id(3),allowId:id(4),denyId:id(5),routeId:id(6)}};
 const r=b.remote;
 const state={routes:[],tunnels:[{id:r.tunnelId,name:r.networkName,config_src:'cloudflare',status:'down'}],networks:[{id:r.vnetId,name:r.networkName,is_default_network:false}],apps:[true,false].map(a=>({id:a?r.allowId:r.denyId,name:r.networkName+(a?'-pos':'-deny'),type:'self_hosted',destinations:[{type:'private',cidr:r.ip+'/32',vnet_id:r.vnetId,...(a?{port_range:'8766',l4_protocol:'tcp'}:{})}]})),config:{ingress:[{service:'http_status:404'}]}};
 const deletes=[];
 const api=async(m,p)=>{
  if(p.endsWith('/configurations'))return {config:state.config};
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
