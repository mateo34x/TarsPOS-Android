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
 async function intake(jid,date,hour){await msg(jid,'AGENDAR');await msg(jid,'Nombre del cliente: Ana Dueña\nTeléfono: +57 300 123 4567\nNombre de la mascota: Luna\nRaza: Shih Tzu\nTamaño: Mediano, 12 kg\nServicio: 2');await msg(jid,'',true);for(const b of ['Corte de tijera',date,hour,'SI'])await msg(jid,b);}
 await intake(one,'MAÑANA','10:00');let a=p.list('2026-12-15').appointments[0];
 assert.equal(a.status,'review');assert.equal(a.price,null);assert.equal(a.hasPhoto,true);assert.equal(a.observations,'Corte de tijera');assert.equal(p.available('2026-12-15',60).includes('10:30'),false);
 assert.ok(p.admin({action:'photo',id:a.id}).image);
 assert.throws(()=>p.admin({action:'quote',id:a.id,price:-1,minutes:90}));
 p.admin({action:'quote',id:a.id,price:65000,minutes:90});await p.tick({});assert.match(sent.at(-1).text,/65000/);
 await msg(two,'ACEPTAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'quoted');
 await msg(one,'ACEPTAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'confirmed');
 now=instant('2026-12-14','09:00');p=make();await p.tick({});assert.match(sent.at(-1).text,/Recordatorio/);let count=sent.length;p=make();await p.tick({});assert.equal(sent.length,count);
 await msg(two,'CANCELAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'confirmed');
 await msg(one,'CANCELAR '+a.id);assert.equal(p.list('2026-12-15').appointments[0].status,'confirmed');await msg(one,'SI');assert.equal(p.list('2026-12-15').appointments[0].status,'cancelled');assert.ok(p.available('2026-12-15',90).includes('10:00'));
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

test('PET booking: one form, duplicate photo delivery, 3-day capacity, multiple reservations and estimated/final price',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-booking-'));const now=instant('2026-12-15','08:00'),sent=[];let n=0;
 const jid='573001234567@s.whatsapp.net',other='573001234568@s.whatsapp.net';
 const p=createPet({dir,now:()=>now,downloadPhoto:async()=>Buffer.from([255,216,255,217]),sendMessage:async(_,j,text)=>sent.push({j,text})});
 try{
  p.admin({action:'settings',settings:{...defaults,enabled:true,weekdays:[2,3,4,5,6],open:'09:00',close:'12:00',lead:0}});
  const send=(body,image=false,id=String(++n),j=jid)=>p.handle({key:{remoteJid:j,id},message:image?{imageMessage:{}}:{}},{},body);
  const form=(pet='Molly')=>'Nombre del cliente: Ana Dueña\nTeléfono: 3001234567\nNombre de la mascota: '+pet+'\nRaza: Mestiza\nTamaño: Mediano\nServicio: Baño y corte';
  async function start(pet){
   await send('AGENDAR');assert.match(sent.at(-1).text,/Copia y pega/);
   await send(form(pet));assert.match(sent.at(-1).text,/foto actual/);
   const id='foto-'+(++n);await send('',true,id);assert.match(sent.at(-1).text,/Describe el corte/);
   const count=sent.length;await send('',true,id);await send('',true);assert.equal(sent.length,count);
   await send('Corte de tijera, sin alergias');return sent.at(-1).text;
  }
  async function book(pet,date,hour){await start(pet);await send(date);await send(hour);await send('SI');assert.match(sent.at(-1).text,/Solicitud PET-/);return p.list(date).appointments.find(a=>a.hour===hour);}
  const a=await book('Molly','2026-12-15','09:00');
  const b=await book('Molly','2026-12-15','10:30');
  const c=await book('Toby','2026-12-16','09:00');
  const d=await book('Toby','2026-12-16','10:30');
  const e=await book('Molly','2026-12-17','09:00');
  const f=await book('Toby','2026-12-17','10:30');
  const next=await start('Molly');assert.match(next,/No tenemos cupos hoy, mañana ni pasado mañana/);assert.match(next,/2026-12-18/);
  assert.equal(a.ownerUid,b.ownerUid);assert.equal(a.ownerUid,c.ownerUid);assert.equal(a.petUid,b.petUid);assert.notEqual(a.petUid,c.petUid);
  assert.equal(p.admin({action:'owners'}).owners.length,1);assert.equal(p.admin({action:'pets'}).pets.length,2);
  for(const ap of [a,b])p.admin({action:'quote',id:ap.id,price:50000,minutes:90});
  await p.tick({});assert.match(sent.at(-1).text,/Valor estimado/);assert.match(sent.at(-1).text,/puede variar/);
  await send('ACEPTAR',false,undefined,other);assert.match(sent.at(-1).text,/No tienes propuestas/);
  await send('ACEPTAR');assert.match(sent.at(-1).text,/varias propuestas/);
  await send('ACEPTAR 2');assert.equal(p.list('2026-12-15').appointments.find(x=>x.id===b.id).status,'confirmed');
  await send('ACEPTAR');assert.equal(p.list('2026-12-15').appointments.find(x=>x.id===a.id).status,'confirmed');
  const result=p.list('2026-12-18');assert.equal(result.appointments.length,0);assert.equal(result.confirmedAppointments.length,2);assert.equal(result.summary.confirmed,2);
  assert.throws(()=>p.admin({action:'finalPrice',id:a.id,price:60000}));
  p.admin({action:'finalPrice',id:a.id,price:60000,customerAgreed:true});
  let row=p.list('2026-12-15').appointments.find(x=>x.id===a.id);assert.equal(row.price,60000);assert.equal(row.estimatedPrice,50000);assert.equal(row.priceFinal,true);
  assert.ok([c,d,e,f].every(x=>x.status==='review'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET calendar: confirmed-only badges, staff reschedule conflict/stale guard and customer self-rebooking',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-reschedule-'));const at=instant('2026-12-15','08:00'),jid='573001234567@s.whatsapp.net',sent=[];let n=0;
 try{
  createPet({dir,now:()=>at});const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));db.settings.enabled=true;
  const row=(id,date,hour,status)=>({id,jid,date,start:instant(date,hour),end:instant(date,hour)+90*60000,status,price:50000,minutes:90,expiresAt:instant(date,hour),owner:'Ana',pet:id,service:'Baño',ownerUid:'owner',petUid:'pet',created:at,updated:at});
  db.appointments={'PET-AAAAAAAA':row('PET-AAAAAAAA','2026-12-16','09:00','confirmed'),'PET-BBBBBBBB':row('PET-BBBBBBBB','2026-12-17','09:00','confirmed'),'PET-CCCCCCCC':row('PET-CCCCCCCC','2026-12-16','12:00','review'),'PET-DDDDDDDD':row('PET-DDDDDDDD','2026-12-16','14:00','completed'),'PET-EEEEEEEE':row('PET-EEEEEEEE','2026-12-16','16:00','cancelled')};fs.writeFileSync(file,JSON.stringify(db));
  const p=createPet({dir,now:()=>at,sendMessage:async(_,j,t)=>sent.push(t)}),id='PET-AAAAAAAA';
  assert.deepEqual(p.list('2026-12-16').confirmedByDate,{'2026-12-16':1,'2026-12-17':1});assert.deepEqual(p.list('2027-01-01').confirmedByDate,{});
  const a=p.admin({action:'rescheduleSlots',id,date:'2026-12-17'});
  assert.ok(!a.slots.includes('09:00'));assert.ok(a.slots.includes('10:30'));
  const cmd={action:'reschedule',id,date:'2026-12-17',hour:'10:30',expectedStart:a.expectedStart,customerAgreed:true};
  assert.throws(()=>p.admin({...cmd,hour:'09:00'}));assert.throws(()=>p.admin({...cmd,customerAgreed:false}));
  assert.equal(p.list('2026-12-16').confirmedByDate['2026-12-16'],1);
  const moved=p.admin(cmd).appointment;assert.equal(moved.id,id);assert.equal(moved.ownerUid,'owner');assert.equal(moved.petUid,'pet');assert.equal(moved.price,50000);assert.equal(moved.reschedules.length,1);assert.throws(()=>p.admin(cmd));
  assert.deepEqual(p.list('2026-12-17').confirmedByDate,{'2026-12-17':2});
  assert.ok(p.available('2026-12-16',90).includes('09:00'));
  const send=t=>p.handle({key:{remoteJid:jid,id:String(++n)},message:{}},{},t);
  await send('REAGENDAR');assert.match(sent.at(-1),/Cuál cita/);await send('REAGENDAR '+id);
  await send('2026-12-18');await send('09:00');await send('SI');assert.match(sent.at(-1),/Cita reagendada/);
  assert.equal(p.list('2026-12-18').appointments[0].id,id);assert.deepEqual(p.list('2026-12-18').confirmedByDate,{'2026-12-17':1,'2026-12-18':1});
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET retail cash: inventory, cash/transfer/mixed, combined service, retry and reconciliation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-retail-'));const now=()=>instant('2026-12-15','09:00');
 try{
  let p=createPet({dir,now}),a=b=>p.admin(b);
  const productId=a({action:'saveProduct',name:'Champú',price:20000,stock:6}).productId;
  const sh=a({action:'openCash',opening:10000}).current;
  const sale=(id,quantity,cash,transfer,verified=true)=>({action:'productSale',requestId:id,shiftId:sh.id,items:[{id:productId,quantity,price:20000}],cash,transfer,transferConfirmed:verified});
  const cash=sale('product-sale-cash-0001',1,20000,0);const first=a(cash).sale;assert.equal(first.method,'cash');assert.equal(a(cash).sale.id,first.id);
  const transfer=sale('product-sale-trans-0002',1,0,20000);assert.throws(()=>a({...transfer,transferConfirmed:false}));assert.equal(a(transfer).sale.method,'transfer');
  const mixed=sale('product-sale-mixed-0003',1,10000,10000);assert.equal(a(mixed).sale.method,'mixed');
  assert.throws(()=>a(sale('product-sale-stock-0004',4,80000,0)));
  assert.equal(a({action:'management'}).products[0].stock,3);
  assert.throws(()=>a({action:'saveProduct',productId,name:'Champú',price:21000,stock:6,revision:1}));
  const owner=a({action:'saveOwner',name:'Ana',phone:'3001234567'}).ownerUid,pet=a({action:'savePet',ownerUid:owner,name:'Molly',size:'Mediano'}).petUid;
  const id=a({action:'recordService',requestId:'manual-service-000012',petUid:pet,service:'Baño',price:50000}).id;
  const combined={...sale('combined-sale-0000001',2,40000,50000),action:'checkout',id};
  const result=a(combined).sale;assert.equal(result.total,90000);assert.equal(result.serviceTotal,50000);assert.equal(result.items.length,1);assert.equal(result.items[0].quantity,2);
  assert.equal(a(combined).sale.id,result.id);assert.equal(a({action:'management'}).products[0].stock,1);
  p=createPet({dir,now});assert.equal(a(cash).sale.id,first.id);assert.equal(a(combined).sale.id,result.id);
  const state=a({action:'management'});assert.equal(state.current.total,150000);assert.equal(state.current.cash,70000);assert.equal(state.current.transfer,80000);assert.equal(state.current.expectedCash,80000);assert.equal(state.dueCount,0);
  assert.equal(a({action:'closeCash',shiftId:sh.id,counted:80000}).shift.difference,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET quiet refresh and client-approved staff rescheduling',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-proposal-'));const at=instant('2026-12-15','08:00'),jid='573001234567@s.whatsapp.net',other='573001234568@s.whatsapp.net';let n=0;const sent=[];
 try{
  createPet({dir,now:()=>at});const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));db.settings.enabled=true;
  const id='PET-AAAAAAAA',start=instant('2026-12-16','10:00');
  db.appointments[id]={id,jid,date:'2026-12-16',start,end:start+90*60000,status:'confirmed',price:50000,minutes:90,owner:'Ana',pet:'Molly',service:'Baño',created:at,updated:at};fs.writeFileSync(file,JSON.stringify(db));
  const p=createPet({dir,now:()=>at,sendMessage:async(_,j,t)=>sent.push({j,t})});
  const list=()=>p.admin({action:'list',date:'2026-12-16'});
  const before=list();assert.equal(before.confirmedByDate['2026-12-16'],1);
  assert.deepEqual(p.admin({action:'list',date:'2026-12-16',revision:before.revision}),{unchanged:true,revision:before.revision});
  assert.ok(!p.admin({action:'rescheduleSlots',id,date:'2026-12-16'}).slots.includes('10:00'));
  const base={action:'proposeReschedule',id,date:'2026-12-17',hour:'11:00',expectedStart:start,reason:'Mantenimiento'};
  assert.throws(()=>p.admin({...base,reason:''}));assert.throws(()=>p.admin({...base,date:'2026-12-16',hour:'10:00'}));
  let proposal=p.admin(base).appointment.rebookProposal;assert.equal(p.admin(base).appointment.rebookProposal.id,proposal.id);
  assert.ok(!p.available('2026-12-17',90).includes('11:00'));
  assert.equal(list().appointments[0].start,start);assert.notEqual(list().revision,before.revision);assert.equal(list().confirmedByDate['2026-12-17'],undefined);
  await p.tick({});assert.ok(sent.some(x=>x.j===jid&&x.t.includes('Mantenimiento')));
  const send=(t,j=jid)=>p.handle({key:{remoteJid:j,id:String(++n)},message:{}},{},t);
  await send('ACEPTAR CAMBIO '+proposal.id,other);assert.equal(list().appointments[0].start,start);
  await send('RECHAZAR CAMBIO '+proposal.id);assert.equal(list().appointments[0].start,start);assert.ok(p.available('2026-12-17',90).includes('11:00'));
  proposal=p.admin(base).appointment.rebookProposal;await send('ACEPTAR CAMBIO '+proposal.id);
  assert.equal(list().appointments.length,0);const moved=p.list('2026-12-17').appointments[0];assert.equal(moved.id,id);assert.equal(moved.reschedules[0].reason,'Mantenimiento');
  assert.deepEqual(p.list('2026-12-17').confirmedByDate,{'2026-12-17':1});
  await send('REAGENDAR');await send('2026-12-17');assert.ok(!sent.at(-1).t.split('\n')[1].split(' · ').includes('11:00'));
  await send('2026-12-18'); // currently hour stage; restart self-service explicitly
  await send('REAGENDAR');await send('2026-12-18');await send('10:00');await send('SI');
  assert.equal(p.list('2026-12-18').appointments[0].id,id);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET transfer evidence is private, durable, required by new cash clients and idempotent',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-proof-'));const now=()=>instant('2026-12-15','09:00');
 try{
  let p=createPet({dir,now}),a=b=>p.admin(b);
  const productId=a({action:'saveProduct',name:'Collar',price:25000,stock:3}).productId;
  const shiftId=a({action:'openCash',opening:10000}).current.id;
  const sale={action:'productSale',requestId:'proof-sale-000001',shiftId,items:[{id:productId,quantity:1,price:25000}],cash:5000,transfer:20000,transferConfirmed:true,proofRequired:true};
  assert.throws(()=>a(sale));assert.throws(()=>a({...sale,proof:'YWJjZA=='}));
  const proof=Buffer.from([255,216,255,217]).toString('base64');const saved=a({...sale,proof}).sale;
  assert.ok(saved.proofDigest);assert.equal(a({action:'saleProof',saleId:saved.id}).image,proof);
  assert.equal(a({...sale,proof}).sale.id,saved.id);assert.equal(a({action:'management'}).products[0].stock,2);
  assert.throws(()=>a({...sale,proof:Buffer.from([255,216,255,1,255,217]).toString('base64')}));
  p=createPet({dir,now});assert.equal(a({...sale,proof}).sale.id,saved.id);assert.equal(a({action:'saleProof',saleId:saved.id}).image,proof);
  assert.ok(!JSON.stringify(a({action:'management'})).includes(proof));assert.equal(a({action:'management'}).current.total,25000);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET rebooking 0.0.14 excludes original clock and all occupied intervals including proposals',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-blocked-slots-'));const at=instant('2026-12-15','08:00'),jid='573001234567@s.whatsapp.net';
 try{
  createPet({dir,now:()=>at});const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));db.settings.enabled=true;
  const row=(id,date,hour,status)=>({id,jid,date,start:instant(date,hour),end:instant(date,hour)+90*60000,minutes:90,status,price:50000,owner:'Ana',pet:'Molly',service:'Baño',created:at,updated:at,expiresAt:instant(date,hour)});
  const id='PET-AAAAAAAA',other='PET-BBBBBBBB';
  db.appointments[id]=row(id,'2026-12-16','12:00','confirmed');
  db.appointments[other]=row(other,'2026-12-16','09:00','confirmed');
  db.appointments['PET-CCCCCCCC']=row('PET-CCCCCCCC','2026-12-16','15:00','in_service');
  db.appointments['PET-DDDDDDDD']=row('PET-DDDDDDDD','2026-12-17','09:00','confirmed');
  fs.writeFileSync(file,JSON.stringify(db));
  const p=createPet({dir,now:()=>at}),get=date=>p.admin({action:'rescheduleSlots',id,date});
  const s=get('2026-12-16');assert.equal(s.availabilityVersion,2);assert.equal(s.originalHour,'12:00');
  for(const h of ['09:00','09:30','10:00','11:00','11:30','12:00','12:30','13:00','14:00','14:30','15:00','15:30','16:00'])assert.ok(!s.slots.includes(h),'Unexpected '+h);
  assert.ok(s.slots.includes('10:30'));assert.ok(s.slots.includes('13:30'));
  assert.ok(!get('2026-12-17').slots.includes('12:00'));
  const args={action:'proposeReschedule',id,date:'2026-12-16',expectedStart:s.expectedStart,reason:'Prueba'};
  assert.throws(()=>p.admin({...args,hour:'12:00'}));assert.throws(()=>p.admin({...args,hour:'11:30'}));assert.throws(()=>p.admin({...args,hour:'09:30'}));
  const b=p.admin({action:'rescheduleSlots',id:'PET-DDDDDDDD',date:'2026-12-17'});
  p.admin({action:'proposeReschedule',id:'PET-DDDDDDDD',date:'2026-12-17',hour:'14:00',expectedStart:b.expectedStart,reason:'Prueba'});
  for(const h of ['13:00','13:30','14:00','14:30','15:00'])assert.ok(!get('2026-12-17').slots.includes(h),'Pending proposal overlaps '+h);
  assert.equal(p.list('2026-12-16').appointments.find(x=>x.id===id).hour,'12:00');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET 0.0.15 manual agenda, atomic delivery, final photo and daily revenue across shifts',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-delivery-'));let at=instant('2026-12-15','08:00');
 try{
  let p=createPet({dir,now:()=>at}),a=b=>p.admin(b);
  const owner=a({action:'saveOwner',name:'Ana',phone:'3001234567'}).ownerUid;
  const pet=a({action:'savePet',ownerUid:owner,name:'Luna',species:'cat',breed:'Persa',size:'Mediana'}).petUid;
  const date='2026-12-15',svc='Baño y corte';
  assert.ok(a({action:'manualSlots',date,service:svc}).slots.includes('09:00'));
  const book={action:'manualAppointment',requestId:'manual-appointment-001',petUid:pet,service:svc,date,hour:'09:00',price:50000};
  const id=a(book).appointment.id;assert.equal(a(book).appointment.id,id);
  assert.equal(a({action:'list',date}).appointments[0].species,'cat');
  assert.throws(()=>a({...book,requestId:'manual-appointment-002',hour:'09:30'}));
  assert.ok(!a({action:'manualSlots',date,service:svc}).slots.includes('09:30'));
  assert.ok(a({action:'manualSlots',date:'2026-12-16',service:svc}).slots.includes('09:00'));
  a({action:'state',id,status:'in_service'});a({action:'state',id,status:'completed'});
  assert.throws(()=>a({action:'state',id,status:'delivered'}));
  const productId=a({action:'saveProduct',name:'Collar',price:20000,stock:5}).productId;
  const shiftId=a({action:'openCash',opening:10000}).current.id;
  const photo=Buffer.from([255,216,255,1,255,217]).toString('base64'),proof=Buffer.from([255,216,255,2,255,217]).toString('base64');
  const pay={action:'checkout',id,requestId:'delivery-payment-001',shiftId,items:[{id:productId,quantity:1,price:20000}],cash:30000,transfer:40000,transferConfirmed:true,proofRequired:true,proof,deliver:true};
  assert.throws(()=>a(pay));assert.equal(a({action:'management'}).current.total,0);
  assert.equal(p.list(date).appointments[0].status,'completed');
  const sale=a({...pay,deliveryPhoto:photo}).sale;
  assert.equal(p.list(date).appointments[0].status,'delivered');
  assert.equal(a({action:'petFinalPhoto',petUid:pet}).image,photo);
  assert.equal(a({...pay,deliveryPhoto:photo}).sale.id,sale.id);
  assert.equal(a({action:'management'}).products[0].stock,4);
  assert.equal(a({action:'petHistory',petUid:pet}).history[0].status,'delivered');
  a({action:'closeCash',shiftId,counted:40000});
  const next=a({action:'openCash',opening:0}).current.id;
  a({action:'productSale',requestId:'second-shift-sale-001',shiftId:next,items:[{id:productId,quantity:1,price:20000}],cash:20000,transfer:0});
  assert.deepEqual(a({action:'management'}).daily,{date,total:90000,cash:50000,transfer:40000,services:50000,products:40000,count:2});
  p=createPet({dir,now:()=>at});assert.equal(a({action:'petFinalPhoto',petUid:pet}).image,photo);assert.equal(a({...pay,deliveryPhoto:photo}).sale.id,sale.id);
  const legacy=a({action:'recordService',requestId:'legacy-paid-service-01',petUid:pet,service:'Baño',price:10000}).id;
  a({action:'checkout',id:legacy,cash:10000,transfer:0});
  assert.equal(a({action:'management'}).paidDue[0].id,legacy);
  assert.throws(()=>a({action:'finishDelivery',id:legacy}));
  a({action:'finishDelivery',id:legacy,deliveryPhoto:photo});a({action:'finishDelivery',id:legacy,deliveryPhoto:photo});
  assert.equal(a({action:'management'}).daily.total,100000);
  at=instant('2026-12-16','08:00');assert.equal(a({action:'management'}).daily.total,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('PET 0.0.15 Inbox manual handoff, deduplication and queued staff replies',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-inbox-'));const at=instant('2026-12-15','08:00'),jid='573001234567@s.whatsapp.net',sent=[];
 try{
  const p=createPet({dir,now:()=>at,sendMessage:async(_,j,t)=>sent.push({j,t})}),a=b=>p.admin(b);
  a({action:'enabled',enabled:true});
  const msg=(id,body)=>p.handle({key:{remoteJid:jid,id},message:{}},{},body);
  await msg('1','AGENDAR');const count=sent.length;
  await msg('1','AGENDAR');assert.equal(sent.length,count);
  assert.equal(a({action:'inbox'}).conversations[0].unread,1);
  a({action:'inboxMode',id:jid,manual:true});await msg('2','Necesito ayuda');assert.equal(sent.length,count);
  a({action:'inboxRead',id:jid});assert.equal(a({action:'inbox'}).conversations[0].unread,0);
  const reply={action:'inboxReply',id:jid,text:'Hola, te atiendo personalmente.',requestId:'manual-message-00001'};
  a(reply);a(reply);await p.tick({});await p.tick({});assert.equal(sent.filter(x=>x.t===reply.text).length,1);
  assert.ok(a({action:'inboxThread',id:jid}).messages.some(m=>m.direction==='out'&&m.text===reply.text));
  a({action:'inboxMode',id:jid,manual:false});await msg('3','AGENDAR');assert.ok(sent.length>count+1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET Termux hotfix: photo persistence never needs hard links; retry cannot duplicate a sale',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-no-hardlink-')),now=()=>instant('2026-12-15','09:00');
 const original=fs.linkSync;
 try{
  let p=createPet({dir,now}),a=b=>p.admin(b);
  const ownerUid=a({action:'saveOwner',name:'Ana',phone:'3001234567'}).ownerUid;
  const petUid=a({action:'savePet',ownerUid,name:'Luna',size:'Mediana'}).petUid;
  const id=a({action:'recordService',petUid,requestId:'termux-delivery-0001',service:'Baño',price:50000}).id;
  const shiftId=a({action:'openCash',opening:0}).current.id;
  const photo=Buffer.from([255,216,255,1,255,217]).toString('base64'),proof=Buffer.from([255,216,255,2,255,217]).toString('base64');
  const payment={action:'checkout',id,shiftId,cash:20000,transfer:30000,transferConfirmed:true,proofRequired:true,proof,deliver:true,deliveryPhoto:photo};
  fs.linkSync=()=>{const e=Error('hard link denied');e.code='EACCES';throw e;};
  const sale=a(payment).sale;assert.equal(a(payment).sale.id,sale.id);
  assert.equal(a({action:'management'}).daily.total,50000);
  assert.equal(a({action:'petFinalPhoto',petUid}).image,photo);
  assert.equal(a({action:'saleProof',saleId:sale.id}).image,proof);
  p=createPet({dir,now});assert.equal(a(payment).sale.id,sale.id);
  assert.equal(a({action:'list',date:'2026-12-15'}).appointments[0].status,'delivered');
  for(const sub of ['delivery-photos','payment-proofs'])assert.ok(fs.readdirSync(path.join(dir,sub)).every(f=>!f.startsWith('.tmp-')));
 }finally{fs.linkSync=original;fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET client pagination: newest first, ten per page, search across all clients',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-pagination-'));let at=instant('2026-12-15','08:00');
 try{
  const p=createPet({dir,now:()=>at}),a=b=>p.admin(b);
  for(let i=0;i<23;i++){at+=1000;const uid=a({action:'saveOwner',name:'Cliente '+i,phone:'300'+String(i).padStart(7,'0')}).ownerUid;a({action:'savePet',ownerUid:uid,name:'Mascota '+i,size:'Mediana'});}
  const page=offset=>a({action:'management',query:'',offset,limit:10});
  const one=page(0),two=page(10),three=page(20);
  assert.equal(one.ownerCount,23);assert.equal(one.owners.length,10);assert.equal(one.owners[0].name,'Cliente 22');assert.equal(two.owners[0].name,'Cliente 12');assert.equal(three.owners.length,3);assert.equal(three.hasMore,false);
  assert.equal(new Set([...one.owners,...two.owners,...three.owners].map(x=>x.uid)).size,23);
  const search=a({action:'management',query:'Mascota 22',offset:0,limit:10});assert.equal(search.ownerCount,1);assert.equal(search.owners[0].name,'Cliente 22');
  assert.equal(page(1000).offset,20);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET 0.0.17: price range by breed, FAQs, voice notes and personalized attention',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-bot-faq-'));const now=()=>instant('2026-12-15','08:00'),jid='573001234567@s.whatsapp.net',sent=[];let n=0;
 try{
  const p=createPet({dir,now,sendMessage:async(_,j,t)=>sent.push({j,t})}),a=b=>p.admin(b);
  a({action:'enabled',enabled:true});
  a({action:'setBotInfo',info:{address:'Calle de prueba 1',maps:'https://maps.google.com/?q=prueba',bath:'Baño, secado y cepillado',products:'Champú para mascotas',ranges:[{breed:'Cocker',service:'Baño',min:35000,max:50000}]}});
  a({action:'saveProduct',name:'Champú',price:20000,stock:2});
  const msg=(body,message={})=>p.handle({key:{remoteJid:jid,id:String(++n)},message},{},body);
  await msg('¿Qué cuesta un baño para un Cocker?');assert.match(sent.at(-1).t,/35\.000.*50\.000/);assert.match(sent.at(-1).t,/condición del pelo/);
  await msg('¿Dónde están ubicados?');assert.match(sent.at(-1).t,/Calle de prueba 1/);assert.match(sent.at(-1).t,/https:\/\/maps.google.com/);
  await msg('¿Qué incluye el baño?');assert.match(sent.at(-1).t,/secado y cepillado/);
  await msg('¿Cuánto demora el servicio?');assert.match(sent.at(-1).t,/1 y 2 horas/);
  await msg('¿Qué productos utilizan?');assert.match(sent.at(-1).t,/Champú para mascotas/);
  await msg('¿Puedo comprar un champú?');assert.match(sent.at(-1).t,/20\.000/);
  await msg('Tengo una consulta especial');assert.match(sent.at(-1).t,/atención personalizada/);assert.equal(a({action:'inbox'}).conversations[0].needsAttention,true);
  let count=sent.length;await msg('hola');assert.equal(sent.length,count+1);assert.match(sent.at(-1).t,/Un encargado te responderá/);await msg('hola otra vez');assert.equal(sent.length,count+1);
  a({action:'inboxMode',id:jid,manual:false});await msg('',{audioMessage:{}});assert.match(sent.at(-1).t,/encargado/);
  assert.match(a({action:'inboxThread',id:jid}).attentionReason,/Nota de voz/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('PET 0.0.17: group of three reserves 9:00–13:30; existing profile reuses identity',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-group-'));const now=()=>instant('2026-12-15','08:00'),jid='573001234567@s.whatsapp.net',sent=[];let n=0;
 try{
  const p=createPet({dir,now,downloadPhoto:async()=>Buffer.from([255,216,255,217]),sendMessage:async(_,j,t)=>sent.push(t)}),a=b=>p.admin(b);
  a({action:'enabled',enabled:true});
  const msg=(body,image=false)=>p.handle({key:{remoteJid:jid,id:String(++n)},message:image?{imageMessage:{}}:{}},{},body);
  await msg('AGENDAR');assert.match(sent.at(-1),/cuántas mascotas/);await msg('3');
  for(let i=0;i<3;i++){
   const form=(i===0?'Nombre del cliente: Ana\nTeléfono: 3001234567\n':'')+'Nombre de la mascota: Perro '+i+'\nRaza: Cocker\nEspecie: perro\nTamaño: mediano\nServicio: 1';
   await msg(form);assert.match(sent.at(-1),/foto actual/);await msg('',true);await msg('Sin problemas de piel');
  }
  await msg('HOY');await msg('09:00');await msg('SI');
  const rows=p.list('2026-12-15').appointments;
  assert.equal(rows.length,3);assert.equal(new Set(rows.map(x=>x.ownerUid)).size,1);assert.equal(new Set(rows.map(x=>x.groupId)).size,1);
  assert.ok(rows.every(x=>x.hour==='09:00'&&x.groupEnd===instant('2026-12-15','13:30')));
  assert.ok(!p.available('2026-12-15',90).includes('12:00'));assert.ok(p.available('2026-12-15',90).includes('13:30'));
  for(const row of rows){a({action:'quote',id:row.id,price:45000,minutes:90});await msg('ACEPTAR '+row.id);}
  assert.ok(p.list('2026-12-15').appointments.every(x=>x.status==='confirmed'));
  a({action:'state',id:rows[0].id,status:'in_service'});a({action:'state',id:rows[0].id,status:'completed'});
  await msg('¿Ya está listo mi perro?');assert.match(sent.at(-1),/Lista para recoger/);
  await msg('AGENDAR');await msg('1');assert.match(sent.at(-1),/selecciona una mascota registrada/);await msg('1');await msg('1');assert.match(sent.at(-1),/cupos/);await msg('MAÑANA');await msg('09:00');await msg('SI');
  const later=p.list('2026-12-16').appointments;assert.equal(later.length,1);assert.equal(later[0].ownerUid,rows[0].ownerUid);assert.ok(rows.some(x=>x.petUid===later[0].petUid));
  const thread=a({action:'inboxThread',id:jid});assert.equal(thread.pets.length,3);assert.equal(thread.owner.uid,rows[0].ownerUid);assert.ok(thread.session);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET 0.0.20: natural booking parser retains dates and individual hours without sharing PII',()=>{
 const {parseBooking,dateAnswer,hourAnswer,intentProjection}=require('./pet-booking');
 const today='2026-12-16',raw='Quiero agendar dos perritos para el 17 de diciembre uno a las 9 de la mañana y el otro a las 2 de la tarde';
 const p=parseBooking(raw,today);
 assert.equal(p.count,2);assert.equal(p.separate,true);
 assert.deepEqual(p.requests,[{date:'2026-12-17',hour:'09:00'},{date:'2026-12-17',hour:'14:00'}]);
 assert.equal(dateAnswer('17 de diciembre',today),'2026-12-17');
 assert.equal(hourAnswer('a las dos de la tarde'),'14:00');
 assert.equal(hourAnswer('a las 2'),'');
 assert.equal(parseBooking('Quiero agendar 8 perros para mañana',today).unsupported,true);
 assert.equal(parseBooking('No quiero agendar dos perros mañana',today),null);
 assert.equal(parseBooking('Quiero cancelar mi cita mañana a las 9 am',today),null);
 const projected=intentProjection('Puedo llevar a Luna 3001234567 el 17 de diciembre a las 9 am',today);
 assert.ok(projected);assert.ok(!/Luna|3001234567|17|diciembre|9/i.test(projected));
 assert.equal(intentProjection('Mi teléfono es 3001234567 para el 17 de diciembre a las 9 am',today),'');
});
test('PET 0.0.20: exact WhatsApp request survives restart, confirms only after intake, reserves separate slots',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-natural-split-'));const now=()=>instant('2026-12-16','08:00'),jid='573001234567@s.whatsapp.net',sent=[];let n=0;
 const make=()=>createPet({dir,now,testMode:true,downloadPhoto:async()=>Buffer.from([255,216,255,217]),sendMessage:async(_,j,t)=>sent.push(t)});
 try{
  let p=make();p.admin({action:'enabled',enabled:true});
  const msg=(body,image=false)=>p.handle({key:{remoteJid:jid,id:String(++n)},message:image?{imageMessage:{}}:{}},{},body);
  const raw='Quiero agendar dos perritos para el 17 de diciembre uno a las 9 de la mañana y el otro a las 2 de la tarde';
  // An existing empty count draft must not cause human handoff.
  await msg('Hola');await msg(raw);
  assert.match(sent.at(-1),/09:00/);assert.match(sent.at(-1),/14:00/);assert.match(sent.at(-1),/Mascota 1 de 2/);
  assert.equal(p.admin({action:'inbox'}).conversations[0].manual,false);
  assert.equal(p.list('2026-12-17').appointments.length,0);
  p=make();
  for(let i=0;i<2;i++){
   await msg((i===0?'Nombre del cliente: Ana\nTeléfono: 3001234567\n':'')+'Nombre de la mascota: Perro '+i+'\nRaza: Cocker\nEspecie: perro\nTamaño: mediano\nServicio: 1');
   await msg('',true);await msg('Sin problemas de piel');
  }
  assert.match(sent.at(-1),/Perro 0.*2026-12-17 09:00/);assert.match(sent.at(-1),/Perro 1.*2026-12-17 14:00/);
  assert.equal(p.list('2026-12-17').appointments.length,0);
  // A competing appointment invalidates the second requested slot. Neither
  // first nor second customer appointment may be committed partially.
  const otherOwner=p.admin({action:'saveOwner',name:'Otro',phone:'3009876543'}).ownerUid;
  const otherPet=p.admin({action:'savePet',ownerUid:otherOwner,name:'Otro perro',size:'Mediano'}).petUid;
  p.admin({action:'manualAppointment',requestId:'natural-conflict-0001',petUid:otherPet,service:'Baño',date:'2026-12-17',hour:'14:00',price:30000});
  await msg('SI');
  assert.match(sent.at(-1),/Algún horario cambió/);
  assert.equal(p.list('2026-12-17').appointments.length,1);
  await msg('16:00');assert.match(sent.at(-1),/Perro 1.*16:00/);
  await msg('SI');const rows=p.list('2026-12-17').appointments.filter(x=>x.owner==='Ana');
  assert.deepEqual(rows.map(x=>x.hour),['09:00','16:00']);assert.ok(rows.every(x=>x.status==='review'&&!x.groupId));
  assert.equal(new Set(rows.map(x=>x.ownerUid)).size,1);
  assert.ok(p.available('2026-12-17',90).includes('11:00'));
  assert.ok(!p.available('2026-12-17',90).includes('09:30'));
  assert.match(sent.at(-1),/Aún no es una cita confirmada/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('walk-in starts service, blocks overlap and retries idempotently',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-walkin-'));
 try{
 const p=createPet({dir,now:()=>instant('2026-12-16','09:15'),testMode:true});
 const ownerUid=p.admin({action:'saveOwner',name:'Ana',phone:'3001234567'}).ownerUid;
 const petUid=p.admin({action:'savePet',ownerUid,name:'Max',size:'Mediano'}).petUid;
 const req={action:'walkIn',requestId:'walkin-test-000001',petUid,service:'Baño',price:30000};
 const a=p.admin(req).appointment;assert.equal(a.status,'in_service');
 assert.equal(p.admin(req).appointment.id,a.id);
 assert.throws(()=>p.admin({...req,requestId:'walkin-test-000002'}),/capacidad/);
 assert.equal(p.list('2026-12-16').appointments.length,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET local-first routing, deduplication, outage and safe ambiguity',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-hybrid-turn-'));let calls=0,down=false;const sent=[],routes=[],jid='573001234567@s.whatsapp.net',other='573001234568@s.whatsapp.net';
 const ai={enabled:()=>true,planTurn:async()=>{calls++;return down?null:{intent:'DURATION',opening:'Con gusto.'}},noteRoute:(k,r)=>routes.push(r),classify:async()=>{throw Error('duplicate classifier')},composeReply:async()=>{throw Error('unnecessary composition')}};
 try{
  const p=createPet({dir,now:()=>instant('2026-12-15','08:00'),intelligence:ai,sendMessage:async(_,j,text)=>sent.push({j,text})});
  p.admin({action:'settings',settings:{...defaults,enabled:true}});
  const msg=(body,id,j=jid)=>p.handle({key:{remoteJid:j,id},message:{conversation:body}},{},body);
  await msg('AGENDAR','one');assert.equal(calls,0);assert.match(sent.at(-1).text,/cuántas mascotas/);
  await msg('AGENDAR','one');assert.equal(calls,0);assert.equal(routes.length,1);
  down=true;await msg('1','two');assert.equal(calls,0);assert.match(sent.at(-1).text,/Copia y pega/);
  const before=JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'))).drafts[jid];
  await msg('¿Cuánto cuesta el baño?','price');assert.equal(calls,0);assert.match(sent.at(-1).text,/depende del tamaño/);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'))).drafts[jid],before);
  await msg('¿Puedo dejar al peludo y luego volver?','ambiguous-outage',other);assert.equal(calls,1);assert.match(sent.at(-1).text,/consultar nuestros servicios/);
  down=false;await msg('¿Puedo dejar al peludo y luego volver?','ambiguous-ok',other);assert.equal(calls,2);assert.match(sent.at(-1).text,/1 y 2 horas/);
  assert.deepEqual(routes,['local','local','local','clarify','ai']);
  assert.equal(p.list('2026-12-15').appointments.length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET interruption regression: greeting, natural restart and cancellation cannot get trapped in intake',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-interrupt-'));const sent=[],jid='573001234567@s.whatsapp.net';let calls=0,n=0,down=false,intent='DURATION';
 const ai={enabled:()=>true,planTurn:async()=>{calls++;return down?null:{intent,opening:'Con gusto.'}}};
 try{
  const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),intelligence:ai,sendMessage:async(_,j,text)=>sent.push(text)});
  p.admin({action:'settings',settings:{...defaults,enabled:true}});
  const msg=body=>p.handle({key:{remoteJid:jid,id:String(++n)},message:{conversation:body}},{},body);
  const draft=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'))).drafts[jid];
  await msg('AGENDAR');await msg('1');assert.equal(draft().stage,'intake');
  const prior=draft();
  await msg('Hola buenas tardes');assert.match(sent.at(-1),/Hola.*solicitud de cita en curso/);assert.deepEqual(draft(),prior);
  await msg('Quisiera saber si puedo dejar al peludo y luego volver');assert.equal(calls,1);assert.match(sent.at(-1),/1 y 2 horas/);assert.deepEqual(draft(),prior);
  intent='CANCEL';await msg('Quisiera anular todo lo que comenzamos');assert.equal(calls,2);assert.match(sent.at(-1),/SALIR/);assert.deepEqual(draft(),prior);
  down=true;await msg('Necesito ayuda con el proceso');assert.equal(calls,3);assert.match(sent.at(-1),/aclarar|Qué necesitas hacer/);assert.deepEqual(draft(),prior);
  await msg('Quiero agendar nuevamente desde cero por favor');assert.equal(draft().stage,'count');assert.match(sent.at(-1),/cuántas mascotas/);
  await msg('2');assert.equal(draft().stage,'intake');
  await msg('Quiero cancelar la reserva');assert.equal(draft(),undefined);assert.match(sent.at(-1),/cerré tu solicitud/);
  await msg('AGENDAR');await msg('1');await msg('Cancelar');assert.equal(draft(),undefined);
  assert.equal(p.list('2026-12-17').appointments.length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('AI exclusive PET conversation resumes, understands breed count and repeats verified history',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-agent-'));const jid='573001234567@s.whatsapp.net',sent=[],contexts=[];let n=0,enabled=true,down=false;
 const ai={enabled:()=>enabled,agentTurn:async(k,raw,options)=>{contexts.push({raw,options});if(down)return null;const action=/^hola$/i.test(raw)?'GREETING':/agendar/i.test(raw)?'BOOK':/lo de siempre/i.test(raw)?'REPEAT_SERVICE':/continuar/i.test(raw)?'RESUME':/cancelar/i.test(raw)?'CANCEL':'DATA';return {action,message:action==='GREETING'?'¡Hola! ¿En qué puedo ayudarte?':'{{RESULT}}'};}};
 try{
  const now=()=>instant('2026-12-16','08:00');
  let p=createPet({dir,now});p.admin({action:'settings',settings:{...defaults,enabled:true}});
  const ownerUid=p.admin({action:'saveOwner',name:'Mateo',phone:'3001234567'}).ownerUid;
  const petUid=p.admin({action:'savePet',ownerUid,name:'Molly',size:'Mediano',breed:'Cocker',species:'dog'}).petUid;
  const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));db.owners[ownerUid].jid=jid;db.appointments['PET-AAAAAAAA']={id:'PET-AAAAAAAA',jid,petUid,ownerUid,pet:'Molly',service:'Baño y corte',status:'delivered',start:instant('2026-12-14','10:00'),end:instant('2026-12-14','11:30'),date:'2026-12-14',minutes:90};
  fs.writeFileSync(file,JSON.stringify(db));
  p=createPet({dir,now,intelligence:ai,agentOnly:true,sendMessage:async(_,j,text)=>sent.push(text)});
  const msg=(body,id=String(++n))=>p.handle({key:{remoteJid:jid,id},message:{conversation:body}},{},body);
  const draft=()=>JSON.parse(fs.readFileSync(file)).drafts[jid];
  await msg('Hola');assert.match(sent.at(-1),/Hola/);assert.equal(draft(),undefined);assert.equal(contexts.length,0);
  await msg('Quiero agendar para 1 cocker hoy a las 3 de la tarde, si hay agenda?');assert.equal(draft().count,1);assert.equal(draft().stage,'returnService');assert.equal(draft().plan.hour,'15:00');assert.match(sent.at(-1),/Molly/);
  await msg('Quiero continuar la solicitud');assert.match(sent.at(-1),/servicio.*Molly/);assert.equal(draft().stage,'returnService');
  await msg('Lo de siempre','repeat');assert.match(sent.at(-1),/último servicio realizado.*Baño y corte/);assert.match(sent.at(-1),/macho o hembra/);assert.equal(draft().stage,'returnSex');assert.equal(contexts.at(-1).options.context.previousService,true);
  await msg('Hembra');assert.match(sent.at(-1),/15:00/);assert.equal(draft().stage,'confirm');assert.equal(draft().members[0].sex,'F');
  await msg('Lo de siempre','repeat');assert.equal(contexts.length,4);
  assert.equal(p.list('2026-12-16').appointments.length,0);
  down=true;await msg('SI');assert.match(sent.at(-1),/no está disponible/);assert.equal(draft().stage,'confirm');
  down=false;await msg('Quiero cancelar esa solicitud en curso');assert.equal(draft(),undefined);assert.match(sent.at(-1),/cerré tu solicitud/);
  await msg('Quiero agendar para 1 cocker hoy a las 3 de la tarde');assert.equal(draft().petUid,petUid);
  await msg('No es para Molly es para otro perrito');assert.equal(draft().petUid,undefined);assert.equal(draft().pet,undefined);assert.equal(draft().species,'dog');assert.equal(draft().stage,'intake');assert.doesNotMatch(sent.at(-1),/Molly/);
  await msg('No osea, el servicio que quiero solicitar no es para Molly, es para un nuevo perrito de raza shitzu');assert.equal(draft().breed,'shitzu');assert.equal(draft().agentAwait,'pet');assert.doesNotMatch(sent.at(-1),/Molly/);
  await msg('Toby');assert.equal(draft().pet,'Toby');assert.equal(draft().breed,'shitzu');
  assert.equal(JSON.parse(fs.readFileSync(file)).pets[petUid].name,'Molly');
  await msg('Quiero cancelar esa solicitud en curso');assert.equal(draft(),undefined);
  enabled=false;await msg('Quiero agendar');assert.equal(draft(),undefined);assert.match(sent.at(-1),/no está disponible/);
  assert.equal(JSON.parse(fs.readFileSync(file)).appointments['PET-AAAAAAAA'].status,'delivered');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('PET deterministic conversation remembers the client, limits scope and prioritizes the active appointment',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-continuity-')),jid='573001234567@s.whatsapp.net',sent=[];
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let calls=0,n=0;
 const ai={enabled:()=>true,agentTurn:async()=>{calls++;return {action:'CHAT',message:'Respuesta del modelo.'};}};
 const make=()=>createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:ai,sendMessage:async(_,j,text)=>sent.push(text)});
 let p=make();p.admin({action:'settings',settings:{...defaults,enabled:true}});
 const send=(body,message={conversation:body})=>p.handle({key:{remoteJid:jid,id:String(++n)},message},{},body);
 await send('Hola buenas noches');assert.match(sent.at(-1),/¡Hola!/);assert.equal(calls,0);
 await send('¿Sabes cómo me llamo yo?');assert.match(sent.at(-1),/Cómo te gustaría/);assert.equal(calls,0);
 await send('Mateo por favor');assert.match(sent.at(-1),/Mucho gusto, Mateo/);assert.equal(calls,0);
 await send('¿Qué significa deslanado?');assert.match(sent.at(-1),/pelo muerto/i);assert.equal(calls,0);
 await send('¿Qué significa poesía?');assert.match(sent.at(-1),/citas, servicios, precios/);assert.equal(calls,0);
 await send('Explícame la fotosíntesis');assert.match(sent.at(-1),/citas, servicios, precios/);assert.equal(calls,0);
 p=make();await send('Hola');assert.match(sent.at(-1),/Hola, Mateo/);assert.equal(calls,0);
 const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file)),start=instant('2026-12-16','10:00');
 db.appointments['PET-ACTIVA1']={id:'PET-ACTIVA1',jid,date:'2026-12-16',start,end:start+90*60000,status:'in_service',pet:'Toby',service:'Baño y corte',minutes:90};
 fs.writeFileSync(file,JSON.stringify(db));p=make();
 await send('¿Cuánto falta para que mi mascota esté lista?');assert.match(sent.at(-1),/Toby.*Baño y corte.*En servicio/);assert.equal(calls,0);
 const before=JSON.parse(fs.readFileSync(file)).appointments;
 await send('',{locationMessage:{degreesLatitude:4.4389,degreesLongitude:-75.2322}});
 assert.match(sent.at(-1),/no la necesita.*no modificaré ningún registro/i);assert.deepEqual(JSON.parse(fs.readFileSync(file)).appointments,before);assert.equal(calls,0);
});

test('PET structured booking survives restart and corrections invalidate the reviewed slot',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-context-')),jid='573001234567@s.whatsapp.net',sent=[];
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const ai={enabled:()=>true,agentTurn:async()=>({action:'DATA',message:'{{RESULT}}'})};
 const make=()=>createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:ai,
  downloadPhoto:async()=>Buffer.from([255,216,255,217]),sendMessage:async(_,j,text)=>sent.push(text)});
 let p=make(),n=0;const file=path.join(dir,'agenda.json');
 const draft=()=>JSON.parse(fs.readFileSync(file)).drafts[jid];
 const msg=(body='',image=false,id=String(++n))=>p.handle({key:{remoteJid:jid,id},message:image?{imageMessage:{}}:{}},{},body);
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 await msg('Mi nombre es Mateo, mi perro se llama Toby, es un Shih Tzu macho pequeño y quiero baño y corte mañana a las 3 de la tarde');
 assert.equal(draft().stage,'intake');assert.equal(draft().agentAwait,'phone');assert.equal(draft().plan.hour,'15:00');
 assert.deepEqual([draft().owner,draft().pet,draft().species,draft().breed,draft().sex,draft().size,draft().service.name],
  ['Mateo','Toby','dog','Shih Tzu','M','Pequeño','Baño y corte']);
 p=make();
 await msg('3001234567');assert.equal(draft().stage,'photo');
 await msg('',true);await msg('Corte de tijera');assert.equal(draft().stage,'confirm');
 await msg('Es hembra, no macho; solo quiero baño, sin corte; mejor el viernes a las 4');
 assert.equal(draft().stage,'confirm');assert.equal(draft().date,'2026-12-18');
 assert.equal(draft().hour,'16:00');assert.match(sent.at(-1),/Toby · Baño/);
 assert.equal(p.list('2026-12-18').appointments.length,0);
 await msg('Me equivoqué de teléfono');assert.equal(draft().agentAwait,'phone');
 await msg('3012345678');assert.equal(draft().stage,'confirm');
 await msg('Quiero cambiar las observaciones del corte');assert.equal(draft().stage,'observations');
 await msg('Evitar orejas');assert.equal(draft().stage,'confirm');
 await msg('Sí',false,'booking-confirm');await msg('Sí',false,'booking-confirm');
 const [a]=p.list('2026-12-18').appointments;
 assert.match(a.appointmentCode,/^PET-20261218-1600-1700-[A-F0-9]{8}$/);
 assert.equal(a.phone,'573012345678');assert.equal(a.sex,'F');assert.equal(a.observations,'Evitar orejas');
 assert.equal(p.list('2026-12-18').appointments.length,1);
});

