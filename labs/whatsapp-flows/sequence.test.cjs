'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{createSequence,DEFAULT_STAGES}=require('./sequence.cjs');
const jid='test@s.whatsapp.net';let now=1700000000000,n=0;
function msg(message,remoteJid=jid,id='in'+(++n)){return {key:{remoteJid,id,fromMe:false},messageTimestamp:now/1000,message};}
function arm(seq){const stage=seq.next();seq.arm('out'+stage.index);return stage.probe;}
function choice(probe){return {buttonsResponseMessage:{selectedButtonId:probe.choices[0].id,contextInfo:{stanzaId:probe.messageId}}};}
test('secuencia completa una vez por respuesta; rechaza otro receptor, duplicado y token viejo',()=>{
 const seq=createSequence({clock:()=>now});let probe=arm(seq);
 a.equal(probe.kind,'delivery');a.throws(()=>seq.next());
 a.equal(seq.receive(msg(choice(probe),'other@lid'),[jid]),null);
 const first=msg(choice(probe));a.equal(seq.receive(first,[jid]).result.status,'ok');
 const old=probe;probe=arm(seq);a.equal(probe.kind,'list');
 a.equal(seq.receive(first,[jid]),null);a.equal(seq.receive(msg(choice(old)),[jid]).result,undefined);
 a.equal(seq.receive(msg({listResponseMessage:{singleSelectReply:{selectedRowId:probe.choices[2].id}}}),[jid]).result.status,'ok');
 probe=arm(seq);a.equal(probe.kind,'location');
 a.equal(seq.receive(msg({locationMessage:{degreesLatitude:4.4,degreesLongitude:-75.2}}),[jid]).result.status,'partial');
 for(const kind of ['payment','confirmation']){probe=arm(seq);a.equal(probe.kind,kind);a.equal(seq.receive(msg(choice(probe)),[jid]).result.status,'ok');}
 a.equal(seq.next(),null);a.equal(seq.results().length,DEFAULT_STAGES.length);a.equal(seq.remaining(),0);
});
test('omitir, detener y respuestas antiguas; no conserva coordenadas ni datos de formulario',()=>{
 const seq=createSequence({clock:()=>now,stages:['location','flow'],flowId:'1234567890'});let p=arm(seq);
 const old=msg({conversation:'OMITIR'});old.messageTimestamp=now/1000-60;a.equal(seq.receive(old,[jid]),null);
 a.equal(seq.receive(msg({conversation:'DETENER'},'other@lid'),[jid]),null);
 a.equal(seq.receive(msg({conversation:'OMITIR'}),[jid]).result.status,'omitted');
 p=arm(seq);a.equal(seq.receive(msg({conversation:'DETENER'}),[jid]).stop,true);
 const result=seq.receive(msg({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({flow_token:p.token,address:'Calle ficticia 12',neighborhood:'Barrio ficticio'})}}}),[jid]);
 a.equal(result.result.status,'ok');a.ok(!JSON.stringify(seq.results()).includes('Calle ficticia'));
});

test('V4 acuses solo de mensaje propio vigente y destinatario autorizado; estado no retrocede',()=>{
 const {V4_STAGES}=require('./sequence.cjs');
 const seq=createSequence({stages:V4_STAGES,clock:()=>now});
 let p=arm(seq);const key={id:p.messageId,fromMe:true,remoteJid:jid};
 a.equal(seq.acknowledge({...key,remoteJid:'other@lid'},'delivered',[jid]),false);
 a.equal(seq.acknowledge({...key,fromMe:false},'delivered',[jid]),false);
 a.equal(seq.acknowledge(key,'server',[jid]),true);a.equal(seq.current().delivery,'server');
 a.equal(seq.acknowledge(key,'delivered',[jid]),true);
 a.equal(seq.acknowledge(key,'server',[jid]),false);
 a.equal(seq.complete('omitted','No apareció').delivery,'delivered');
 p=arm(seq);a.equal(p.kind,'list_buttons');a.equal(p.message.interactiveMessage.nativeFlowMessage.buttons.length,3);
 a.equal(seq.acknowledge(key,'read',[jid]),false);
 a.equal(seq.receive(msg(choice(p)),[jid]).result.delivery,'response');
 p=arm(seq);a.equal(p.kind,'location');seq.complete('omitted','No apareció');
 p=arm(seq);a.equal(p.kind,'location_text');a.ok(p.message.conversation);
 a.equal(seq.receive(msg({locationMessage:{degreesLatitude:4.4,degreesLongitude:-75.2}}),[jid]).result.status,'ok');
 p=arm(seq);a.equal(seq.receive(msg(choice(p)),[jid]).result.status,'ok');a.equal(seq.next(),null);
});

