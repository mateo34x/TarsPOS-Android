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

test('multiopción: el token identifica cada selección y rechaza otras propuestas',()=>{
 for(const kind of ['delivery','payment','confirmation','list']){
  const probe=p.makeProbe(kind);probe.messageId='current';
  a.equal(probe.choices.length,kind==='list'?3:2);
  const ch=probe.choices[1];const result={kind:'choice',value:ch.value,label:ch.label};
  a.deepEqual(p.parseReply(response({id:ch.id}),probe,[jid]),result);
  const m={key:{remoteJid:jid,fromMe:false},message:{buttonsResponseMessage:{selectedButtonId:ch.id,contextInfo:{stanzaId:'current'}}}};
  a.deepEqual(p.parseReply(m,probe,[jid]),result);
  m.message.buttonsResponseMessage.contextInfo.stanzaId='old';a.equal(p.parseReply(m,probe,[jid]),null);
  a.equal(p.parseReply(response({id:p.makeProbe(kind).choices[0].id}),probe,[jid]),null);
  a.equal(p.parseReply(response({id:ch.id},'other@lid'),probe,[jid]),null);
  const q={key:{remoteJid:jid,fromMe:false},message:{extendedTextMessage:{text:ch.label,contextInfo:{stanzaId:'current'}}}};
  a.deepEqual(p.parseReply(q,probe,[jid]),{...result,kind:'quoted-choice'});
  if(kind==='list'){const params=JSON.parse(probe.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson);a.equal(params.sections[0].rows.length,3);
   a.deepEqual(p.parseReply({key:{remoteJid:jid,fromMe:false},message:{listResponseMessage:{singleSelectReply:{selectedRowId:ch.id}}}},probe,[jid]),result);}
 }
});
test('ubicación fija: valida destinatario, coordenadas y cita; no devuelve datos personales',()=>{
 const probe=p.makeProbe('location');probe.messageId='current';
 const m={key:{remoteJid:jid,fromMe:false},message:{locationMessage:{degreesLatitude:4.4,degreesLongitude:-75.2,contextInfo:{stanzaId:'current'}}}};
 a.equal(probe.message.interactiveMessage.nativeFlowMessage.buttons[0].name,'send_location');
 a.deepEqual(p.parseReply(m,probe,[jid]),{kind:'location',correlated:true});
 delete m.message.locationMessage.contextInfo;a.deepEqual(p.parseReply(m,probe,[jid]),{kind:'location',correlated:false});
 m.message.locationMessage.contextInfo={stanzaId:'old'};a.equal(p.parseReply(m,probe,[jid]),null);
 delete m.message.locationMessage.contextInfo;m.message.locationMessage.degreesLatitude=91;a.equal(p.parseReply(m,probe,[jid]),null);
 m.message={liveLocationMessage:{degreesLatitude:4.4,degreesLongitude:-75.2}};a.equal(p.parseReply(m,probe,[jid]),null);
});

test('V5 traditional list and minimal location, structured text clearly separate from Flow',()=>{
 const list=p.makeProbe('list_legacy');list.messageId='old-list';
 a.equal(list.message.listMessage.listType,1);a.deepEqual(p.nodes('list_legacy'),[]);
 a.equal(list.message.listMessage.sections[0].rows[1].rowId,list.choices[1].id);
 const m={key:{remoteJid:jid,fromMe:false},message:{listResponseMessage:{singleSelectReply:{selectedRowId:list.choices[1].id},contextInfo:{stanzaId:list.messageId}}}};
 a.equal(p.parseReply(m,list,[jid]).value,'nails');
 m.message.listResponseMessage.contextInfo.stanzaId='stale';a.equal(p.parseReply(m,list,[jid]),null);
 const loc=p.makeProbe('location_minimal');a.deepEqual(JSON.parse(loc.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson),{});
 a.equal(p.parseReply({key:{remoteJid:jid,fromMe:false},message:{locationMessage:{degreesLatitude:1,degreesLongitude:2}}},loc,[jid]).kind,'location');
 const address=p.makeProbe('address_text');address.messageId='address';
 const text={key:{remoteJid:jid,fromMe:false},message:{conversation:'Dirección: Calle ficticia 5\nBarrio: Centro ficticio'}};
 a.deepEqual(p.parseReply(text,address,[jid]),{kind:'address-text'});
 a.equal(p.parseReply({...text,message:{conversation:'Dirección: Calle ficticia 5'}},address,[jid]),null);
 a.equal(p.parseReply(text,p.makeProbe('flow','1234567890'),[jid]),null);
});

