import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import WS from 'ws';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import path from 'node:path';
const dir=path.resolve(process.argv[2]),product=process.argv[3];
const admin='a'.repeat(64),token='b'.repeat(64);
const mf=new Miniflare({modules:true,modulesRoot:dir,scriptPath:dir+'/worker.mjs',compatibilityDate:'2026-07-01',host:'127.0.0.1',bindings:{TARS_MOBILE_ENABLED:'true',TARS_CENTRAL_ADMIN_KEY:admin},durableObjects:{CENTRAL:{className:'CentralStore',useSQLite:true}}});
try{
 const origin=(await mf.ready).origin;
 const post=async(route,body,key=admin)=>{
  const r=await fetch(origin+'/v1/'+route,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.ok(r.ok,route+' '+r.status);return r.json();
 };
 const enrollment=await post('businesses',{name:'Prueba',product});
 const {id,key}=await post(product==='pet'?'enroll/pet':'enroll',{code:enrollment.code});
 const url=origin.replace('http:','ws:')+'/v1/mobile/'+id+'/';
 const open=(role,k)=>new WS(url+role,{headers:{Authorization:'Bearer '+k,...(role==='agent'?{'X-Tars-Proof':createHash('sha256').update(token).digest('hex')}:{})}});
 const a=open('agent',key);await once(a,'open');
 const bad=open('client',admin);
 await assert.rejects(once(bad,'open'),/401/);
 const ready=once(a,'message'),c=open('client',token);await once(c,'open');
 assert.equal((await ready)[0].toString(),'START');
 const recv=once(a,'message');c.send(Buffer.from('123'));assert.equal((await recv)[0].toString(),'123');
 const reply=once(c,'message');a.send(Buffer.from('456'));assert.equal((await reply)[0].toString(),'456');
 const closed=once(a,'close');c.close();await closed;
 const next=open('agent',key);await once(next,'open');
 const cc=open('client',token);await once(cc,'open');
 await post('businesses/'+id+'/revoke',{});
 const revoked=once(cc,'close');cc.send(Buffer.from('789'));await revoked;
 console.log(product,'OK: enroll, reject, pair, bidirectional, reconnect, revoke');
}finally{await mf.dispose();}
