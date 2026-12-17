import test from 'node:test';
import assert from 'node:assert/strict';
import {select,attach,forward,disconnect} from './mobile.mjs';
const agent='a'.repeat(64), client='b'.repeat(64);
function fixture(product='pos'){
 const b={id:'qa-'+product,product,agentHash:agent};
 const all=[];
 const ctx={getWebSockets:id=>all.filter(s=>s.tags.includes(id)),acceptWebSocket:(s,tags)=>{s.tags=tags;all.push(s)}};
 const socket=()=>({readyState:1,sent:[],serializeAttachment(a){this.a=a},deserializeAttachment(){return this.a},send(v){this.sent.push(v)},close(){this.readyState=3}});
 const connect=(role,hash,proof,slot)=>{const s=socket();const r=select(ctx,b,role,hash,proof,slot);assert.equal(typeof r,'object');attach(ctx,s,r);return s};
 return {b,ctx,connect};
}
for(const product of ['pos','pet'])test(product+' binary relay both ways',()=>{
 const {b,ctx,connect}=fixture(product);
 const a=connect('agent',agent,client),c=connect('client',client);
 assert.equal(a.sent[0],'START');
 const data=new Uint8Array([1,2,3]).buffer;
 forward(ctx,c,data,[b]);assert.equal(a.sent[1],data);
 forward(ctx,a,data,[b]);assert.equal(c.sent[0],data);
 disconnect(ctx,c);assert.equal(a.readyState,3);
});
test('invalid credentials and business isolation',()=>{
 const {b,ctx,connect}=fixture();connect('agent',agent,client);
 assert.equal(select(ctx,b,'client','c'.repeat(64)),401);
 assert.equal(select(ctx,{...b,id:'other'},'client',client),401);
 assert.equal(select(ctx,b,'agent',client,client),401);
});
test('idle agent replacement',()=>{
 const {connect}=fixture();const a=connect('agent',agent,client);
 const next=connect('agent',agent,client);assert.equal(a.readyState,3);assert.equal(next.readyState,1);
});
test('reject text and revoked business',()=>{
 for(const revoked of [false,true]){
 const {b,ctx,connect}=fixture();const a=connect('agent',agent,client),c=connect('client',client);
 forward(ctx,c,revoked?new ArrayBuffer(1):'text',[{...b,revoked}]);
 assert.equal(a.readyState,3);assert.equal(c.readyState,3);
 }
});