test('PET switching named pets discards the previous profile and its photo',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-switch-')),jid='573001234567@s.whatsapp.net';let n=0;
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:{enabled:()=>true,
  agentTurn:async()=>({action:'DATA',message:'{{RESULT}}'})},sendMessage:async()=>{}});
 p.admin({action:'enabled',enabled:true});
 const msg=body=>p.handle({key:{remoteJid:jid,id:String(++n)},message:{}},{},body);
 const state=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'))).drafts[jid];
 await msg('Mi nombre es Mateo, mi perro se llama Molly, es un Cocker hembra mediana y quiero baño mañana a las 3 de la tarde');
 await msg('No es para Molly, es para Toby');
 const d=state();assert.equal(d.pet,'Toby');assert.equal(d.owner,'Mateo');assert.equal(d.service.name,'Baño');assert.equal(d.plan.hour,'15:00');
 for(const field of ['petUid','breed','sex','size','photo'])assert.equal(d[field],undefined);
 await msg('Es un Shih Tzu macho pequeño');assert.equal(state().breed,'Shih Tzu');assert.equal(state().sex,'M');
});

test('PET cancellation and natural rebooking bind to the current owner, slot and confirmation',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-confirmations-')),jid='573001234567@s.whatsapp.net',other='573001234568@s.whatsapp.net';
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const sent=[];let n=0;
 const make=()=>createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,
  intelligence:{enabled:()=>true,agentTurn:async(_,raw)=>({action:/cambiar|reagendar/i.test(raw)?'REBOOK':/cancela/i.test(raw)?'CANCEL':'DATA',message:'{{RESULT}}'})},
  sendMessage:async(_,j,text)=>sent.push(text)});
 let p=make();p.admin({action:'enabled',enabled:true});
 const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));
 const inject=(id,pet,owner,date,hour)=>{const start=instant(date,hour);db.appointments[id]={id,jid:owner,pet,date,start,end:start+60*60000,minutes:60,status:'confirmed',service:'Baño'};};
 inject('PET-AAAAAAAA','Molly',jid,'2026-12-17','15:00');
 inject('PET-BBBBBBBB','Toby',jid,'2026-12-19','11:00');
 inject('PET-CCCCCCCC','Nina',other,'2026-12-17','11:00');
 fs.writeFileSync(file,JSON.stringify(db));p=make();
 const msg=(body,chat=jid,id=String(++n))=>p.handle({key:{remoteJid:chat,id},message:{}},{},body);
 const day=d=>p.list(d).appointments;
 const original=day('2026-12-17').find(a=>a.id==='PET-AAAAAAAA');
 await msg('CANCELAR '+original.appointmentCode,other);await msg('Sí',other);
 assert.equal(day('2026-12-17').find(a=>a.id===original.id).status,'confirmed');
 await msg('Cancela la cita de Molly');assert.match(sent.at(-1),/Confirmas cancelar.*Molly/);
 await msg('No');assert.equal(day('2026-12-17').find(a=>a.id===original.id).status,'confirmed');
 await msg('No puedo asistir mañana a las 3');assert.match(sent.at(-1),/Confirmas cancelar.*Molly/);
 p=make();await msg('Sí',jid,'cancel-confirm');await msg('Sí',jid,'cancel-confirm');
 assert.equal(day('2026-12-17').find(a=>a.id===original.id).status,'cancelled');
 await msg('Necesito cambiar la cita de Toby para el lunes a las 4 de la tarde');
 assert.match(sent.at(-1),/Confirmas el cambio.*2026-12-21/);assert.equal(day('2026-12-19').length,1);
 await msg('Sí');const [moved]=day('2026-12-21');assert.equal(moved.id,'PET-BBBBBBBB');
 assert.match(moved.appointmentCode,/^PET-20261221-1600-1700-BBBBBBBB$/);
 assert.match(sent.at(-1),new RegExp(moved.appointmentCode));
});

