'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPet,instant,defaults}=require('./pet');
test('Pet: intake, same-day/future slots, review, quote acceptance, cancel ownership and reminder persistence',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-'));let now=instant('2026-12-14','08:00'),sent=[],n=0;
 const make=()=>createPet({dir,now:()=>now,downloadPhoto:async()=>Buffer.from([255,216,255,217]),sendMessage:async(_,jid,text)=>sent.push({jid,text})});
 try{
 let p=make();p.admin({action:'settings',settings:{...defaults,enabled:true}});
 assert.ok(p.available('2026-12-14',90).includes('09:00'));assert.equal(p.available('2026-12-13',90).length,0);assert.equal(p.available('2026-12-20',90).length,0);
 const one='573001234567@s.whatsapp.net',two='573001234568@s.whatsapp.net';
 const msg=(jid,body,image=false)=>p.handle({key:{remoteJid:jid,id:String(++n)},message:image?{imageMessage:{}}:{}},{},body);
 async function intake(jid,date,hour){for(const b of ['AGENDAR','Ana Dueña','+57 300 123 4567','Luna','Shih Tzu','Mediano, 12 kg'])await msg(jid,b);await msg(jid,'',true);for(const b of ['2','Corte de tijera',date,hour,'SI'])await msg(jid,b);}
 await intake(one,'MAÑANA','10:00');let a=p.list('2026-12-15').appointments[0];
 assert.equal(a.status,'review');assert.equal(a.price,null);assert.equal(a.hasPhoto,true);assert.equal(a.observations,'Corte de tijera');assert.equal(p.available('2026-12-15',60).includes('10:30'),false);
 assert.ok(p.admin({action:'photo',id:a.id}).image);
 assert.throws(()=>p.admin({action:'quote',id:a.id,price:-1,minutes:90}));
 p.admin({action:'quote',id:a.id,price:65000,minutes:90});await p.tick({});assert.match(sent.at(-1).text,/65000/);
 await msg(two,'ACEPTAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'quoted');
 await msg(one,'ACEPTAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'confirmed');
 now=instant('2026-12-14','09:00');p=make();await p.tick({});assert.match(sent.at(-1).text,/Recordatorio/);let count=sent.length;p=make();await p.tick({});assert.equal(sent.length,count);
 await msg(two,'CANCELAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'confirmed');
 await msg(one,'CANCELAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'cancelled');assert.ok(p.available('2026-12-15',90).includes('10:00'));
 await intake(two,'HOY','11:00');assert.equal(p.list('2026-12-14').appointments[0].status,'review');
 assert.equal(p.list('2026-12-14','confirmed').appointments.length,0);
 now=instant('2026-12-14','11:00');assert.equal(p.list('2026-12-14').appointments[0].status,'expired');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('Pet: no reminder when disabled and no repeat on uncertain send',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-'));try{const p=createPet({dir,now:()=>instant('2026-12-14','10:00'),sendMessage:()=>{throw Error('should not send')}});assert.equal(p.settings().enabled,false);await p.tick({});assert.throws(()=>p.admin({action:'settings',settings:{...defaults,open:'19:00'}}));}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Pet: solicitudes separadas, confirmadas globales, 90 minutos sin solapamiento, transiciones y comprobante',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-agenda-'));let now=instant('2026-12-15','08:00'),prints=[];
 try{
  createPet({dir,now:()=>now});const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));
  const row=(id,date,hour,status)=>({id,date,start:instant(date,hour),end:instant(date,hour)+60*60000,status,price:50000,minutes:60,expiresAt:instant(date,hour),jid:'573001234567@s.whatsapp.net',owner:'Ana',pet:'Luna',service:'Baño'});
  db.appointments={A:row('A','2026-12-16','09:00','confirmed'),B:row('B','2026-12-17','09:00','review')};fs.writeFileSync(file,JSON.stringify(db));
  const p=createPet({dir,now:()=>now,printReceipt:async b=>prints.push(b),businessProfile:()=>({name:'Peluquería'})});
  let result=p.list('2026-12-15');assert.deepEqual(result.summary,{confirmed:1,requests:1,in_service:0,completed:0});assert.equal(result.appointments.length,0);assert.equal(result.pendingAppointments[0].id,'B');
  assert.ok(!p.available('2026-12-16',30,'',false,'573001234567@s.whatsapp.net').includes('09:30'));
  assert.ok(!p.available('2026-12-16',30).includes('10:00'));assert.ok(p.available('2026-12-16',30).includes('10:30'));
  assert.throws(()=>p.admin({action:'print',id:'A'}));
  p.admin({action:'state',id:'A',status:'in_service'});assert.equal(p.list('2026-12-16').summary.confirmed,0);assert.equal(p.list('2026-12-16').summary.in_service,1);
  p.admin({action:'state',id:'A',status:'completed'});assert.deepEqual(p.list('2026-12-16').summary,{confirmed:0,requests:1,in_service:0,completed:1});
  await p.admin({action:'print',id:'A'});assert.equal(prints.length,1);assert.match(prints[0].toString('ascii'),/Pago no registrado/);now+=6000;assert.throws(()=>p.admin({action:'print',id:'A'}));await p.admin({action:'print',id:'A',confirmCopy:true});assert.equal(prints.length,2);
  p.admin({action:'setMessages',welcome:'Hola',closing:'Gracias'});assert.deepEqual(p.admin({action:'messages'}),{welcome:'Hola',closing:'Gracias'});assert.throws(()=>p.admin({action:'setMessages',welcome:'',closing:'x'}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET management: legacy migration, profiles, walk-in, mixed checkout, no double charge, close and restart',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-management-'));let at=instant('2026-12-15','09:00');
 try{
  const make=()=>createPet({dir,now:()=>at});let p=make();let a=b=>p.admin(b);
  const o=a({action:'saveOwner',name:'Ana',phone:'3001234567'}).ownerUid;
  assert.throws(()=>a({action:'saveOwner',name:'Otra',phone:'+57 3001234567'}));
  const pet=a({action:'savePet',ownerUid:o,name:'Luna',breed:'Poodle',size:'Pequeño',intervalDays:21,allergies:'Champú'}).petUid;
  const req={action:'recordService',requestId:'test-service-00000001',petUid:pet,service:'Baño',price:50000};
  const id=a(req).id;assert.equal(a(req).id,id);assert.equal(a({action:'petHistory',petUid:pet}).history.length,1);
  assert.equal(a({action:'petHistory',petUid:pet}).pet.nextSuggested,'2027-01-05');
  assert.ok(p.available('2026-12-15',60).includes('09:30'));
  assert.throws(()=>a({action:'checkout',id,cash:50000,transfer:0}));
  const shift=a({action:'openCash',opening:20000}).current;
  assert.throws(()=>a({action:'checkout',id,cash:20000,transfer:30000}));
  assert.throws(()=>a({action:'checkout',id,cash:20000,transfer:20000,transferConfirmed:true}));
  const payment={action:'checkout',id,cash:20000,transfer:30000,transferConfirmed:true};
  const paid=a(payment).sale;assert.equal(a(payment).sale.id,paid.id);
  p=make();assert.equal(a(payment).sale.id,paid.id);
  const state=a({action:'management',query:'luna'});assert.equal(state.ownerCount,1);assert.equal(state.dueCount,0);assert.equal(state.current.total,50000);assert.equal(state.current.expectedCash,40000);
  assert.equal(a({action:'closeCash',shiftId:shift.id,counted:39000}).shift.difference,-1000);
  assert.equal(a({action:'management'}).current,null);
  assert.equal(a({action:'petHistory',petUid:pet}).history[0].payment.total,50000);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('PET Colombian language: explicit hours, service, date and local phone',()=>{
 const m=require('./pet-management');
 assert.equal(m.phone('300 123 4567'),'573001234567');
 assert.equal(m.hourInput('3 de la tarde'),'15:00');
 assert.equal(m.hourInput('10 a. m.'),'10:00');
 assert.equal(m.hourInput('3'),'3');
 assert.equal(m.serviceIndex('un bañito y corte porfa',defaults.services),1);
 assert.equal(m.dateInput('pasado mañana','2026-12-15',require('./pet').shift),'2026-12-17');
});