test('V6 list metadata, wrapped location and separate address fields',()=>{
 const l=p.makeProbe('list_biz');a.equal(l.message.listMessage.listType,1);
 a.deepEqual(p.nodes('list_biz'),[{tag:'biz',attrs:{},content:[{tag:'list',attrs:{type:'product_list',v:'2'}}]}]);
 const m={key:{remoteJid:jid,fromMe:false},message:{listResponseMessage:{singleSelectReply:{selectedRowId:l.choices[0].id}}}};
 a.equal(p.parseReply(m,l,[jid]).value,'bath');
 const loc=p.makeProbe('location_wrapped');a.equal(loc.message.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons[0].name,'send_location');
 a.equal(loc.message.viewOnceMessage.message.messageContextInfo.deviceListMetadataVersion,2);
 const addr=p.makeProbe('address_field'),barrio=p.makeProbe('neighborhood_field');
 const text=body=>({key:{remoteJid:jid,fromMe:false},message:{conversation:body}});
 for(const t of ['Mz 3 casa 1','Cra 5 #20-30','Dir: Calle 15 casa 20'])a.deepEqual(p.parseReply(text(t),addr,[jid]),{kind:'address_field'});
 for(const t of ['OMITIR','DETENER','Hola','Jordán','¿Calle 5?'])a.equal(p.parseReply(text(t),addr,[jid]),null);
 for(const t of ['Jordán octava etapa','Barrio: El Salado','Centro ficticio'])a.deepEqual(p.parseReply(text(t),barrio,[jid]),{kind:'neighborhood_field'});
 for(const t of ['OMITIR','DETENER','Hola','Gracias','Cra 5 #20-30'])a.equal(p.parseReply(text(t),barrio,[jid]),null);
});

test('V7 private-chat location metadata: only one biz node, known location payload',()=>{
 const probe=p.makeProbe('location_private');
 a.equal(probe.message.interactiveMessage.nativeFlowMessage.buttons[0].name,'send_location');
 const n=p.nodes('location_private');a.equal(n.filter(x=>x.tag==='biz').length,1);a.equal(n[1].tag,'bot');
 const msg={key:{remoteJid:jid,fromMe:false},message:{locationMessage:{degreesLatitude:4,degreesLongitude:-75}}};
 a.deepEqual(p.parseReply(msg,probe,[jid]),{kind:'location',correlated:false});
});

test('V7.1 distinct location payloads with no bot marker and no flow version in header variant',()=>{
 const header=p.makeProbe('location_header');
 a.equal(header.message.interactiveMessage.header.hasMediaAttachment,false);
 a.equal(header.message.messageContextInfo.deviceListMetadataVersion,2);
 a.equal(header.message.interactiveMessage.nativeFlowMessage.messageVersion,undefined);
 a.equal(header.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson,'{}');
 a.deepEqual(p.nodes('location_header').map(n=>n.tag),['biz']);
 const direct=p.makeProbe('location_proto');
 a.deepEqual(direct.message,{requestLocationMessage:{contextInfo:{}}});
 a.deepEqual(p.nodes('location_proto'),[]);
 for(const probe of [header,direct]){
  const m={key:{remoteJid:jid,fromMe:false},message:{locationMessage:{degreesLatitude:4,degreesLongitude:-75}}};
  a.deepEqual(p.parseReply(m,probe,[jid]),{kind:'location',correlated:false});
 }
});

test('V8.1 address button without Flow ID or regional spoofing, correlated native reply only',()=>{
 const probe=p.makeProbe('address_native');probe.messageId='address-current';
 const b=probe.message.interactiveMessage.nativeFlowMessage.buttons[0];
 a.equal(b.name,'address_message');a.deepEqual(JSON.parse(b.buttonParamsJson),{display_text:'Añadir dirección'});
 const m={key:{remoteJid:jid,fromMe:false},message:{interactiveResponseMessage:{contextInfo:{stanzaId:probe.messageId},nativeFlowResponseMessage:{name:'address_message',paramsJson:JSON.stringify({values:{address:'Calle ficticia 5',neighborhood:'Centro ficticio'}})}}}};
 a.deepEqual(p.parseReply(m,probe,[jid]),{kind:'address-native',hasNeighborhood:true});
 m.message.interactiveResponseMessage.contextInfo.stanzaId='stale';a.equal(p.parseReply(m,probe,[jid]),null);
 m.message.interactiveResponseMessage.contextInfo.stanzaId=probe.messageId;m.key.fromMe=true;a.equal(p.parseReply(m,probe,[jid]),null);
});
test('V8.1 conversational capture accepts together and separately, rejects unrelated commands',()=>{
 const probe=p.makeProbe('address_capture');const m=t=>({key:{remoteJid:jid,fromMe:false},message:{conversation:t}});
 a.deepEqual(p.parseReply(m('Dirección: Mz 3 casa 1; Barrio: Centro ficticio'),probe,[jid]),{kind:'address-capture',fields:['address','neighborhood']});
 a.deepEqual(p.parseReply(m('Mz 3 casa 1'),probe,[jid]),{kind:'address-capture',fields:['address']});
 a.equal(p.parseReply(m('Centro ficticio'),probe,[jid]),null);
 probe.capturedAddress=true;
 a.deepEqual(p.parseReply(m('Centro ficticio'),probe,[jid]),{kind:'address-capture',fields:['neighborhood']});
 for(const t of ['OMITIR','DETENER','Hola','Gracias'])a.equal(p.parseReply(m(t),probe,[jid]),null);
});