test('V5 compares variants, separates alternative text from native Flow and retains no customer data',()=>{
 const {V5_STAGES}=require('./sequence.cjs');
 const seq=createSequence({stages:[...V5_STAGES,'flow'],flowId:'1234567890',clock:()=>now});
 a.equal(seq.total,9);
 for(const kind of V5_STAGES){
  const p=arm(seq);a.equal(p.kind,kind);
  if(kind==='address_text'){
   const res=seq.receive(msg({conversation:'Dirección: Calle ficticia 5\nBarrio: Centro ficticio'}),[jid]);
   a.equal(res.result.status,'ok');a.match(res.result.detail,/no es un Flow/);
  }else seq.complete('omitted','Prueba no visible');
 }
 const flow=arm(seq);a.equal(flow.kind,'flow');
 const r=seq.receive(msg({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({flow_token:flow.token,address:'Calle ficticia 5',neighborhood:'Centro ficticio'})}}}),[jid]);
 a.equal(r.result.status,'ok');a.equal(seq.next(),null);
 a.ok(!JSON.stringify(seq.results()).includes('Calle ficticia'));
});

test('V6 separate field progression, skips and no retention',()=>{
 const {V6_STAGES}=require('./sequence.cjs');a.equal(V6_STAGES.length,7);
 const seq=createSequence({clock:()=>now,stages:['address_field','neighborhood_field','confirmation']});
 arm(seq);a.equal(seq.receive(msg({conversation:'Hola'}),[jid]).result,undefined);
 a.equal(seq.receive(msg({conversation:'Mz 3 casa 1'}),[jid]).result.status,'ok');
 arm(seq);a.equal(seq.receive(msg({conversation:'OMITIR'}),[jid]).result.status,'omitted');
 const p=arm(seq);a.equal(seq.receive(msg(choice(p)),[jid]).result.status,'ok');a.equal(seq.next(),null);
 a.ok(!JSON.stringify(seq.results()).includes('Mz 3'));
});

test('V7.1 separates native location attempts from validated manual fallback',()=>{
 const {V71_STAGES}=require('./sequence.cjs');const seq=createSequence({stages:V71_STAGES,clock:()=>now});
 a.equal(arm(seq).kind,'location_header');seq.complete('omitted','No llegó');
 a.equal(arm(seq).kind,'location_proto');
 const loc={locationMessage:{degreesLatitude:4,degreesLongitude:-75}};
 a.equal(seq.receive(msg(loc),[jid]).result.status,'partial');
 a.equal(arm(seq).kind,'location_text');a.equal(seq.receive(msg(loc),[jid]).result.status,'ok');
 a.equal(seq.next(),null);
});

test('V8.1 confirms only completed conversation, without retaining field values',()=>{
 const {V81_STAGES}=require('./sequence.cjs');const seq=createSequence({stages:V81_STAGES,clock:()=>now});
 a.equal(arm(seq).kind,'address_native');seq.complete('omitted','No llegó');
 a.equal(arm(seq).kind,'address_capture');
 a.match(seq.receive(msg({conversation:'Mz 3 casa 1'}),[jid]).progress,/falta barrio/);
 a.equal(seq.receive(msg({conversation:'Centro ficticio'}),[jid]).result.status,'ok');
 const p=arm(seq);a.equal(p.kind,'address_confirm');a.equal(seq.receive(msg(choice(p)),[jid]).result.status,'ok');
 a.equal(seq.next(),null);a.ok(!JSON.stringify(seq.results()).includes('Mz 3'));
 const skip=createSequence({stages:V81_STAGES,clock:()=>now});arm(skip);skip.complete('omitted','No llegó');arm(skip);skip.complete('omitted','No completado');a.equal(skip.next(),null);a.equal(skip.results()[2].status,'skipped');
});

test('V9 link probe sends HTTPS form only; chat text cannot complete web form',()=>{
 const seq=createSequence({stages:['forms_link'],formUrl:'https://forms.example/f/'+'a'.repeat(64),clock:()=>now});
 const p=arm(seq);a.match(p.message.conversation,/https:\/\/forms\.example\/f\//);
 a.equal(seq.receive(msg({conversation:'Mz 3 casa 1'}),[jid]).result,undefined);
 a.equal(seq.receive(msg({conversation:'OMITIR'}),[jid]).result.status,'omitted');
});