test('PET manual sex integration and configured capacity also apply to legacy records',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-capacity-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00')});
 p.admin({action:'settings',settings:{...defaults,minimumMinutes:60,capacity:2,blocks:[{date:'2026-12-17',start:'12:00',end:'13:00'}]}});
 const {ownerUid}=p.admin({action:'saveOwner',name:'Mateo',phone:'3001234567'});
 const a=p.admin({action:'savePet',ownerUid,name:'Molly',size:'Pequeño'}).petUid;
 const b=p.admin({action:'savePet',ownerUid,name:'Toby',size:'Grande',sex:'M'}).petUid;
 const base={action:'manualAppointment',service:'Baño',price:30000,date:'2026-12-17',hour:'10:00'};
 assert.throws(()=>p.admin({...base,petUid:a,sex:'X',requestId:'test-appt-invalid-sex'}),/Sexo/);
 assert.equal(p.admin({...base,petUid:a,sex:'F',requestId:'test-appt-manual-one'}).appointment.sex,'F');
 assert.ok(p.available(base.date,60).includes('10:00'));
 assert.equal(p.admin({...base,petUid:b,requestId:'test-appt-manual-two'}).appointment.sex,'M');
 assert.ok(!p.available(base.date,60).includes('10:00'));
 assert.ok(!p.available(base.date,60).includes('11:30'));
 assert.equal(p.admin({action:'petHistory',petUid:a}).pet.sex,'F');
});

