'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{startForms,fields,publicOrigin}=require('./forms.cjs');
const body='address=Mz+3+casa+1&neighborhood=Centro+ficticio&notes=';
const post=(url,origin,data=body)=>fetch(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:data});
test('TARS Forms validates, single-use link, origin check and receives data without disk',async()=>{
 const s=await startForms({port:0});try{
  const origin=new URL(s.url).origin;
  const get=await fetch(s.url);a.equal(get.status,200);a.match(await get.text(),/Datos de domicilio/);a.equal(get.headers.get('cache-control'),'no-store');
  a.equal((await fetch(origin+'/f/'+'0'.repeat(64))).status,404);
  a.equal((await post(s.url,'https://wrong.example')).status,403);
  a.equal((await post(s.url,origin,'address=a&neighborhood=')).status,422);
  const replies=await Promise.all([post(s.url,origin),post(s.url,origin)]);
  a.deepEqual(replies.map(r=>r.status).sort(),[200,410]);
  a.deepEqual(await s.result,{address:'Mz 3 casa 1',neighborhood:'Centro ficticio',notes:''});
  a.equal((await fetch(s.url)).status,410);
 }finally{s.close();}
});
test('expiration and configuration limits',async()=>{
 let now=100;const s=await startForms({port:0,ttl:10000,clock:()=>now});try{now+=10001;a.equal((await fetch(s.url)).status,410);a.equal(await s.result,null);}finally{s.close();}
 a.throws(()=>publicOrigin('http://example.com'));a.throws(()=>publicOrigin('https://user:pass@example.com'));a.throws(()=>publicOrigin('https://example.com/path'));
 a.equal(fields(body+'&address=duplicate'),null);a.equal(fields(body+'&extra=1'),null);
 a.equal(fields('address=abcde&neighborhood=%0Afoo%0Dbar'),null);
});
