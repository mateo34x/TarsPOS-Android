'use strict';
const test=require('node:test'),a=require('node:assert/strict'),p=require('./protocol.cjs');
const jid='570000000000@s.whatsapp.net';
const response=(data,remoteJid=jid)=>({key:{remoteJid,fromMe:false},message:{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify(data)}}}});
test('botón nativo: solo token y receptor correctos',()=>{
 const probe=p.makeProbe('buttons');
 a.equal(probe.message.interactiveMessage.nativeFlowMessage.buttons[0].name,'quick_reply');
 a.deepEqual(p.parseReply(response({id:probe.token}),probe,[jid]),{kind:'buttons'});
 a.equal(p.parseReply(response({id:'otro'}),probe,[jid]),null);
 a.equal(p.parseReply(response({id:probe.token},'otro@lid'),probe,[jid]),null);
});
test('formulario: exige Flow propio, token y dos campos válidos',()=>{
 a.throws(()=>p.makeProbe('flow',''));const probe=p.makeProbe('flow','1234567890');
 const params=JSON.parse(probe.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson);
 a.equal(params.flow_id,'1234567890');a.equal(params.flow_action_payload.screen,'DELIVERY');
 const valid={flow_token:probe.token,address:'Calle ficticia 15',neighborhood:'Barrio ficticio'};
 a.deepEqual(p.parseReply(response(valid),probe,[jid]),{kind:'flow',address:valid.address,neighborhood:valid.neighborhood});
 for(const invalid of [{...valid,flow_token:'incorrecto'},{...valid,address:''},{...valid,neighborhood:' '},{...valid,address:'a'.repeat(241)}])a.equal(p.parseReply(response(invalid),probe,[jid]),null);
 const m=response(valid);m.key.fromMe=true;a.equal(p.parseReply(m,probe,[jid]),null);
 const schema=require('./address-flow.json');a.equal(schema.screens[0].id,'DELIVERY');a.equal(schema.screens[0].terminal,true);
});

test('respuestas alternativas y cita vinculada a la prueba',()=>{
 const probe=p.makeProbe('buttons');probe.messageId='test-message';
 const msg={key:{remoteJid:'999@lid',remoteJidAlt:jid,fromMe:false},message:{buttonsResponseMessage:{selectedButtonId:probe.token}}};
 a.deepEqual(p.parseReply(msg,probe,[jid]),{kind:'buttons',format:'legacy'});
 msg.message={extendedTextMessage:{text:'Probar botón',contextInfo:{stanzaId:'test-message'}}};
 a.deepEqual(p.parseReply(msg,probe,[jid]),{kind:'quoted-text'});
 a.equal(p.diagnostic(msg,probe,[jid]).quotedCurrent,true);
 msg.message.extendedTextMessage.contextInfo.stanzaId='old';a.equal(p.parseReply(msg,probe,[jid]),null);
 msg.message={conversation:'Probar botón'};a.equal(p.parseReply(msg,probe,[jid]),null);
 msg.message={extendedTextMessage:{text:'Probar botón',contextInfo:{stanzaId:'test-message'}}};delete msg.key.remoteJidAlt;a.equal(p.parseReply(msg,probe,[jid]),null);
});