test('PET authorized history and direct service repeat use the owner’s real records',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-history-')),jid='573001234567@s.whatsapp.net',other='573001234568@s.whatsapp.net';
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const sent=[];let n=0;
 const make=()=>createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,
  intelligence:{enabled:()=>true,agentTurn:async(_,raw)=>({action:/historial/i.test(raw)?'HISTORY':'REPEAT_SERVICE',message:'{{RESULT}}'})},
  sendMessage:async(_,j,text)=>sent.push(text)});
 let p=make();p.admin({action:'enabled',enabled:true});
 const {ownerUid}=p.admin({action:'saveOwner',name:'Mateo',phone:'3001234567'});
 const {petUid}=p.admin({action:'savePet',ownerUid,name:'Molly',breed:'Cocker',species:'dog',size:'Mediano',sex:'F'});
 const file=path.join(dir,'agenda.json');const db=JSON.parse(fs.readFileSync(file));db.owners[ownerUid].jid=jid;
 const start=instant('2026-12-15','09:00');
 db.appointments['PET-AAAAAAAA']={id:'PET-AAAAAAAA',jid,pet:'Molly',petUid,ownerUid,date:'2026-12-15',start,end:start+90*60000,minutes:90,service:'Baño y corte',status:'delivered'};
 db.appointments['PET-BBBBBBBB']={...db.appointments['PET-AAAAAAAA'],id:'PET-BBBBBBBB',jid:other,pet:'Nina',petUid:'other'};
 fs.writeFileSync(file,JSON.stringify(db));p=make();
 const msg=(body)=>p.handle({key:{remoteJid:jid,id:String(++n)},message:{}},{},body);
 await msg('Ver mi historial');assert.match(sent.at(-1),/Molly · Baño y corte/);assert.doesNotMatch(sent.at(-1),/Nina|BBBBBBBB/);
 await msg('Quiero repetir el último servicio');assert.match(sent.at(-1),/Molly: Baño y corte/);
 const draft=JSON.parse(fs.readFileSync(file)).drafts[jid];
 assert.equal(draft.members[0].petUid,petUid);assert.equal(draft.members[0].sex,'F');
 assert.equal(Object.keys(JSON.parse(fs.readFileSync(file)).appointments).length,2);
});

