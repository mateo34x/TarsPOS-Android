import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorizeClient,policyName} from './client-enrollment.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const remote={state:'ready',networkName:'tars-pet-'+id(1),email:'client@example.com',ip:'192.168.1.2',tunnelId:id(2),vnetId:id(3),networkId:id(3),denyId:id(4),allowId:id(5),routeId:id(6)};
 const env={TARS_CF_CLIENT_ENROLLMENT_READY:'true',TARS_CF_ENROLL_APP_ID:id(7),TARS_CF_ENROLL_POLICY_ID:id(8)};
 const policy={id:id(8),name:policyName,decision:'allow',app_count:1,include:[{email:{email:'admin@example.com'}}],require:[],exclude:[]};
 const app={id:id(7),type:'warp',policies:[{id:id(8)}]};
 const calls=[];
 const api=async(m,p,b)=>{
  calls.push([m,p,b]);
  if(p==='/teamnet/routes/'+id(6))return{network:remote.ip+'/32',virtual_network_id:remote.vnetId,tunnel_id:remote.tunnelId};
  for(const [i,allow] of [[4,false],[5,true]]){
   const prefix='/access/apps/'+id(i);
   if(p===prefix)return {name:remote.networkName+(allow?'-pet':'-deny'),type:'self_hosted',allow_authenticate_via_warp:true,destinations:[{type:'private',cidr:remote.ip+'/32',vnet_id:remote.vnetId,...(allow?{port_range:'8866',l4_protocol:'tcp'}:{})}]};
   if(p===prefix+'/policies')return [{decision:allow?'allow':'deny',include:allow?[{email:{email:remote.email}}]:[{everyone:{}}],exclude:[],require:[]}];
  }
  if(p==='/access/apps/'+id(7))return structuredClone(app);
  if(p==='/access/policies/'+id(8)){
   if(m==='PUT')Object.assign(policy,structuredClone(b));
   return structuredClone(policy);
  }
  throw Error(p);
 };
 return {remote,env,policy,app,calls,api,email:remote.email};
}
test('adds exact customer without changing existing email or business Access policy; repeat is read-only',async()=>{
 const f=fixture();
 assert.deepEqual(await authorizeClient(f),{email:f.email,authorized:true,managedEmails:2,limit:50});
 assert.deepEqual(f.policy.include,[{email:{email:'admin@example.com'}},{email:{email:f.email}}]);
 await authorizeClient(f);
 assert.deepEqual(f.calls.filter(x=>x[0]!=='GET').map(x=>x.slice(0,2)),[['PUT','/access/policies/'+id(8)]]);
 assert.ok(!f.calls.some(x=>x[1].endsWith('/token')));
});
test('rejects wrong business, broad policy, shared policy, non-WARP app, opt-out and limit without mutation',async()=>{
 for(const alter of [
  f=>{f.email='wrong@example.com'},f=>{f.policy.include=[{everyone:{}}]},f=>{f.policy.app_count=2},f=>{f.app.type='self_hosted'},f=>{f.app.policies=[]},f=>{f.policy.require=[{email:{email:'admin@example.com'}}]},f=>{f.env.TARS_CF_CLIENT_ENROLLMENT_READY='false'},f=>{f.policy.include=Array.from({length:50},(_,i)=>({email:{email:'user'+i+'@example.com'}}))},f=>{f.remote.state='disabled'}
 ]){const f=fixture();alter(f);await assert.rejects(authorizeClient(f));assert.ok(f.calls.every(x=>x[0]==='GET'))}
});
