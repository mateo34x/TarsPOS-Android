'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{build,inspectWebhook}=require('./meta-protocol.cjs');
const to='570000000000',phoneId='123456789',messageId='wamid.test';
const wrap=messages=>({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:phoneId},messages}}]}]});
test('official location payload and exact reply correlation',()=>{
 const probe=build('location',to);a.equal(probe.payload.interactive.type,'location_request_message');a.equal(probe.payload.interactive.action.name,'send_location');
 const session={kind:'location',recipient:to,phoneId,messageId,token:probe.token};
 const m={from:to,context:{id:messageId},type:'location',location:{latitude:4,longitude:-75}};
 a.deepEqual(inspectWebhook(wrap([m]),session),[{kind:'location',valid:true}]);
 a.deepEqual(inspectWebhook(wrap([{...m,from:'other'},{...m,context:{id:'old'}},{...m,location:{latitude:91,longitude:0}}]),session),[]);
});
test('official Flow with published ID, token, two validated fields, no retained personal fields',()=>{
 a.throws(()=>build('flow',to,''));
 const probe=build('flow',to,'123456789');a.equal(probe.payload.interactive.action.parameters.flow_action_payload.screen,'DELIVERY');
 const session={kind:'flow',recipient:to,phoneId,messageId,token:probe.token};
 const message=data=>({from:to,context:{id:messageId},type:'interactive',interactive:{type:'nfm_reply',nfm_reply:{response_json:JSON.stringify(data)}}});
 const data={flow_token:probe.token,address:'Calle ficticia',neighborhood:'Centro ficticio'};
 a.deepEqual(inspectWebhook(wrap([message(data)]),session),[{kind:'flow',valid:true,fields:['address','neighborhood']}]);
 a.deepEqual(inspectWebhook(wrap([message({...data,flow_token:'wrong'}),message({...data,neighborhood:''})]),session),[]);
});