const nonConsentingPetTurns=[
 'No quiero cancelar','No canceles mi cita','No anules mi reserva','No deseo anular la cita',
 'No quiero cambiar la fecha','¿Puedo cancelar mi cita?','¿Podría anular mi turno?',
 'Si no puedo asistir, ¿qué debo hacer?','Estaba pensando en cancelar, pero mejor no',
 'Puedo cancelar mi cita','¿Cómo cambio la fecha?','¿Qué pasa si no puedo ir?',
 'No voy a cancelar','No quiero reagendar','No cambies mi cita','¿Me dices cómo reagendar?',
 'No deseo reiniciar','¿Puedo cambiar mi reserva?','Si quisiera cancelar mi cita',
 'Estaba pensando en cancelar'
];
function petLab(t,state,plan='CANCEL'){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-safety-lab-')),jid='573005553333@s.whatsapp.net',peer='573008886666@s.whatsapp.net';
 const date='2026-12-18',at=instant('2026-12-16','08:00'),start=instant(date,'10:00');
 let serial=0,calls=0;const sent=[];
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const provider={enabled:()=>true,agentTurn:async(_,raw)=>{
  calls++;
  if(state==='outage')return null;
  const action=raw==='Hola'?'GREETING':raw==='Continuar'?'RESUME':typeof plan==='function'?plan(raw):plan;
  return {action,message:action==='GREETING'?'Hola.':action==='CLARIFY'?'Cuéntame un poco más.':'{{RESULT}}'};
 }};
 const make=()=>createPet({dir,now:()=>at,intelligence:provider,agentOnly:true,sendMessage:async(_,j,text)=>{
  const id='out-'+sent.length;sent.push({j,text,id});return {key:{id}};
 }});
 let p=make();p.admin({action:'enabled',enabled:true});
 const file=path.join(dir,'agenda.json'),db=JSON.parse(fs.readFileSync(file));
 for(const [id,owner,pet] of [['PET-AAAAAAAA',jid,'Toby'],['PET-BBBBBBBB',peer,'Molly']]){
  db.appointments[id]={id,jid:owner,start,end:start+3600000,date,service:'Baño',status:'confirmed',pet,minutes:60};
 }
 if(state==='draft')db.drafts[jid]={stage:'intake',pet:'Toby',breed:'Shih Tzu',count:1,members:[],updated:at};
 if(state==='group')db.drafts[jid]={stage:'confirm',count:2,date:'2026-12-18',hour:'10:00',plan:{date:'2026-12-18',hour:'10:00'},members:[{pet:'Toby',service:defaults.services[0]},{pet:'Molly',service:defaults.services[1]}],updated:at};
 if(state==='manual')db.inbox[jid]={messages:[],unread:0,updated:at,manual:true};
 fs.writeFileSync(file,JSON.stringify(db));
 p=make();
 const send=(body,{id='in-'+ ++serial,replyTo,timestamp}={})=>p.handle({key:{remoteJid:jid,id},messageTimestamp:timestamp,
  message:replyTo?{extendedTextMessage:{text:body,contextInfo:{stanzaId:replyTo}}}:{conversation:body}},{},body);
 return {send,restart:()=>{p=make();},read:()=>JSON.parse(fs.readFileSync(file)),sent,jid,at,calls:()=>calls};
}
for(const state of ['appointment','pending cancellation','draft','manual','outage']){
 for(const phrase of nonConsentingPetTurns){
  test('PET lab · '+state+' · '+phrase,async t=>{
   const lab=petLab(t,state);
   if(state==='pending cancellation')await lab.send('Cancelar mi cita');
   const before=lab.read();
   await lab.send(phrase);
   const after=lab.read();
   assert.deepEqual(after.appointments,before.appointments);
   assert.deepEqual(after.drafts,before.drafts);
   if(state!=='pending cancellation')assert.equal(after.cancelChoices[lab.jid],undefined);
   if(state==='manual')assert.equal(lab.calls(),0);
   assert.doesNotMatch(lab.sent.at(-1)?.text||'',/cancelada correctamente/);
  });
 }
}
test('PET lab · atomic compound correction and negated facts',()=>{
 const {extractIntake}=require('./pet-intake'),parse=text=>extractIntake(text,defaults.services,'2026-12-16');
 assert.equal(parse('No es para Molly es para Toby').patch.pet,'Toby');
 assert.equal(parse('No es para Molly es para Toby').replacement,true);
 const data=parse('Mejor para Toby, es un Shih Tzu macho pequeño, solo baño y mañana a las 4');
 assert.deepEqual([data.patch.pet,data.patch.breed,data.patch.sex,data.patch.size,data.patch.service.name,data.schedule.date,data.ambiguousHour],
  ['Toby','Shih Tzu','M','Pequeño','Baño','2026-12-17',['04:00','16:00']]);
 assert.equal(parse('No quiero baño y corte, solamente baño').patch.service.name,'Baño');
 assert.equal(parse('No es macho, es hembra').patch.sex,'F');
 assert.equal(parse('No son dos perros, es uno').count,1);
 assert.deepEqual(parse('Es macho, es hembra, solo baño').patch,{});
 assert.deepEqual(parse('Es macho, es hembra, solo baño').invalid,['sexo']);
});
test('PET lab · restart, unrelated quoted confirmation, stale timestamp, replay and authorized cancellation',async t=>{
 const lab=petLab(t,'appointment');await lab.send('Cancela mi cita');
 const originalOffer=lab.sent.at(-1).id;lab.restart();
 await lab.send('Sí',{replyTo:'old-offer'});
 assert.equal(lab.read().appointments['PET-AAAAAAAA'].status,'confirmed');
 const renewedOffer=lab.sent.at(-1).id;assert.notEqual(renewedOffer,originalOffer);
 await lab.send('Sí',{replyTo:renewedOffer,timestamp:Math.floor(lab.at/1000)-5});
 assert.equal(lab.read().appointments['PET-AAAAAAAA'].status,'confirmed');
 await lab.send('Sí',{id:'valid',replyTo:lab.sent.at(-1).id});await lab.send('Sí',{id:'valid'});
 assert.equal(lab.read().appointments['PET-AAAAAAAA'].status,'cancelled');
 assert.equal(lab.read().appointments['PET-BBBBBBBB'].status,'confirmed');
});
for(const count of [20,30,50])test('PET lab · '+count+' turns with restart and read-only interruptions',async t=>{
 const lab=petLab(t,'draft');const before=lab.read().drafts[lab.jid];
 const start=performance.now();
 for(let i=0;i<count;i++){if(i===10)lab.restart();await lab.send(['Hola','Continuar','¿Puedo cancelar mi cita?'][i%3]);}
 assert.deepEqual(lab.read().drafts[lab.jid],before);
 assert.equal(lab.calls(),Math.floor((count+1)/3));
 assert.equal(Object.values(lab.read().appointments).length,2);
 t.diagnostic(JSON.stringify({turns:count,wallMs:Math.round(performance.now()-start),simulatedCalls:lab.calls()}));
});

