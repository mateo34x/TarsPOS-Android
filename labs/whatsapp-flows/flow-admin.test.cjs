'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{admin,assertSchema}=require('./flow-admin.cjs'),schema=require('./address-flow.json');
test('V8 static Flow schema and exact administrative API requests',async()=>{
 a.equal(assertSchema(schema),true);a.throws(()=>assertSchema({...schema,version:'0'}));
 const calls=[],responses=[{id:'123456789'},{success:true,validation_errors:[]},{id:'123456789',status:'DRAFT',validation_errors:[],whatsapp_business_account:{id:'987654321'}},{success:true}];
 const api=admin({token:'test-only',version:'v99.0',fetcher:async(url,options)=>{calls.push({url,options});return {ok:true,status:200,json:async()=>responses.shift()};}});
 const id=await api.create('987654321');a.equal(id,'123456789');
 a.deepEqual(await api.upload(id,schema),{success:true,errors:[]});a.equal((await api.status(id)).status,'DRAFT');a.equal(await api.publish(id),true);
 a.equal(calls[0].url,'https://graph.facebook.com/v99.0/987654321/flows');a.equal(calls[0].options.body.get('categories'),'["OTHER"]');
 a.equal(calls[1].options.body.get('asset_type'),'FLOW_JSON');a.equal(JSON.parse(await calls[1].options.body.get('file').text()).screens[0].id,'DELIVERY');
 a.equal(calls[3].url,'https://graph.facebook.com/v99.0/123456789/publish');
 a.ok(calls.every(x=>x.options.redirect==='error'&&x.options.headers.Authorization==='Bearer test-only'));
 await a.rejects(api.create('not-id'));
});
test('V8 validation errors fail closed and API errors redact response body',async()=>{
 const api=admin({token:'test-only',version:'v99.0',fetcher:async()=>({ok:true,status:200,json:async()=>({success:true,validation_errors:[{error:'BAD_FIELD',line_start:4,message:'Invalid field'}]})})});
 const result=await api.upload('123456789',schema);a.equal(result.errors.length,1);
 const broken=admin({token:'test-only',version:'v99.0',fetcher:async()=>({ok:false,status:403,json:async()=>({error:{code:10,message:'secret-do-not-print'}})})});
 await a.rejects(broken.status('123456789'),e=>e.message.includes('403')&&!e.message.includes('secret-do-not-print'));
});
