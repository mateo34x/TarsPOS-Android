// Exercise the real Worker remote dispatcher without a Cloudflare account or network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
const loader = `export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') return {url:'data:text/javascript,export%20class%20DurableObject%20%7B%7D',shortCircuit:true};
  return nextResolve(specifier,context);
}`;
register('data:text/javascript,'+encodeURIComponent(loader),import.meta.url);
const {CentralStore}=await import('./worker.mjs');
const id='11111111-1111-4111-8111-111111111111', posId='22222222-2222-4222-8222-222222222222';
const admin='a'.repeat(64),petKey='b'.repeat(64),posKey='c'.repeat(64);
const pet={id,product:'pet',agentHash:petKey,remote:{networkName:'tars-pet-'+id,state:'ready',ip:'192.168.1.2'}};
const pos={id:posId,agentHash:posKey,remote:{networkName:'tars-pos-'+posId,state:'pending',ip:'192.168.1.2'}};
const route=(id,op)=>'/v1/businesses/'+id+'/'+op;
function fixture(flag,businesses=[pet,pos]){
 const store=Object.create(CentralStore.prototype);
 store.provisioning=new Set();
 store.env={TARS_CF_ACCOUNT_ID:'a'.repeat(32),TARS_CF_API_TOKEN:'fake-test-only-token-not-valid',TARS_CF_PRIVATE_READY:'true',TARS_CF_PET_READY:flag};
 store.read=()=>({businesses:structuredClone(businesses)});
 store.change=()=>{throw Error('Unexpected storage mutation in guard test')};
 return store;
}
async function call(s,path,key,body={},method='POST'){
 const r=await s.remote(path,method,body,key,admin);
 return {status:r.status,body:await r.json()};
}
test('Pet remote defaults to denied; legacy POS stays independent, even at the same IP',async()=>{
 const oldFetch=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;throw Error('Unexpected network request')};
 try{
  for(const flag of [undefined,'false','TRUE',true]){
   const s=fixture(flag);
   for(const op of ['provision','recover-remote']){
    const r=await call(s,route(id,op),admin,{ip:pet.remote.ip,email:'pet@example.com'});
    assert.equal(r.status,409);assert.match(r.body.error,/Pet aún no habilitado/);
   }
   const token=await call(s,'/v1/agent/tunnel',petKey,{ip:pet.remote.ip});
   assert.equal(token.status,409);assert.match(token.body.error,/Pet aún no habilitado/);
   const posToken=await call(s,'/v1/agent/tunnel',posKey,{ip:pos.remote.ip});
   assert.equal(posToken.status,409);assert.match(posToken.body.error,/Prepara acceso privado/);
   const posAdmin=await call(s,route(posId,'provision'),admin,{});
   assert.equal(posAdmin.status,400);assert.match(posAdmin.body.error,/IP privada/);
   assert.equal((await call(s,route(id,'provision'),posKey)).status,401);
   assert.equal((await call(s,'/v1/agent/tunnel',admin,{ip:pet.remote.ip})).status,401);
   // Cleanup is still reachable while Pet is disabled, but cannot proceed without exact confirmation.
   assert.equal((await call(s,route(id,'cleanup-remote'),admin,{})).status,400);
  }
  assert.equal(calls,0);
 }finally{globalThis.fetch=oldFetch}
});
test('enabling Pet flag cannot adopt a POS network or bypass global readiness',async()=>{
 const wrong={...pet,remote:{...pet.remote,networkName:'tars-pos-'+id}};
 const s=fixture('true',[wrong,pos]);
 const a=await call(s,'/v1/agent/tunnel',petKey,{ip:pet.remote.ip});
 assert.equal(a.status,409);assert.match(a.body.error,/Identidad de red incorrecta/);
 const b=await call(s,route(id,'provision'),admin,{ip:pet.remote.ip,email:'pet@example.com'});
 assert.equal(b.status,409);assert.match(b.body.error,/Identidad de red incorrecta/);
 const off=fixture('true');off.env.TARS_CF_PRIVATE_READY='false';
 assert.equal((await call(off,'/v1/agent/tunnel',petKey,{ip:pet.remote.ip})).status,503);
 assert.equal((await call(off,route(id,'provision'),admin,{})).status,503);
});

test('future products remain denied unless explicitly validated; invalid registered port always denied',async()=>{
 const gym={id,product:'gym',agentHash:petKey,remote:{networkName:'tars-gym-'+id,state:'ready',ip:'192.168.1.2',port:8966}};
 const s=fixture('false',[gym,pos]);s.read=()=>({businesses:structuredClone([gym,pos]),products:[{id:'gym',name:'TARS Gym',port:8966}]});
 const a=await call(s,'/v1/agent/tunnel',petKey,{ip:gym.remote.ip});assert.equal(a.status,409);assert.match(a.body.error,/aún no habilitado/);
 s.env.TARS_CF_VALIDATED_PRODUCTS='gym';gym.remote.port=8766;
 const b=await call(s,'/v1/agent/tunnel',petKey,{ip:gym.remote.ip});assert.equal(b.status,409);assert.match(b.body.error,/puerto no registrado/);
});

test('PET pilot only authorizes the exact named business; global readiness remains mandatory',async()=>{
 const other={...pet,id:'33333333-3333-4333-8333-333333333333',agentHash:'d'.repeat(64),remote:null};
 const s=fixture('false',[pet,pos,other]);s.env.TARS_CF_PET_PILOT_ID=id;
 const a=await call(s,route(id,'provision'),admin,{});assert.equal(a.status,400);assert.match(a.body.error,/IP privada/);
 const b=await call(s,route(other.id,'provision'),admin,{});assert.equal(b.status,409);assert.match(b.body.error,/Pet aún no habilitado/);
 s.env.TARS_CF_PRIVATE_READY='false';assert.equal((await call(s,route(id,'provision'),admin,{})).status,503);
});

test('client enrollment is admin-only, exact business and opt-in; no request leaves the Worker on rejected guards',async()=>{
 const p={...pet,remote:{...pet.remote,email:'client@example.com'}};
 const s=fixture('false',[p,pos]);const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('network forbidden')};
 try{
 const body={confirm:id,email:'client@example.com'};
 assert.equal((await call(s,route(id,'authorize-client'),petKey,body)).status,401);
 assert.equal((await call(s,route(id,'authorize-client'),admin,body)).status,409);
 s.env.TARS_CF_PET_PILOT_ID=id;
 assert.equal((await call(s,route(id,'authorize-client'),admin,body)).status,409);
 s.env.TARS_CF_CLIENT_ENROLLMENT_READY='true';s.env.TARS_CF_ENROLL_APP_ID='44444444-4444-4444-8444-444444444444';s.env.TARS_CF_ENROLL_POLICY_ID='55555555-5555-4555-8555-555555555555';
 for(const bad of [{confirm:posId,email:body.email},{confirm:id,email:'other@example.com'},{...body,extra:true}])assert.equal((await call(s,route(id,'authorize-client'),admin,bad)).status,400);
 assert.equal(calls,0);
 }finally{globalThis.fetch=old;}
});