test('PET group correction preserves schedule until target pet is selected',async t=>{
 const lab=petLab(t,'group','DATA');const before=lab.read().drafts[lab.jid];
 await lab.send('Mejor solo baño y mañana a las 4');
 const after=lab.read().drafts[lab.jid];
 assert.equal(after.stage,'correctionPet');
 assert.deepEqual(after.members,before.members);
 assert.deepEqual(after.plan,before.plan);
 assert.equal(after.date,before.date);assert.equal(after.hour,before.hour);
 assert.ok(after.pendingCorrection);
 lab.restart();assert.deepEqual(lab.read().drafts[lab.jid],after);
});

test('PET exact live conversation preserves Lucas, golden, species, count and tomorrow',async t=>{
 for(const action of ['DATA','BOOK','CLARIFY']){
  const lab=petLab(t,'appointment',raw=>raw.includes('agendar')?'BOOK':action);
  await lab.send('Hola');
  await lab.send('Quiero agendar una cita para mañana');
  assert.equal(lab.read().drafts[lab.jid].stage,'count');
  await lab.send('Quiero para un perro golden se llama Lucas');
  lab.restart();
  const draft=lab.read().drafts[lab.jid];
  assert.equal(draft.count,1);assert.equal(draft.pet,'Lucas');
  assert.equal(draft.breed,'golden');assert.equal(draft.species,'dog');
  assert.equal(draft.plan.date,'2026-12-17');assert.equal(draft.stage,'intake');
  assert.doesNotMatch(lab.sent.at(-1).text,/cuántas mascotas|1 al 6/i);
  assert.equal(Object.keys(lab.read().appointments).length,2);
  assert.equal(lab.calls(),2);
 }
});

