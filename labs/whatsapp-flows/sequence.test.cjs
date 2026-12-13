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