test('PET serves current hours and available inventory and hands off during a provider outage',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-grounded-reads-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const now=()=>instant('2026-12-14','10:00');
 const sent=[];
 const pos=createPet({dir,now,agentOnly:true,
  intelligence:{enabled:()=>true,agentTurn:()=>assert.fail('No model is needed for an exact request')},
  sendMessage:async(_,jid,text)=>sent.push({jid,text})
 });
 pos.admin({action:'settings',settings:{...defaults,enabled:true,weekdays:[2,4],open:'10:30',close:'17:00'}});
 pos.admin({action:'saveProduct',name:'Cepillo',price:8000,stock:1});
 pos.admin({action:'saveProduct',name:'Collar',price:12000,stock:0});
 const fields={address:'',maps:'',bath:'',products:'',ranges:[]};
 pos.admin({action:'setBotInfo',info:{...fields,promotions:'Baño con descuento los jueves.',policies:'Reagendamiento sujeto a cupo.'}});
 pos.admin({action:'setBotInfo',info:fields});
 assert.throws(()=>pos.admin({action:'setBotInfo',info:{...fields,promotions:{}}}),/inválidas/);
 const first='10000000001@lid',second='10000000002@lid';
 let id=0;
 const ask=(jid,text)=>pos.handle({key:{remoteJid:jid,id:String(++id)},message:{conversation:text}},{},text);
 await ask(first,'¿A qué hora abren?');
 assert.match(sent.at(-1).text,/martes, jueves de 10:30 a 17:00/);
 await ask(second,'¿Qué productos venden?');
 assert.match(sent.at(-1).text,/Cepillo.*8[.,]000/);
 assert.doesNotMatch(sent.at(-1).text,/Collar/);
 await ask(first,'¿Hay cupo mañana para baño?');
 assert.match(sent.at(-1).text,/2026-12-15/);
 assert.match(sent.at(-1).text,/10:30/);
 await ask(second,'¿Hay cupo hoy para baño?');
 assert.match(sent.at(-1).text,/sin cupos/);
 await ask(first,'quiero hablar con una persona');
 assert.match(sent.at(-1).text,/encargado/);
 await ask(second,'¿Hay promociones?');
 assert.match(sent.at(-1).text,/Baño con descuento los jueves/);
 await ask(second,'Política de reservas');
 assert.match(sent.at(-1).text,/Reagendamiento sujeto a cupo/);
 assert.deepEqual(sent.map(row=>row.jid),[first,second,first,second,first,second,second]);
 const snapshot=JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'),'utf8'));
 assert.equal(snapshot.inbox[first].manual,true);
 assert.notEqual(snapshot.inbox[second].manual,true);
 assert.deepEqual(snapshot.appointments,{});
});


test('PET availability prioritizes explicit service without changing the existing draft',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-service-read-')),jid='573001234567@s.whatsapp.net',sent=[];
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const ai={enabled:()=>true,agentTurn:async()=>({action:'DATA',message:'{{RESULT}}'})};
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:ai,sendMessage:async(_,j,text)=>sent.push(text)});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 let n=0;
 const ask=body=>p.handle({key:{remoteJid:jid,id:String(++n)},message:{conversation:body}},{},body);
 const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'),'utf8'));
 await ask('Mi nombre es Mateo, mi perro se llama Toby, es un Shih Tzu macho pequeño y quiero baño mañana a las 3 de la tarde');
 assert.equal(read().drafts[jid].service.name,'Baño');
 await ask('¿Hay cupo mañana para corte de uñas?');
 assert.match(sent.at(-1),/Corte de uñas:/i);
 assert.doesNotMatch(sent.at(-1),/Baño:/i);
 assert.equal(read().drafts[jid].service.name,'Baño');
 await ask('¿Hay cupo mañana?');
 assert.match(sent.at(-1),/Baño:/i);
 assert.deepEqual(read().appointments,{});
});


test('PET wrapped voice and document enter manual Inbox without model or appointment',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-media-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const sent=[],p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:{enabled:()=>true,agentTurn:()=>assert.fail('unsupported media must not reach model')},sendMessage:async(_,jid,text)=>sent.push({jid,text})});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 for(const [i,key] of ['audioMessage','documentMessage'].entries()){
  const jid='57300123456'+i+'@s.whatsapp.net',m={key:{remoteJid:jid,id:'media-'+i},message:{ephemeralMessage:{message:{[key]:{}}}}};
  await p.handle(m,{},'');await p.handle(m,{},'');
  const db=JSON.parse(fs.readFileSync(path.join(dir,'agenda.json')));
  assert.equal(db.inbox[jid].manual,true);assert.equal(db.inbox[jid].needsAttention,true);
  assert.deepEqual(db.appointments,{});
 }
 assert.equal(sent.length,2);
});


test('PET explicit human request and staff reply preserve manual control during AI outage',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-manual-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const jid='573001234567@s.whatsapp.net',sent=[],p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:{enabled:()=>false},sendMessage:async(_,j,text)=>sent.push(text)});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 let n=0;const ask=body=>p.handle({key:{remoteJid:jid,id:String(++n)},message:{conversation:body}},{},body);
 await ask('ENCARGADO');assert.equal(p.admin({action:'inboxThread',id:jid}).manual,true);
 p.admin({action:'inboxMode',id:jid,manual:false});
 p.admin({action:'inboxReply',id:jid,text:'Te atiendo personalmente',requestId:'manual-reply-00001'});
 assert.equal(p.admin({action:'inboxThread',id:jid}).manual,true);
 const count=sent.length;await ask('Quiero agendar');assert.equal(sent.length,count);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'))).appointments,{});
});


test('PET published information survives restart and can be explicitly cleared',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-public-info-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const make=()=>createPet({dir,now:()=>instant('2026-12-16','08:00')});
 let p=make();const fields={address:'Centro',maps:'',bath:'Baño',products:'Champú',ranges:[]};
 p.admin({action:'setBotInfo',info:{...fields,promotions:'Oferta vigente',policies:'Consultar condiciones'}});
 p=make();assert.equal(p.admin({action:'botInfo'}).promotions,'Oferta vigente');
 assert.equal(p.admin({action:'botInfo'}).policies,'Consultar condiciones');
 p.admin({action:'setBotInfo',info:{...fields,promotions:'',policies:''}});
 assert.equal(p.admin({action:'botInfo'}).promotions,'');assert.equal(p.admin({action:'botInfo'}).policies,'');
});

test('PET live business agent uses real tools while private customer and pet data stay local',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-tools-')),jid='573001234567@s.whatsapp.net',sent=[],payloads=[];let calls=0;
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const intelligence={enabled:()=>true,autonomousEnabled:kind=>kind==='pet',agentTurn:()=>assert.fail('legacy planner must not own this turn'),
  autonomousTurn:async(kind,payload)=>{calls++;payloads.push(structuredClone(payload));
   if(!payload.results.length)return {tool:'update_draft',args:{owner:'MODEL-OWNER',phone:'9999999999',count:1,date:'2026-12-17',hour:'15:00',members:[{index:0,pet:'MODEL-PET',breed:'MODEL-BREED',observations:'MODEL-OBS',species:'dog',sex:'M',size:'Pequeño',service:'Baño'}]}};
   return {tool:'reply',args:{text:'Envíame una foto actual de tu mascota para continuar con la valoración.'}};
  },noteRoute(){},noteEvent(){}};
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence,sendMessage:async(_,j,text)=>{sent.push(text);return {key:{id:'out-'+sent.length}};}});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 const body='Nombre del cliente: PRIVATEOWNER\nTeléfono: 3001234567\nNombre de la mascota: PRIVATEPET\nRaza: Shih Tzu macho pequeño perro\nServicio: Baño\nObservaciones: sin alergias\nMañana a las 3 de la tarde';
 await p.handle({key:{remoteJid:jid,id:'live-private'},message:{conversation:body}},{},body);
 const db=JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'))),draft=db.drafts[jid];
 assert.equal(calls,2);assert.equal(draft.owner,'PRIVATEOWNER');assert.equal(draft.phone,'573001234567');assert.equal(draft.members[0].pet,'PRIVATEPET');
 assert.equal(draft.members[0].breed,'Shih Tzu');assert.equal(draft.members[0].observations,'sin alergias');assert.equal(draft.members[0].service.name,'Baño');assert.equal(draft.date,'2026-12-17');assert.equal(draft.hour,'15:00');
 const outbound=JSON.stringify(payloads);assert.doesNotMatch(outbound,/PRIVATEOWNER|PRIVATEPET|3001234567|MODEL-OWNER|MODEL-PET|MODEL-BREED|MODEL-OBS|9999999999/);
 assert.match(outbound,/Baño|hasOwner|hasPetName/);assert.match(sent.at(-1),/foto actual/i);
});

test('PET live business agent lets AI understand scope without a phrase vocabulary',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-scope-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));let calls=0,payload;const sent=[];
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence:{enabled:()=>true,autonomousEnabled:()=>true,autonomousTurn:async(k,p)=>{calls++;payload=p;return {tool:'reply',args:{text:'Solo puedo ayudarte con citas, servicios y productos de esta peluquería.'}};}},sendMessage:async(_,j,text)=>sent.push(text)});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 await p.handle({key:{remoteJid:'573001234567@s.whatsapp.net',id:'scope'},message:{conversation:'Explícame la fotosíntesis'}},{},'Explícame la fotosíntesis');
 assert.equal(calls,1);assert.match(payload.tools.reply,/exclusively within this pet business/i);assert.match(sent.at(-1),/citas|servicios|peluquería/i);assert.doesNotMatch(sent.at(-1),/transforma energía/i);
});

test('PET live AI chooses verified tools for unconstrained natural wording',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-natural-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const sent=[],seen=[];
 const intelligence={enabled:()=>true,autonomousEnabled:kind=>kind==='pet',agentTurn:()=>assert.fail('legacy planner must not run'),autonomousTurn:async(k,payload)=>{
  seen.push(structuredClone(payload));const text=payload.message.toLowerCase();
  if(payload.results.at(-1)?.tool==='service_price')return {tool:'reply',args:{text:'El valor depende del tamaño, el estado del pelo y la valoración de la mascota.'}};
  if(text.includes('más o menos'))return {tool:'service_price',args:{}};
  if(text.includes('mis turnos'))return {tool:'appointment_status',args:{}};
  if(text.includes('buenas noches'))return {tool:'reply',args:{text:'¡Buenas noches! 🐾 ¿Quieres agendar o consultar un servicio?'}};
  return {tool:'reply',args:{text:'Cuéntame qué necesitas para tu mascota.'}};
 },noteRoute(){},noteEvent(){}};
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence,sendMessage:async(_,j,text)=>{sent.push(text);return {key:{id:'pet-natural-'+sent.length}};}});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 const ask=async(id,text)=>p.handle({key:{remoteJid:'573001234567@s.whatsapp.net',id},message:{conversation:text}},{},text);
 await ask('natural-greeting','Hola, muy buenas noches por acá');assert.match(sent.at(-1),/Buenas noches/i);
 await ask('natural-price','Para un baño de mi peludito, ¿en cuánto queda más o menos?');assert.match(sent.at(-1),/precio depende|valoración/i);
 await ask('natural-status','Recuérdame por favor cómo van mis turnos pendientes');assert.match(sent.at(-1),/No tienes citas|cita/i);
 assert.equal(seen.length,4);assert.ok(seen.every(x=>x.tools.service_price&&x.tools.appointment_status&&x.tools.reply));
});

test('PET live AI phrases verified catalog data and cannot invent an availability time',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-grounded-info-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const sent=[];
 const intelligence={enabled:()=>true,autonomousEnabled:kind=>kind==='pet',autonomousTurn:async(k,payload)=>{
  const result=payload.results.at(-1);
  if(result?.tool==='product_catalog')return {tool:'reply',args:{text:'El catálogo tiene Cepillo suave por $ 8.000 COP. ¿Deseas consultar otro producto?'}};
  if(result?.tool==='availability')return {tool:'reply',args:{text:'Sí, tengo disponible el horario de las 18:00.'}};
  if(payload.message.toLowerCase().includes('productos'))return {tool:'product_catalog',args:{}};
  return {tool:'availability',args:{date:'2026-12-17',services:['Baño']}};
 },noteRoute(){},noteEvent(){}};
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence,sendMessage:async(_,j,text)=>{sent.push(text);return {key:{id:'grounded-'+sent.length}};}});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});p.admin({action:'saveProduct',name:'Cepillo suave',price:8000,stock:2});
 const jid='573001234567@s.whatsapp.net';let id=0;const ask=text=>p.handle({key:{remoteJid:jid,id:'grounded-'+ ++id},message:{conversation:text}},{},text);
 await ask('¿Qué productos tienen?');assert.match(sent.at(-1),/Cepillo suave.*8[.,]000/s);
 await ask('¿Qué horarios hay para baño mañana?');assert.match(sent.at(-1),/Disponibilidad verificada.*2026-12-17/s);assert.doesNotMatch(sent.at(-1),/18:00/);
});

test('PET live AI preserves the current pet and observations when a vague addition invents details',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-grounded-draft-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const sent=[];let phase='seed';
 const intelligence={enabled:()=>true,autonomousEnabled:kind=>kind==='pet',autonomousTurn:async(k,payload)=>{
  if(payload.results.length)return {tool:'reply',args:{text:phase==='seed'?'Envíame una foto actual para continuar.':'Dime los datos de la nueva mascota para poder agregarla sin inventarlos.'}};
  if(phase==='seed')return {tool:'update_draft',args:{count:1,date:'2026-12-17',hour:'15:00',members:[{index:0,species:'dog',sex:'M',size:'Pequeño',service:'Baño'}]}};
  return {tool:'update_draft',args:{count:2,members:[{index:1,species:'cat',sex:'F',size:'Pequeño',service:'Baño'}]}};
 },noteRoute(){},noteEvent(){}};
 const p=createPet({dir,now:()=>instant('2026-12-16','08:00'),agentOnly:true,intelligence,sendMessage:async(_,j,text)=>{sent.push(text);return {key:{id:'draft-'+sent.length}};}});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});const jid='573001234567@s.whatsapp.net';let id=0;const ask=text=>p.handle({key:{remoteJid:jid,id:'draft-'+ ++id},message:{conversation:text}},{},text);const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json')));
 const initial='Nombre del cliente: Mateo\nTeléfono: 3001234567\nNombre de la mascota: Toby\nRaza: Shih Tzu\nEs un perro macho pequeño\nServicio: Baño\nObservaciones: sin perfumes\nMañana a las 3 de la tarde';
 await ask(initial);const before=structuredClone(read().drafts[jid]);assert.equal(before.members[0].observations,'sin perfumes');
 phase='vague';await ask('Agrégame otra mascota');const after=read().drafts[jid];
 assert.deepEqual(after,before);assert.match(sent.at(-1),/datos de la nueva mascota|sin inventarlos/i);
});
