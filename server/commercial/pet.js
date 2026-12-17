'use strict';
// TARS Pet: single writer under the inherited runtime flock; no POS order or auth data mutation.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {atomic}=require('./recovery-store');
const manage=require('./pet-management');
const {createIntelligence,createTurnRouter,conversationSocket,agentSocket,validAgentPlan,prepareReply,mediaKind,commercialSpeech,currentConfirmation,UNAVAILABLE}=require('./intelligence');
const defaultIntelligence=createIntelligence();
const booking=require('./pet-booking');
const {extractIntake,sex:petSex}=require('./pet-intake');
const DAY=86400000,MIN=60000,ZONE='America/Bogota';
const defaults={enabled:false,open:'09:00',close:'18:00',weekdays:[1,2,3,4,5,6],step:30,lead:30,horizon:30,capacity:1,minimumMinutes:90,blocks:[],reminder:'09:00',services:[{name:'Baño',minutes:60},{name:'Baño y corte',minutes:90},{name:'Corte de uñas',minutes:30}]};
const timeRE=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dateRE=/^\d{4}-\d{2}-\d{2}$/;
const validDate=d=>typeof d==='string'&&dateRE.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const today=t=>new Date(t-5*3600000).toISOString().slice(0,10);
const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const instant=(d,h)=>Date.parse(d+'T'+h+':00-05:00');
const clock=t=>new Date(t-5*3600000).toISOString().slice(11,16);
const clean=(s,n)=>typeof s==='string'?s.trim().replace(/[\x00-\x1f\x7f]/g,' ').slice(0,n):'';
const active=a=>['review','quoted','confirmed','in_service'].includes(a.status);
const phoneRE=/^[1-9]\d{7,14}$/;
const jidRE=/^[0-9]{5,24}@(s\.whatsapp\.net|lid)$/;
const statusLabel={review:'Pendiente de valoración',quoted:'Esperando aceptación',confirmed:'Confirmada',in_service:'En servicio',completed:'Lista para recoger',delivered:'Entregada',cancelled:'Cancelada',expired:'Vencida'};
const validSettings=s=>s&&typeof s.enabled==='boolean'&&timeRE.test(s.open)&&timeRE.test(s.close)&&s.open<s.close&&Array.isArray(s.weekdays)&&s.weekdays.length>0&&new Set(s.weekdays).size===s.weekdays.length&&s.weekdays.every(d=>Number.isInteger(d)&&d>=0&&d<=6)&&Number.isInteger(s.step)&&s.step>=15&&s.step<=60&&Number.isInteger(s.lead)&&s.lead>=0&&s.lead<=180&&Number.isInteger(s.horizon)&&s.horizon>=1&&s.horizon<=90&&timeRE.test(s.reminder)&&Array.isArray(s.services)&&s.services.length>0&&s.services.length<=20&&s.services.every(x=>clean(x.name,60)===x.name&&x.name.length>=2&&Number.isInteger(x.minutes)&&x.minutes>=15&&x.minutes<=360);
const validCapacity=s=>(s.capacity===undefined||Number.isInteger(s.capacity)&&s.capacity>=1&&s.capacity<=20)
 &&(s.minimumMinutes===undefined||Number.isInteger(s.minimumMinutes)&&s.minimumMinutes>=15&&s.minimumMinutes<=360)
 &&(s.blocks===undefined||Array.isArray(s.blocks)&&s.blocks.length<=1000&&s.blocks.every(b=>b&&validDate(b.date)&&timeRE.test(b.start)&&timeRE.test(b.end)&&b.start<b.end));
function petReceipt(a,brand={},copy=false){
 const safe=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,' ').trim();
 const parts=[];const line=x=>parts.push(Buffer.from(safe(x)+'\n','ascii'));
 const wrap=x=>{let v=safe(x);while(v.length>41){let end=v.lastIndexOf(' ',41);if(end<1)end=41;line(v.slice(0,end));v=v.slice(end).trim();}if(v)line(v);};
 parts.push(Buffer.from([27,64,27,97,1,27,69,1]));wrap(brand.name||'TARS PET');parts.push(Buffer.from([27,69,0]));wrap(brand.address);if(/^\d{8,15}$/.test(brand.whatsapp||''))line('WhatsApp: '+brand.whatsapp);
 parts.push(Buffer.from([27,97,0]));line('-'.repeat(41));line((copy?'COPIA ':'')+'COMPROBANTE DE SERVICIO');wrap(a.id);line(a.date+' '+clock(a.start));wrap('Cliente: '+a.owner);wrap('Mascota: '+a.pet);wrap('Servicio: '+a.service);line('-'.repeat(41));
 parts.push(Buffer.from([27,69,1]));if(a.payment?.items?.length){line('Servicio $ '+Number(a.price).toLocaleString('es-CO'));for(const x of a.payment.items)wrap(x.quantity+' x '+x.name+' $ '+Number(x.total).toLocaleString('es-CO'));}line('TOTAL $ '+Number(a.payment?.total??a.price).toLocaleString('es-CO'));parts.push(Buffer.from([27,69,0]));if(a.payment){line('PAGADO');line('Efectivo $ '+a.payment.cash.toLocaleString('es-CO'));line('Transferencia $ '+a.payment.transfer.toLocaleString('es-CO'));}else line('Pago no registrado en TARS PET');line('Gracias por preferirnos');parts.push(Buffer.from([10,10,29,86,0]));return Buffer.concat(parts);
}
function createPet({dir,now=Date.now,downloadPhoto,sendMessage,businessProfile=()=>({}),printReceipt,testMode=false,intelligence=defaultIntelligence,agentOnly=false,autonomousLab=false}={}){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const file=path.join(dir,'agenda.json'),photos=path.join(dir,'photos'),proofs=path.join(dir,'payment-proofs');
 fs.mkdirSync(proofs,{recursive:true,mode:0o700});
 fs.mkdirSync(photos,{recursive:true,mode:0o700});
 let db;
 try{db=JSON.parse(fs.readFileSync(file,'utf8'));if(db.version!==1||(!validSettings(db.settings)||!validCapacity(db.settings))||!db.appointments||!db.drafts||!db.seen||!db.outbox)throw Error('Agenda inválida');}
 catch(e){if(e.code!=='ENOENT')throw e;db={version:1,settings:structuredClone(defaults),appointments:{},drafts:{},seen:{},outbox:{}};atomic(file,JSON.stringify(db));}
 db.autonomousSessions??={};
 db.owners??={};db.pets??={};db.acceptChoices??={};db.cancelChoices??={};db.rescheduleDrafts??={};db.priceCatalog??=[];db.inbox??={};db.staffOutbox??={};db.botInfo??={address:'',maps:'',bath:'',products:'',ranges:[]};db.cash??={shifts:{},sales:{},current:null};
 // A crash after sending to USB must never cause an automatic reprint.
 let interrupted=false;for(const a of Object.values(db.appointments))if(a.printStatus==='sending'){a.printStatus='uncertain';interrupted=true;}
 if(interrupted)atomic(file,JSON.stringify(db));
 function messages(){return db.messages??{welcome:'¡Hola! 🐾 Bienvenido a '+(businessProfile()?.name||'TARS Pet')+'.',closing:'Muchas gracias por preferirnos.'};}
 const diagnostic=event=>intelligence.noteEvent?.('pet',event);
 let broken=false,busyTick=false,chain=Promise.resolve();
 function save(){if(broken)throw Error('Persistencia no disponible');try{atomic(file,JSON.stringify(db));}catch(e){broken=true;throw e;}}
 function write(fn){if(broken)throw Error('Persistencia no disponible');const before=structuredClone(db);try{const result=fn();save();return result;}catch(e){db=before;throw e;}}
 function expire(){
  const at=now();let changed=false;
  for(const a of Object.values(db.appointments))if(['review','quoted'].includes(a.status)&&at>=Math.min(a.start,a.expiresAt)){a.status='expired';a.updated=at;changed=true;}
  for(const [jid,d] of Object.entries(db.drafts))if(at-d.updated>DAY){delete db.drafts[jid];changed=true;}
  for(const [jid,d] of Object.entries(db.rescheduleDrafts))if(at-d.at>DAY){delete db.rescheduleDrafts[jid];changed=true;}
  for(const a of Object.values(db.appointments))if(a.rebookProposal&&(a.status!=='confirmed'||a.start!==a.rebookProposal.fromStart||at>=a.rebookProposal.expiresAt)){delete a.rebookProposal;a.updated=at;changed=true;}
  if(changed)save();
 }
 function reservedMinutes(minutes){return Math.max(db.settings.minimumMinutes??90,minutes);}
 function hasCapacity(start,end,exclude='',keepOriginal=false){
  const date=today(start);
  if((db.settings.blocks||[]).some(b=>b.date===date&&start<instant(date,b.end)&&end>instant(date,b.start)))return false;
  const events=[],groups=new Set(),limit=db.settings.capacity??1;
  const add=(from,to)=>{if(from<end&&to>start)events.push([Math.max(start,from),1],[Math.min(end,to),-1]);};
  for(const a of Object.values(db.appointments)){
   if(a.source==='counter')continue;
   if((a.id!==exclude||keepOriginal)&&(active(a)||['completed','delivered'].includes(a.status))&&(!a.groupId||!groups.has(a.groupId))){
    if(a.groupId)groups.add(a.groupId);
    add(a.start,Math.max(a.end,a.groupEnd??0,a.start+reservedMinutes(a.minutes||90)*MIN));
   }
   if(a.id!==exclude&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.fromStart===a.start&&a.rebookProposal.expiresAt>now()){
    add(a.rebookProposal.start,a.rebookProposal.start+reservedMinutes(a.minutes)*MIN);
   }
  }
  events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  let occupied=0;
  for(const [,delta] of events)if((occupied+=delta)>=limit)return false;
  return true;
 }
 function available(date,minutes,exclude='',ignoreLead=false,ownerJid='',keepOriginal=false){
  if(!validDate(date)||date<today(now())||date>shift(today(now()),db.settings.horizon)||!Number.isInteger(minutes)||minutes<15||minutes>2160)return [];
  if(!db.settings.weekdays.includes(new Date(date+'T00:00:00Z').getUTCDay()))return [];
  const first=instant(date,db.settings.open),last=instant(date,db.settings.close),out=[];
  const range=reservedMinutes(minutes)*MIN;
  for(let start=first;start+range<=last;start+=db.settings.step*MIN){
   if(start<now()+(ignoreLead?0:db.settings.lead)*MIN||!hasCapacity(start,start+range,exclude,keepOriginal))continue;
   out.push(clock(start));
  }
  return out;
 }
 function serviceAt(i){return db.settings.services[i];}
 function members(d){return d.members||[d];}
 function bookingMinutes(d){return members(d).reduce((n,x)=>n+reservedMinutes((x.service||serviceAt(x.serviceIndex))?.minutes||90),0);}
 function durationFor(x){return reservedMinutes(x.service?.minutes||90);}
 function splitSlots(d,index,date){
  const x=members(d)[index];if(!x)return [];
  const duration=durationFor(x);
  return available(date,duration).filter(hour=>{
   const start=instant(date,hour),end=start+duration*MIN;
   return !d.requests.some((p,i)=>i<index&&p.date===date&&timeRE.test(p.hour||'')&&start<instant(p.date,p.hour)+durationFor(members(d)[i])*MIN&&end>instant(p.date,p.hour));
  });
 }
 function splitValid(d){
  return Array.isArray(d.requests)&&d.requests.length===members(d).length&&d.requests.every((p,i)=>splitSlots(d,i,p.date).includes(p.hour));
 }
 function bookingSummary(d){
  const rows=members(d);
  const prices=rows.map(x=>db.priceCatalog.find(p=>manage.norm(p.breed)===manage.norm(x.breed)&&p.service===x.service.name)?.price);
  const price=prices.every(Number.isSafeInteger)?'Precio de referencia: $'+prices.reduce((a,b)=>a+b,0)+' COP, sujeto a valoración.':'Precio pendiente de valoración.';
  return 'Revisa la solicitud:\n'+(d.separate?rows.map((x,i)=>x.pet+' · '+x.service.name+' · '+d.requests[i].date+' '+d.requests[i].hour+' · '+durationFor(x)+' min').join('\n'):rows.map(x=>x.pet+' · '+x.service.name).join('\n')+'\n'+d.date+' '+d.hour+' · tiempo reservado '+bookingMinutes(d)+' minutos')+'\n'+price+' '+prompt.confirm;
 }
 function create(d,jid){
  expire();const group=members(d),duration=bookingMinutes(d);
  if(!group.length||group.length>6||(d.separate?!splitValid(d):!d.date||!available(d.date,duration,'',false,jid).includes(d.hour)))throw Error('Turno ya ocupado');
  for(const x of group)if(!x.service||!db.settings.services.some(s=>s.name===x.service.name&&s.minutes===x.service.minutes)||!x.owner||!phoneRE.test(x.phone)||!x.pet||!x.size||(!x.photo&&!x.petUid))throw Error('Datos incompletos');
  const groupId=!d.separate&&group.length>1?crypto.randomUUID():null,created=[];
  write(()=>{
   let owner=Object.values(db.owners).find(x=>x.jid===jid);
   if(!owner&&jid.endsWith('@s.whatsapp.net')&&manage.phone(group[0].phone)===jid.split('@')[0]){const matches=Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===manage.phone(group[0].phone));if(matches.length===1){owner=matches[0];owner.jid=jid;}}
   if(!owner){owner={uid:'CLI-'+crypto.randomUUID(),jid,name:group[0].owner,phone:group[0].phone,created:now()};db.owners[owner.uid]=owner;}
   const used=new Set();
   for(const [index,x] of group.entries()){
    const date=d.separate?d.requests[index].date:d.date,hour=d.separate?d.requests[index].hour:d.hour,start=instant(date,hour);
    const svc=x.service,id=newAppointmentId();
    let pet=x.petUid?db.pets[x.petUid]:null;
    if(x.petUid&&(!pet||pet.ownerUid!==owner.uid))throw Error('Mascota no pertenece al cliente');
    if(!pet){const matches=Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&manage.norm(p.name)===manage.norm(x.pet)&&manage.norm(p.breed)===manage.norm(x.breed));if(matches.length===1)pet=matches[0];}
    if(!pet)pet={uid:'PET-'+crypto.randomUUID(),ownerUid:owner.uid,name:x.pet,size:x.size,temperament:'unclassified',notes:'',lastVisit:null,created:now()};
    if(used.has(pet.uid))throw Error('Mascota repetida');used.add(pet.uid);
    pet.size=x.size;pet.breed=x.breed||pet.breed||'';pet.species=x.species||pet.species||'unknown';pet.sex=petSex(x.sex)||petSex(pet.sex)||'unknown';db.pets[pet.uid]=pet;
    const referencePrice=db.priceCatalog.find(z=>manage.norm(z.breed)===manage.norm(x.breed)&&z.service===svc.name)?.price??null;
    const row={id,jid,referencePrice,owner:x.owner,phone:x.phone,pet:pet.name,breed:pet.breed,size:pet.size,species:pet.species,sex:pet.sex,ownerUid:owner.uid,petUid:pet.uid,service:svc.name,observations:x.observations||'Cliente recurrente: confirmar condiciones actuales antes de valorar.',photo:x.photo||null,date,start,end:start+svc.minutes*MIN,minutes:svc.minutes,status:'review',price:null,created:now(),updated:now(),expiresAt:Math.min(start,now()+DAY),reminderState:'pending'};
    if(groupId){row.groupId=groupId;row.groupCount=group.length;row.groupEnd=start+duration*MIN;}
    db.appointments[id]=row;created.push(row);
   }
   delete db.drafts[jid];
  });return created;
 }
 function queue(a,type,body){
  const id=a.id+':'+type;
  if(!db.outbox[id])db.outbox[id]={id,appointment:a.id,jid:a.jid,type,body,state:'queued',created:now()};
 }
 // Shared quote acceptance operation: identical availability and state rules for both entry points.
 function acceptQuote(a,jid){
  if(!a||a.jid!==jid||a.status!=='quoted'||a.start<=now())throw Error('La cotización no está disponible.');
  if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))throw Error('El turno ya no está disponible.');
  write(()=>{a.status='confirmed';a.updated=now();delete db.acceptChoices[jid];});
  return a;
 }
 function cancel(a){if(!['review','quoted','confirmed'].includes(a.status)||a.start<=now())throw Error('No se puede cancelar por este medio; contacta a la peluquería');a.status='cancelled';delete a.rebookProposal;a.updated=now();}
 function newAppointmentId(){
  let id;
  do{id='PET-'+crypto.randomBytes(4).toString('hex').toUpperCase();}while(db.appointments[id]);
  return id;
 }
 function appointmentCode(a){return 'PET-'+a.date.replace(/-/g,'')+'-'+clock(a.start).replace(':','')+'-'+clock(a.end).replace(':','')+'-'+a.id.slice(4);}
 function publicRow(a){const {jid,photo,...rest}=a;return {...rest,appointmentCode:appointmentCode(a),species:a.species||db.pets[a.petUid]?.species||'unknown',sex:petSex(a.sex)||petSex(db.pets[a.petUid]?.sex)||'unknown',hasWhatsApp:jidRE.test(jid||''),payment:db.cash.sales[a.id]??null,hasPhoto:!!photo,hour:clock(a.start),endHour:clock(a.end),label:statusLabel[a.status]||a.status,notifications:Object.values(db.outbox).filter(o=>o.appointment===a.id).map(o=>({type:o.type,state:o.state}))};}
 function list(date,filter='all'){
  expire();if(!validDate(date))throw Error('Fecha inválida');
  const rows=Object.values(db.appointments).filter(a=>a.date===date).sort((a,b)=>a.start-b.start),counts={};
  for(const a of rows)counts[a.status]=(counts[a.status]||0)+1;
  const appointments=rows.filter(a=>filter==='all'||a.status===filter).map(publicRow);
  const all=Object.values(db.appointments).sort((a,b)=>a.start-b.start);
  const pending=all.filter(a=>['review','quoted'].includes(a.status));
  const processing=all.filter(a=>a.status==='in_service');
  const confirmed=all.filter(a=>a.status==='confirmed');
  const confirmedByDate={};for(const a of confirmed)if(a.date.slice(0,7)===date.slice(0,7))confirmedByDate[a.date]=(confirmedByDate[a.date]||0)+1;
  const summary={confirmed:all.filter(a=>a.status==='confirmed').length,requests:pending.length,in_service:processing.length,completed:counts.completed||0};
  return {date,today:today(now()),timezone:ZONE,counts,total:rows.length,summary,attentionCount:Object.values(db.inbox).filter(c=>c.needsAttention===true).length,appointments,pendingAppointments:pending.map(publicRow),confirmedByDate,confirmedAppointments:confirmed.map(publicRow),inServiceAppointments:processing.map(publicRow),settings:structuredClone(db.settings)};
 }
 // Keep the original interval occupied until the move commits; exclude only this appointment's own proposal.
 function rebookSlots(a,date){if(a.groupId)return [];return available(date,a.minutes,a.id,false,'',true).filter(h=>h!==clock(a.start));}
 function reschedule(a,date,hour,expectedStart,notify=true,reason='',source='customer'){
  if(!a||a.groupId||a.status!=='confirmed'||a.start<=now()||a.start!==expectedStart)throw Error('La cita cambió o ya no admite reprogramación.');
  if(!rebookSlots(a,date).includes(hour))throw Error('Horario no disponible o igual al anterior. El turno anterior se conserva.');
  const start=instant(date,hour);
  write(()=>{
   a.reschedules??=[];a.reschedules.push({fromDate:a.date,fromStart:a.start,toDate:date,toStart:start,at:now(),reason,source});
   delete a.rebookProposal;a.date=date;a.start=start;a.end=start+a.minutes*MIN;a.updated=now();
   for(const type of ['reminder','reminder2h']){
    const k=a.id+':'+type,o=db.outbox[k];
    if(o){delete db.outbox[k];db.outbox[k+':previous:'+a.reschedules.length]={...o,state:'superseded'};}
   }
   if(notify&&a.jid)queue(a,'reschedule:'+a.reschedules.length,'🐾 Tu cita de '+a.pet+' se reagendó para '+a.date+' a las '+clock(a.start)+'. Conservas tu reserva y valoración. Escribe MIS CITAS para consultar.');
  });return a;
 }
 function admin(body){
  if(manage.actions.has(body.action)){
   const value=manage.management(db,write,now,today,shift,publicRow,body,proofs,newAppointmentId);
   if(body.action!=='management')return value;
   const revision=crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
   return body.revision===revision?{unchanged:true,revision}:{...value,revision};
  }
  expire();
  if(body.action==='list'){
   const value=list(body.date||today(now()),body.filter||'all'),revision=crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
   return body.revision===revision?{unchanged:true,revision}:{...value,revision};
  }
  if(body.action==='manualSlots'){
   const svc=db.settings.services.find(s=>s.name===body.service);if(!svc)throw Error('Servicio no disponible');
   return {date:body.date,slots:available(body.date,svc.minutes,'',true),minutes:svc.minutes};
  }
  if(body.action==='walkIn'){
   const p=db.pets[body.petUid],o=p&&db.owners[p.ownerUid],svc=db.settings.services.find(s=>s.name===body.service);
   if(!p||!o||!svc||!Number.isSafeInteger(body.price)||body.price<0||body.price>10000000||!/^[A-Za-z0-9-]{16,80}$/.test(body.requestId||''))throw Error('Revisa mascota, servicio, precio y operación');
   const prior=Object.values(db.appointments).find(a=>a.manualRequest===body.requestId);
   if(prior){if(prior.source!=='walkin'||prior.petUid!==p.uid||prior.service!==svc.name||prior.price!==body.price)throw Error('Operación ya utilizada');return {message:'Atención ya registrada',appointment:publicRow(prior)};}
   const date=today(now()),start=Math.floor(now()/MIN)*MIN,end=start+reservedMinutes(svc.minutes)*MIN;
   if(!db.settings.weekdays.includes(new Date(date+'T00:00:00Z').getUTCDay())||start<instant(date,db.settings.open)||end>instant(date,db.settings.close))throw Error('Fuera del horario de atención');
   if(!hasCapacity(start,end))throw Error('No hay capacidad inmediata; agenda otro horario');
   const id=newAppointmentId(),sex=manage.profileSex(body.sex,p.sex);
   const a={id,manualRequest:body.requestId,source:'walkin',ownerUid:o.uid,petUid:p.uid,jid:o.jid||'',owner:o.name,phone:o.phone,pet:p.name,breed:p.breed,size:p.size,species:p.species||'unknown',sex,service:svc.name,minutes:svc.minutes,date,start,end:start+svc.minutes*MIN,price:body.price,estimatedPrice:body.price,priceFinal:false,status:'in_service',observations:clean(body.observations,500),created:now(),updated:now()};
   write(()=>{db.appointments[id]=a;p.sex=sex;});return {message:'Atención inmediata iniciada',appointment:publicRow(a)};
  }
  if(body.action==='manualAppointment'){
   const p=db.pets[body.petUid],o=p&&db.owners[p.ownerUid],svc=db.settings.services.find(s=>s.name===body.service);
   if(!p||!o||!svc||!Number.isSafeInteger(body.price)||body.price<0||body.price>10000000||! /^[A-Za-z0-9-]{16,80}$/.test(body.requestId||''))throw Error('Revisa mascota, servicio, precio y operación');
   const prior=Object.values(db.appointments).find(a=>a.manualRequest===body.requestId);
   if(prior){if(prior.petUid!==p.uid||prior.service!==svc.name||prior.date!==body.date||clock(prior.start)!==body.hour||prior.price!==body.price)throw Error('Operación ya utilizada');return {message:'Cita ya guardada',appointment:publicRow(prior)};}
   if(!available(body.date,svc.minutes,'',true).includes(body.hour))throw Error('El cupo ya no está disponible');
   const id=newAppointmentId(),start=instant(body.date,body.hour),sex=manage.profileSex(body.sex,p.sex);
   const a={id,manualRequest:body.requestId,source:'manual',ownerUid:o.uid,petUid:p.uid,jid:o.jid||'',owner:o.name,phone:o.phone,pet:p.name,breed:p.breed,size:p.size,species:p.species||'unknown',sex,service:svc.name,minutes:svc.minutes,date:body.date,start,end:start+svc.minutes*MIN,price:body.price,estimatedPrice:body.price,priceFinal:false,status:'confirmed',observations:clean(body.observations,500),created:now(),updated:now()};
   write(()=>{db.appointments[id]=a;p.sex=sex;});return {message:'Cita de mostrador confirmada',appointment:publicRow(a)};
  }
  if(body.action==='intelligenceStatus')return intelligence.status();
  if(body.action==='botInfo')return structuredClone(db.botInfo);
  if(body.action==='setBotInfo'){
   const v=body.info;if(!v||typeof v!=='object'||!Array.isArray(v.ranges)||v.ranges.length>100||![v.address,v.maps,v.bath,v.products].every(x=>typeof x==='string'&&x.length<=2000))throw Error('Información del bot inválida');
   if(v.maps){let u;try{u=new URL(v.maps);}catch{throw Error('Enlace de Google Maps inválido');}if(u.protocol!=='https:'||!['maps.google.com','www.google.com','google.com','maps.app.goo.gl','goo.gl'].includes(u.hostname)||u.username||u.password)throw Error('Usa un enlace HTTPS de Google Maps');}
   const ranges=v.ranges.map(x=>{if(!x||!clean(x.breed,100)||!Number.isSafeInteger(x.min)||!Number.isSafeInteger(x.max)||x.min<0||x.max<x.min||x.max>10000000||!db.settings.services.some(z=>z.name===x.service))throw Error('Revisa raza, servicio y rango');return {breed:clean(x.breed,100),service:x.service,min:x.min,max:x.max};});
   if(new Set(ranges.map(x=>manage.norm(x.breed)+'|'+x.service)).size!==ranges.length)throw Error('Rango duplicado');
   write(()=>{db.botInfo={address:clean(v.address,2000),maps:v.maps.trim(),bath:v.bath.trim(),products:v.products.trim(),ranges};});return {message:'Información del bot guardada'};
  }
  if(body.action==='inbox'){
   const q=manage.norm(body.query);
   const rows=Object.entries(db.inbox).map(([jid,c])=>{const owner=Object.values(db.owners).find(o=>o.jid===jid);const appointments=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).map(publicRow),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid).map(p=>p.name):[];return {id:jid,name:owner?.name||jid.split('@')[0],phone:owner?.phone||'',ownerUid:owner?.uid||'',needsAttention:c.needsAttention===true,attentionReason:c.attentionReason||'',updated:c.updated,unread:c.unread||0,manual:c.manual===true,stage:db.drafts[jid]?.stage||'',last:c.messages.at(-1)||null,appointments,pets};}).filter(c=>!q||manage.norm([c.id,c.ownerUid,c.name,c.phone,c.last?.text,...c.pets,...c.appointments.map(a=>a.pet)].join(' ')).includes(q)).sort((a,b)=>b.updated-a.updated);
   return {conversations:rows.slice(0,100)};
  }
  if(body.action==='inboxThread'){
   const c=db.inbox[body.id];if(!c)throw Error('Conversación no encontrada');
   const o=Object.values(db.owners).find(x=>x.jid===body.id),session=db.drafts[body.id]||c.lastSession;
   return {messages:c.messages,manual:c.manual===true,needsAttention:c.needsAttention===true,attentionReason:c.attentionReason||'',stage:session?.stage||'',session:session?{stage:session.stage,pet:session.pet||'',service:session.service?.name||'',date:session.date||'',hour:session.hour||'',observations:session.observations||'',count:session.count||1,updated:session.updated,members:(session.members||[]).map(p=>({pet:p.pet,breed:p.breed,service:p.service?.name||'',observations:p.observations||''}))}:null,owner:o?{uid:o.uid,name:o.name,phone:o.phone}:null,pets:o?Object.values(db.pets).filter(p=>p.ownerUid===o.uid):[],appointments:Object.values(db.appointments).filter(a=>a.jid===body.id).sort((a,b)=>b.updated-a.updated).slice(0,30).map(publicRow)};
  }
  if(body.action==='inboxRead'||body.action==='inboxMode'){
   const c=db.inbox[body.id];if(!c)throw Error('Conversación no encontrada');
   write(()=>{if(body.action==='inboxRead')c.unread=0;else{c.manual=body.manual===true;c.needsAttention=false;c.attentionReason='';}});return {message:'Conversación actualizada'};
  }
  if(body.action==='inboxReply'||body.action==='returnReminder'){
   let jid,text;
   if(body.action==='inboxReply'){jid=body.id;text=clean(body.text,1000);if(!db.inbox[jid]||!text)throw Error('Conversación o texto inválido');}
   else{const p=db.pets[body.petUid],o=p&&db.owners[p.ownerUid];jid=o?.jid;if(!p||!jidRE.test(jid||'')||!p.lastVisit)throw Error('La mascota necesita historial y WhatsApp vinculado');if(now()-p.lastVisit<(p.intervalDays??30)*DAY)throw Error('Todavía no cumple su frecuencia recomendada');if(Object.values(db.appointments).some(a=>a.petUid===p.uid&&active(a)&&a.start>now()))throw Error('Ya tiene una cita futura');if(!db.staffOutbox[body.requestId]&&p.lastReturnReminder&&now()-p.lastReturnReminder<7*DAY)throw Error('Ya se solicitó un recordatorio esta semana');text='Hola '+o.name+' 🐾. Ha pasado un tiempo desde el último servicio de '+p.name+'. Te recomendamos agendar de nuevo para mantener su cuidado. Si deseas un cupo, escribe AGENDAR.';}
   if(!jidRE.test(jid||''))throw Error('WhatsApp no vinculado');
   const request=body.requestId;if(! /^[A-Za-z0-9-]{16,80}$/.test(request||''))throw Error('Identificador requerido');
   const old=db.staffOutbox[request];if(old){if(old.jid!==jid||old.text!==text)throw Error('Operación ya utilizada');return {message:'Mensaje ya registrado',state:old.state};}
   write(()=>{db.staffOutbox[request]={jid,text,state:'queued',at:now()};if(body.action==='returnReminder')db.pets[body.petUid].lastReturnReminder=now();});return {message:'Mensaje en cola para WhatsApp'};
  }
  if(body.action==='messages')return {...messages()};
  if(body.action==='setMessages'){
   if(Object.keys(body).some(k=>!['action','welcome','closing'].includes(k))||![body.welcome,body.closing].every(v=>typeof v==='string'&&v.trim().length>=1&&v.length<=1000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)))throw Error('Mensajes inválidos (1–1000 caracteres)');
   write(()=>{db.messages={welcome:body.welcome.trim(),closing:body.closing.trim()};});return {message:'Mensajes guardados'};
  }
  if(body.action==='printerTest'){
   if(!testMode||typeof printReceipt!=='function')throw Error('Prueba de impresora no disponible');
   return Promise.resolve().then(()=>printReceipt(Buffer.concat([Buffer.from([27,64]),Buffer.from('TARS PET\nPRUEBA USB - SIN COBRO\n\n'),Buffer.from([29,86,0])]),{kind:'test'})).then(()=>({message:'Datos de prueba enviados. Comprueba el papel.'}));
  }
  if(body.action==='settings'){
   if(!validSettings(body.settings)||!validCapacity(body.settings))throw Error('Horarios o servicios inválidos');
   if(new Set(body.settings.services.map(s=>s.name.toLocaleLowerCase('es'))).size!==body.settings.services.length)throw Error('Los nombres de servicios no pueden repetirse');
   write(()=>{db.settings=structuredClone({...db.settings,...body.settings});});return {message:'Configuración guardada'};
  }
  if(body.action==='enabled'){
   if(typeof body.enabled!=='boolean')throw Error('Estado inválido');
   write(()=>{db.settings.enabled=body.enabled;});return {message:body.enabled?'Bot habilitado':'Bot pausado'};
  }
  if(body.action==='priceCatalog')return {entries:structuredClone(db.priceCatalog)};
  if(body.action==='setPriceCatalog'){
   const entries=body.entries;if(!Array.isArray(entries)||entries.length>2000||entries.some(x=>!x||typeof x.breed!=='string'||!clean(x.breed,100)||typeof x.service!=='string'||!db.settings.services.some(s=>s.name===x.service)||!Number.isSafeInteger(x.price)||x.price<0||x.price>10000000))throw Error('Catálogo inválido');
   const rows=entries.map(x=>({breed:clean(x.breed,100),service:x.service,price:x.price}));if(new Set(rows.map(x=>x.breed.toLocaleLowerCase('es')+'|'+x.service)).size!==rows.length)throw Error('Precio duplicado');
   write(()=>{db.priceCatalog=rows;});return {message:'Catálogo guardado'};
  }
  if(body.action==='owners')return {owners:Object.values(db.owners).map(({jid,...x})=>x)};
  if(body.action==='pets')return {pets:Object.values(db.pets).filter(x=>!body.ownerUid||x.ownerUid===body.ownerUid)};
  if(body.action==='petProfile'){
   const pet=db.pets[body.petUid];if(!pet)throw Error('Mascota no encontrada');
   if(!['unclassified','calm','nervous','aggressive'].includes(body.temperament)||typeof body.notes!=='string')throw Error('Clasificación inválida');
   write(()=>{pet.temperament=body.temperament;pet.notes=clean(body.notes,2000);});return {message:'Perfil actualizado'};
  }
  const a=db.appointments[body.id];if(!a)throw Error('Cita no encontrada');
  if(body.action==='print'){
   if(!['completed','delivered'].includes(a.status)||!Number.isSafeInteger(a.price)||a.price<0)throw Error('Solo servicios finalizados con precio acordado');
   if(testMode)return {message:'Impresión simulada; no se envió papel'};
   if(typeof printReceipt!=='function')throw Error('Impresora no configurada');
   if(a.printStatus==='sending'||(a.lastPrintAt&&now()-a.lastPrintAt<5000))throw Error('Impresión reciente o pendiente. Revisa el papel');
   const copy=['sent','uncertain'].includes(a.printStatus);
   if(copy&&body.confirmCopy!==true)throw Error('Confirma que deseas imprimir una copia tras revisar el papel');
   const ticket=petReceipt({...a,payment:db.cash.sales[a.id]},businessProfile(),copy);
   write(()=>{a.printStatus='sending';a.lastPrintAt=now();});
   return Promise.resolve().then(()=>printReceipt(ticket,{kind:copy?'copy':'pet',id:String(a.id)})).then(()=>{write(()=>{a.printStatus='sent';});return {message:'Comprobante enviado. Comprueba el papel'};},()=>{write(()=>{a.printStatus='uncertain';});throw Error('Impresión no confirmada; revisa el papel antes de repetir');});
  }
  if(body.action==='photo'){
   if(!/^[a-f0-9-]{36}\.jpg$/.test(a.photo))throw Error('Foto no disponible');
   return {image:fs.readFileSync(path.join(photos,a.photo)).toString('base64')};
  }
  if(body.action==='quote'){
   if(a.status!=='review'||!Number.isInteger(body.price)||body.price<0||body.price>10000000||!Number.isInteger(body.minutes)||body.minutes<15||body.minutes>360)throw Error('Revisa el precio y duración');
   if(a.groupId?body.minutes>Math.max(90,a.minutes):!available(a.date,body.minutes,a.id,true,a.jid).includes(clock(a.start)))throw Error('Duración incompatible con la disponibilidad');
   write(()=>{a.price=body.price;a.estimatedPrice=body.price;a.priceFinal=false;a.minutes=body.minutes;a.end=a.start+body.minutes*MIN;a.status='quoted';a.updated=now();queue(a,'quote','🐾 Propuesta de cita · '+a.pet+'\n'+a.service+' · '+a.date+' a las '+clock(a.start)+' ('+a.minutes+' min)\nValor estimado: $'+a.price+' COP. El precio puede variar al revisar personalmente el tamaño, estado del pelo, nudos y demás condiciones; la foto puede no reflejar el estado real. Te informaremos antes de realizar el servicio.\nResponde ACEPTAR para confirmar o MIS CITAS para consultar tus reservas.');});
   return {message:'Cotización registrada; pendiente de envío y aceptación'};
  }
  if(body.action==='rescheduleSlots'){
   if(a.status!=='confirmed'||a.start<=now()||!validDate(body.date))throw Error('Cita o fecha no disponible');
   return {date:body.date,slots:rebookSlots(a,body.date),expectedStart:a.start,originalDate:a.date,originalHour:clock(a.start),availabilityVersion:2};
  }
  if(body.action==='proposeReschedule'){
   if(a.status!=='confirmed'||!a.jid||a.start<=now()||a.start!==body.expectedStart)throw Error('La cita cambió o no admite propuesta por WhatsApp');
   const reason=clean(body.reason,500);if(!reason)throw Error('Indica el motivo del cambio');
   if(!rebookSlots(a,body.date).includes(body.hour))throw Error('Horario no disponible. Se conserva la cita original.');
   const start=instant(body.date,body.hour);
   if(a.rebookProposal&&a.rebookProposal.start===start&&a.rebookProposal.reason===reason)return {message:'Propuesta ya enviada o pendiente de envío',appointment:publicRow(a)};
   const id=crypto.randomBytes(4).toString('hex').toUpperCase(),expiresAt=Math.min(now()+DAY,a.start,start);
   write(()=>{a.rebookProposal={id,fromStart:a.start,date:body.date,start,hour:body.hour,reason,expiresAt,created:now()};a.updated=now();
    queue(a,'rebook-proposal:'+id,'🐾 Hola, necesitamos proponerte un cambio para la cita de '+a.pet+'.\nMotivo: '+reason+'\nCita actual: '+a.date+' '+clock(a.start)+'\nPropuesta: '+body.date+' '+body.hour+'\nTu reserva original sigue vigente. Responde ACEPTAR CAMBIO '+id+' para confirmar, RECHAZAR CAMBIO '+id+' para conservarla o CAMBIAR FECHA '+id+' para elegir otra fecha.');
   });return {message:'Propuesta registrada; esperando respuesta del cliente por WhatsApp',appointment:publicRow(a)};
  }
  if(body.action==='reschedule'){
   if(body.customerAgreed!==true)throw Error('Confirma que el cliente acepta el cambio');
   reschedule(a,body.date,body.hour,body.expectedStart,true,clean(body.reason,500),'staff-agreed');return {message:'Cita reagendada',appointment:publicRow(a)};
  }
  if(body.action==='finalPrice'){
   if(!['confirmed','in_service'].includes(a.status)||db.cash.sales[a.id]||body.customerAgreed!==true||!Number.isSafeInteger(body.price)||body.price<0||body.price>10000000)throw Error('Precio final inválido o sin aprobación del cliente');
   write(()=>{a.estimatedPrice??=a.price;a.price=body.price;a.priceFinal=true;a.priceAgreedAt=now();a.updated=now();});return {message:'Precio definitivo guardado con aprobación del cliente'};
  }
  if(body.action==='cancel'){write(()=>{cancel(a);queue(a,'cancel','Tu cita '+a.id+' fue cancelada por la peluquería. Escribe AGENDAR para solicitar otra.');});return {message:'Cita cancelada'};}
  if(body.action==='state'){
   const next={confirmed:'in_service',in_service:'completed'}[a.status];
   if(body.status!==next)throw Error('Transición no permitida');
   write(()=>{a.status=next;a.updated=now();if(next==='completed'){a.priceFinal=true;a.completedAt=now();if(db.pets[a.petUid])db.pets[a.petUid].lastVisit=now();queue(a,'ready','🐾 '+a.pet+' está listo para recoger. '+messages().closing);}});return {message:'Estado actualizado'};
  }
  throw Error('Acción no permitida');
 }
 function logMessage(jid,direction,text){
  if(!jidRE.test(jid||''))return;
  const c=db.inbox[jid]??={messages:[],unread:0,manual:false,updated:now()};
  c.messages.push({id:crypto.randomUUID(),direction,text:String(text??'').slice(0,2000),at:now()});
  c.messages=c.messages.slice(-60);c.updated=now();const d=db.drafts[jid];if(d)c.lastSession=structuredClone(d);if(direction==='in')c.unread=Math.min(999,c.unread+1);
  const ids=Object.keys(db.inbox);if(ids.length>500){ids.sort((a,b)=>db.inbox[b].updated-db.inbox[a].updated);for(const k of ids.slice(500))delete db.inbox[k];}
 }
 async function handoff(sock,jid,reason){write(()=>{const c=db.inbox[jid];c.needsAttention=true;c.attentionReason=reason;c.manual=true;});await send(sock,jid,'Un encargado te brindará atención personalizada. Por favor espera un momento 🐾.');}
 async function send(sock,jid,text){
  const prepared=await prepareReply(sock,jid,text);
  const result=await (sendMessage?sendMessage(prepared.socket,jid,prepared.text):prepared.socket.sendMessage(jid,{text:prepared.text}));
  write(()=>{
   logMessage(jid,'out',prepared.text);
   const d=db.drafts[jid],rd=db.rescheduleDrafts[jid],cancel=db.cancelChoices[jid];
   const target=cancel&&text.startsWith('¿Confirmas cancelar esta cita?')?cancel:
    rd?.stage==='confirm'&&text.includes('¿Confirmas el cambio')?rd:
    d?.stage==='confirm'&&text.includes('Revisa la solicitud:')?d:null;
   if(target){target.offerAt=now();target.offerId=result?.key?.id||null;}
  });
  return result;
 }
 function draft(jid){return db.drafts[jid];}
 const prompt={
  owner:'¿Cuál es tu nombre completo?',
  phone:'Indica tu número de contacto con prefijo internacional (ej. +57).',
  pet:'¿Cómo se llama tu mascota?',
  breed:'¿Cuál es la raza de tu mascota? Si es mestiza, indícalo.',
  size:'¿Qué tamaño tiene? Responde pequeño, mediano o grande; puedes incluir raza, peso y estado del pelo.',
  photo:'Envíame una foto actual de la mascota (como imagen de WhatsApp). La usaremos para valorar el servicio.',
  observations:'Describe el corte que deseas e indica expresamente si tiene nudos, problemas de piel, heridas, alergias u otras condiciones. Si no presenta problemas, indícalo.',
  date:'¿Para qué día quieres la cita? Hoy, mañana, pasado mañana o fecha AAAA-MM-DD.',
  hour:'¿A qué hora? Por ejemplo, 10 a. m., 3 de la tarde o 15:00.',
  confirm:'Responde SI para solicitar esta cita o NO para cambiar el horario.'
 };
 function services(){return '¿Qué servicio deseas?\n'+db.settings.services.map((s,i)=>(i+1)+'. '+s.name).join('\n')+'\nDime el número o el nombre del servicio.';}
 function dates(text){return booking.dateAnswer(text,today(now()));}
 function intakeForm(){return 'Copia y pega este formato en un solo mensaje y llena todos los datos:\n\nNombre del cliente:\nTeléfono:\nNombre de la mascota:\nRaza:\nEspecie (perro/gato):\nTamaño:\nServicio:\n\nServicios disponibles:\n'+db.settings.services.map((x,i)=>(i+1)+'. '+x.name).join('\n')+'\nTamaño: pequeño, mediano o grande.';}
 function parseIntake(body){
  const keys={'nombre del cliente':'owner','nombre completo':'owner','cliente':'owner','telefono':'phone','celular':'phone','nombre de la mascota':'pet','mascota':'pet','raza':'breed','especie':'species','especie (perro/gato)':'species','tamano':'size','servicio':'service'};
  const values={};for(const line of String(body||'').slice(0,3000).split(/\r?\n/)){const m=line.match(/^\s*([^:]{1,45}):\s*(.*?)\s*$/);if(!m)continue;const k=keys[manage.norm(m[1].replace(/\*/g,''))];if(k&&m[2])values[k]=m[2].replace(/^\*|\*$/g,'').trim();}
  const i=manage.serviceIndex(values.service||'',db.settings.services);
  const data={owner:clean(values.owner,100),phone:manage.phone(values.phone),pet:clean(values.pet,80),breed:clean(values.breed,100),species:/\b(gato|gata|felino)\b/.test(manage.norm(values.species))?'cat':/\b(perro|perra|canino)\b/.test(manage.norm(values.species))?'dog':'',size:clean(values.size,200),serviceIndex:i};
  const missing=[];if(data.owner.length<2)missing.push('Nombre del cliente');if(!phoneRE.test(data.phone))missing.push('Teléfono');if(!data.pet)missing.push('Nombre de la mascota');if(!data.breed)missing.push('Raza');if(!/\b(pequen[oa]|median[oa]|grande|mini|gigante)\b/.test(manage.norm(data.size)))missing.push('Tamaño (pequeño, mediano o grande)');if(!Number.isInteger(i)||!serviceAt(i))missing.push('Servicio');
  if(!missing.length)data.service={...serviceAt(i)};
  return {data,missing};
 }
 function dateOptions(d,exclude=''){
  const svc=d.members?.[0]?.service||d.service||serviceAt(d.serviceIndex);if(!svc)return 'Primero indica el servicio.';
  const first=today(now()),near=[],later=[];
  for(let i=0;i<=db.settings.horizon;i++){const date=shift(first,i),slots=exclude&&db.appointments[exclude]?rebookSlots(db.appointments[exclude],date):available(date,bookingMinutes(d));if(!slots.length)continue;const label=(i===0?'Hoy':i===1?'Mañana':i===2?'Pasado mañana':date)+' · '+date+' · '+slots.length+' horarios';if(i<3)near.push(label);else if(later.length<5)later.push(label);}
  if(near.length)return 'Tenemos cupos en los próximos tres días:\n'+near.join('\n')+'\n'+prompt.date;
  return later.length?'No tenemos cupos hoy, mañana ni pasado mañana. Las siguientes fechas disponibles son:\n'+later.join('\n')+'\nElige una fecha.':'No encontramos cupos dentro del calendario disponible. Comunícate con la peluquería para revisar alternativas.';
 }

 function lastService(jid,d){
  if(!d?.petUid)return null;
  const pet=db.pets[d.petUid],owner=pet&&db.owners[pet.ownerUid];if(!owner||owner.jid!==jid)return null;
  const last=Object.values(db.appointments).filter(a=>a.petUid===pet.uid&&a.ownerUid===owner.uid&&['completed','delivered'].includes(a.status)).sort((a,b)=>b.start-a.start)[0];
  if(!last)return null;
  const index=db.settings.services.findIndex(x=>manage.norm(x.name)===manage.norm(last.service));
  return {last,index};
 }
 function resumeText(d){
  if(!d)return 'Aún no tenemos una solicitud abierta. ¿Quieres agendar una cita o consultar nuestros servicios?';
  if(d.stage==='count')return '¿Para cuántas mascotas deseas una cita? Puedes contarme sus nombres y razas en el mismo mensaje.';
  if(['returnPet','petChoice'].includes(d.stage))return '¿Cuál de tus mascotas deseas atender?\n'+(d.petChoices||[]).map((id,i)=>(i+1)+'. '+(db.pets[id]?.name||'Mascota')).join('\n')+'\nTambién puedes registrar otra.';
  if(['returnService','service'].includes(d.stage))return '¿Qué servicio deseas'+(d.pet?' para '+d.pet:'')+'?\n'+db.settings.services.map(x=>x.name).join(' · ');
  if(d.stage==='returnSex')return intakeQuestion('sex');
  if(d.stage==='intake')return intakeQuestion(d.agentAwait||nextIntake(d))||prompt.photo;
  if(d.stage==='confirm')return bookingSummary(d);
  if(d.stage==='correctionPet')return 'Indica el nombre de la mascota: '+d.members.map(x=>x.pet).join(' · ');
  if(d.stage==='splitDate')return prompt.date;
  if(d.stage==='splitHour')return prompt.hour;
  return prompt[d.stage]||'Cuéntame qué dato deseas actualizar o consultar.';
 }
 const intakeFields=['owner','phone','pet','breed','species','sex','size','service'];
 function intakeQuestion(k){return ({owner:'¿Cuál es tu nombre completo?',phone:'¿Cuál es tu número de contacto?',pet:'¿Cómo se llama tu mascota?',breed:'¿De qué raza es?',species:'¿Es perro o gato?',sex:'¿Tu mascota es macho o hembra?',size:'¿Qué tamaño tiene: pequeño, mediano o grande?',service:'¿Qué servicio deseas? '+db.settings.services.map(s=>s.name).join(' · ')})[k];}
 function nextIntake(d){return intakeFields.find(k=>k==='sex'?!petSex(d.sex):k==='species'?!['dog','cat'].includes(d.species):!d[k]);}
 function collectIntake(d,raw){
  const parsed=parseIntake(raw),v=parsed.data,n=manage.norm(raw),t=String(raw||'').trim();
  if(/(?:^|\n)\s*[^:\n]{1,45}:\s*\S/.test(t)){
   const missing=new Set(parsed.missing);
   for(const [k,label] of [['owner','Nombre del cliente'],['phone','Teléfono'],['pet','Nombre de la mascota'],['breed','Raza'],['size','Tamaño (pequeño, mediano o grande)']])if(!missing.has(label)&&v[k])d[k]=v[k];
   if(v.species)d.species=v.species;
   const sex=t.match(/(?:^|\n)\s*sexo(?: de la mascota)?\s*:\s*([^\n]+)/i);if(sex&&petSex(sex[1]))d.sex=petSex(sex[1]);
   if(!missing.has('Servicio')&&serviceAt(v.serviceIndex))d.service={...serviceAt(v.serviceIndex)};
  }else{
   const k=d.agentAwait||nextIntake(d);
   if(k==='owner'||k==='pet'||k==='breed'){
    const value=t.replace(/^(?:mi nombre es|me llamo|se llama|su nombre es|es de raza|es un[ao]?|es)\s+/i,'').trim();
    if(value.length>=2&&value.length<=100&&/^[\p{L}][\p{L} .’'-]*$/u.test(value)&&!/^(?:quiero|necesito|puedo|hola|gracias|continuar|cancelar|salir|no se)\b/.test(manage.norm(value)))d[k]=value;
   }else if(k==='phone'){const phone=manage.phone(t);if(phoneRE.test(phone))d.phone=phone;}
   else if(k==='species'){if(/\b(?:perro|perra|canino|canina)\b/.test(n))d.species='dog';else if(/\b(?:gato|gata|felino|felina)\b/.test(n))d.species='cat';}
   else if(k==='sex'){const sex=petSex(t);if(sex)d.sex=sex;}
   else if(k==='size'){if(/^(?:es |de tamano )?(?:pequen[oa]|median[oa]|grande|mini|gigante)(?:\b|$)/.test(n))d.size=clean(t,200);}
   else if(k==='service'){const i=manage.serviceIndex(t,db.settings.services);if(serviceAt(i)&&(/^\d+$/.test(t)||db.settings.services.some(x=>manage.norm(x.name)===n)||/^(?:quiero |deseo |necesito )?(?:un |una )?(?:bano(?: y corte)?|corte de unas|banito|banar)(?: por favor)?$/.test(n)))d.service={...serviceAt(i)};}
  }
  return nextIntake(d);
 }
 const appointmentCodePattern=String.raw`PET-(?:[A-F0-9]{8}|\d{8}-\d{4}-\d{4}-[A-F0-9]{8})`;
 const positiveConfirmation=/^(?:si|si por favor|si confirmo|confirmo|confirmo la cancelacion)$/;
 const bookingConsent=raw=>!/[?¿]/.test(String(raw||''))&&/^(?:si|si por favor|si confirmo|confirmo)$/.test(manage.norm(raw).replace(/[,.!¡]/g,' ').replace(/\s+/g,' ').trim());
 const negativeConfirmation=/^(?:no|no gracias|no cancelar|no quiero cancelar|conservar cita)$/;
 const appointmentDetails=a=>appointmentCode(a)+' · '+a.pet+' · '+a.service+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end);
 function ownedAppointments(jid,statuses){
  return Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&statuses.includes(a.status)).sort((a,b)=>a.start-b.start);
 }
 function appointmentMatches(rows,raw){
  const code=raw.match(new RegExp(String.raw`\b`+appointmentCodePattern+String.raw`\b`,'i'))?.[0]?.toUpperCase();
  if(code)return rows.filter(a=>a.id===code||appointmentCode(a)===code);
  const n=manage.norm(raw),date=booking.dateAnswer(raw,today(now())),hour=booking.hourAnswer(raw);
  const requestedName=n.match(/\b(?:cita|reserva) de (?!hoy\b|manana\b|pasado\b)([a-z]+(?: [a-z]+)*?)(?= (?:del|para|a las|por favor)\b|[.!?,]|$)/)?.[1]?.trim();
  const named=rows.filter(a=>(' '+n.replace(/[^a-z ]/g,' ')+' ').includes(' '+manage.norm(a.pet)+' '));
  const ambiguousHour=!hour&&n.match(/\ba las? (\d{1,2})(?![\d:])/);
  return rows.filter(a=>(!requestedName||manage.norm(a.pet)===requestedName)&&(!named.length||named.includes(a))&&(!date||a.date===date)&&
   (!hour||clock(a.start)===hour)&&(!ambiguousHour||Number(clock(a.start).slice(0,2))%12===Number(ambiguousHour[1])%12));
 }
 async function cancellation(sock,jid,raw,message,selected=false){
  const n=manage.norm(raw).replace(/[,.!¡]/g,' ').replace(/\s+/g,' ').trim(),pending=db.cancelChoices[jid];
  const speech=commercialSpeech(raw);
  if(speech!=='statement'){
   if(speech==='withdrawal'&&pending)write(()=>{delete db.cancelChoices[jid];});
   await send(sock,jid,speech==='withdrawal'?'De acuerdo, se mantienen los datos actuales.':'Puedes consultar tus citas o solicitar su cancelación de forma explícita. Tus citas se mantienen.');
   return true;
  }
  if(pending&&now()-pending.at<=10*MIN){
   if(positiveConfirmation.test(n)&&!/[?¿]/.test(raw)){
    if(!pending.offerAt||!currentConfirmation(message,pending.offerAt,pending.offerId)){
     const a=db.appointments[pending.id];
     if(a)await send(sock,jid,'¿Confirmas cancelar esta cita? '+appointmentDetails(a)+'. Responde sí o no.');
     return true;
    }
    const a=db.appointments[pending.id];
    const current=a&&a.jid===jid&&a.start===pending.start&&a.status===pending.status&&a.start>now();
    write(()=>{if(current)cancel(a);delete db.cancelChoices[jid];});
    await send(sock,jid,current?'Cita '+appointmentDetails(a)+' cancelada correctamente.':'La cita cambió o ya no está disponible. Consulta tus citas nuevamente.');
    return true;
   }
   if(negativeConfirmation.test(n)){
    write(()=>{delete db.cancelChoices[jid];});
    await send(sock,jid,'De acuerdo, conservamos tu cita.');return true;
   }
  }
  if(pending){
   write(()=>{delete db.cancelChoices[jid];});
   if(positiveConfirmation.test(n)){await send(sock,jid,'La confirmación de cancelación venció. Identifica nuevamente la cita.');return true;}
  }
  const code=new RegExp(String.raw`^cancelar\s+`+appointmentCodePattern+'$','i').test(raw.trim());
  const explicit=/^(?:por favor |quiero |necesito |deseo )?(?:cancelar|cancela|anular|anula)\b/.test(n);
  const cannotAttend=/^no (?:puedo|podre) (?:ir|asistir)\b/.test(n);
  if(!code&&(!(explicit||cannotAttend)||/\b(?:solicitud|proceso)\b/.test(n)||!(selected||cannotAttend||/\b(?:cita|reserva|turno)\b/.test(n))))return false;
  const eligible=ownedAppointments(jid,['review','quoted','confirmed']);
  if(!eligible.length&&draft(jid)&&/^(?:(?:quiero|deseo) )?(?:cancelar|cancela|anular)(?: (?:mi|la|esta) (?:cita|reserva))?$/.test(n))return false;
  const rows=appointmentMatches(eligible,raw);
  if(rows.length!==1){
   diagnostic(rows.length?'context_missing':'tool_rejected');
   await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar?\n'+rows.map(a=>appointmentDetails(a)+' · CANCELAR '+appointmentCode(a)).join('\n'):'No encontré una cita cancelable que coincida en tu cuenta.');
   return true;
  }
  const a=rows[0];
  write(()=>{db.cancelChoices[jid]={id:a.id,start:a.start,status:a.status,at:now()};});
  await send(sock,jid,'¿Confirmas cancelar esta cita? '+appointmentDetails(a)+'. Responde sí o no.');
  return true;
 }
 async function agentHandle(m,sock,body,jid,media){
  const d=draft(jid),stage=d?.stage||(db.rescheduleDrafts[jid]?'reschedule':'idle'),text=String(body||''),n=manage.norm(text),type=mediaKind(media);
  const own=Object.values(db.owners).find(x=>x.jid===jid),pets=own?Object.values(db.pets).filter(x=>x.ownerUid===own.uid):[];
  const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a));
  const requested=booking.parseBooking(text,today(now()),true),last=lastService(jid,d);
  const extracted=extractIntake(text,db.settings.services,today(now()));
  const repeat=/\b(?:lo de siempre|de siempre|como siempre|mismo servicio|servicio habitual|ultimo servicio|servicio anterior|el ultimo|repetir|repite)\b/.test(n);
  const resume=/^(?:quiero |quisiera |deseo )?(?:continuar|seguir|retomar|sigamos|continuemos)(?: (?:con |la |mi |esta |el |esa |solicitud|cita|reserva|proceso|por favor)){0,8}$/.test(n);
  const cancelCue=/\b(?:cancelar|cancela|anular|anula|salir|cerrar|abandonar|no quiero continuar)\b/.test(n)&&!/\bno (?:quiero |deseo )?(?:cancelar|anular)\b/.test(n);
  const restartCue=/\b(?:reiniciar|desde cero|de nuevo|nuevamente|volver a empezar|empezar otra vez)\b/.test(n)&&!/\bno (?:quiero |deseo )?reiniciar\b/.test(n);
  const newPetCue=/\b(?:otr[oa] (?:perrit[oa]|perr[oa]|mascota|gatit[oa]|gat[oa])|(?:nuev[oa] (?:perrit[oa]|perr[oa]|mascota|gatit[oa]|gat[oa]))|registrar otra mascota)\b/.test(n);
  const service=manage.serviceIndex(text,db.settings.services);
  const context={hasPendingCorrection:!!d?.pendingCorrection,hasPendingConfirmation:stage==='confirm'||!!db.cancelChoices[jid],hasOwner:!!d?.owner&&!!d?.phone,hasPetProfile:!!d?.pet&&!!d?.breed,hasObservations:!!d&&Object.hasOwn(d,'observations'),isCorrection:extracted.correction,hasStructuredData:Object.keys(extracted.patch).length>0,isNewPet:newPetCue,newPetSelected:!!d?.newPetSelected,expectedField:stage==='returnSex'?'sex':stage==='intake'?(d.agentAwait||nextIntake(d)):undefined,draft:!!d,knownCustomer:!!own,knownPet:!newPetCue&&!d?.newPetSelected&&(!!d?.petUid||pets.length===1),previousService:!!last,activeAppointment:rows.length>0,hasSchedule:!!(d?.plan?.date||d?.date),hasCount:!!requested?.count,hasDate:!!requested?.date,hasHour:!!requested?.hour,hasForm:/(?:^|\n)\s*[^:\n]{1,45}:\s*\S/.test(text),hasNumber:/^\d+$/.test(text.trim()),hasSelection:/^\d+$/.test(text.trim())||!!serviceAt(service),hasService:!!d?.service||!!serviceAt(service),hasPhoto:type==='image',hasData:!!d&&!!text,isConfirmation:bookingConsent(body)||/^(?:acepto|dale|listo|perfecto)$/.test(n),isCancellation:cancelCue,isRestart:restartCue,isResume:resume,isRepeat:repeat};
  let plan;try{plan=await intelligence.agentTurn('pet',body,{scope:jid,stage,media:type,context});}catch{}
  const note=x=>{try{intelligence.noteRoute?.('pet',x);}catch{}};
  if(!validAgentPlan('pet',plan)){note('clarify');diagnostic('unanswered');await send(sock,jid,UNAVAILABLE);return true;}
  note('ai');
  // Explicit natural rebooking must not be confused with cancellation by the model.
  if(!/[?¿]/.test(text)&&commercialSpeech(text)==='statement'&&/^(?:por favor |quiero |quisiera |necesito |deseo )?(?:reagendar|reagenda|reprogramar|reprograma)\b/.test(n)&&!cancelCue&&!restartCue)plan={action:'REBOOK',message:'{{RESULT}}'};
  const operation=await cancellation(sock,jid,text,m,plan.action==='CANCEL');
  if(operation)return true;
  // Explicit consent binds to the actual pending offer, never to the model's guessed action.
  if((stage==='confirm'||db.rescheduleDrafts[jid]?.stage==='confirm')&&bookingConsent(body)&&!db.cancelChoices[jid]){
   return handleInner(m,agentSocket(sock,[jid],{action:'DATA',message:'{{RESULT}}'}),body,true,'','DATA');
  }
  if(extracted.invalid?.length){await send(sock,jid,'La solicitud sigue igual. Aclara estos datos: '+extracted.invalid.join(', ')+'.');return true;}
  // Explicit new-pet correction must precede generic conversation and restart.

  if(newPetCue&&!extracted.patch.pet&&d&&['returnService','returnPet','petChoice','service','intake','pet','breed','size','photo'].includes(stage)&&!(d.members||[]).length){
   const fresh=structuredClone(d);
   if(!fresh.newPetSelected||fresh.petUid)for(const k of ['petUid','pet','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','pendingPlan','agentAwait'])delete fresh[k];
   fresh.newPetSelected=true;
   fresh.count=fresh.count||1;fresh.members=[];fresh.stage='intake';
   const breed=text.match(/\b(?:de raza|raza)\s+([\p{L}][\p{L} -]{1,50})(?=[.!?,;]|$)/iu);
   if(breed)fresh.breed=clean(breed[1].trim(),100);
   if(/\b(?:perrit[oa]|perr[oa])\b/.test(n))fresh.species='dog';
   else if(/\b(?:gatit[oa]|gat[oa])\b/.test(n))fresh.species='cat';
   fresh.agentAwait=nextIntake(fresh);fresh.updated=now();
   write(()=>{db.drafts[jid]=fresh;});
   await send(sock,jid,'Entendido, la solicitud será para otra mascota. '+(fresh.breed?'Anoté la raza '+fresh.breed+'. ':'')+intakeQuestion(fresh.agentAwait));
   return true;
  }
  // A valid explicit profile is a data response even if the model asks for clarification.
  // The raw data stays local; no appointment is committed by this transition.
  const explicitIntake=stage==='intake'&&Object.keys(extracted.patch).length>0||stage==='count'&&extracted.count&&extracted.patch.pet&&extracted.patch.species;
  if(d&&explicitIntake&&!db.rescheduleDrafts[jid]&&!cancelCue&&!restartCue&&!repeat&&commercialSpeech(body)==='statement'&&!/\b(?:cuanto|precio|cuesta|como|donde|cuando|puedo|podria)\b/.test(n)&&['DATA','BOOK','CLARIFY'].includes(plan.action)){
   return handleInner(m,agentSocket(sock,[jid],{action:'DATA',message:'{{RESULT}}'}),body,true,'','PATCH');
  }
  if(['CHAT','GREETING','THANKS','CLARIFY'].includes(plan.action)){const business=clean(businessProfile()?.name,100);
   const welcome=messages().welcome;
   await send(sock,jid,(plan.action==='GREETING'?(business&&!manage.norm(welcome).includes(manage.norm(business))?welcome+' Te damos la bienvenida a '+business+'.':welcome):plan.message)+(d&&plan.action==='GREETING'?'\n'+resumeText(d):''));return true;}
  const out=agentSocket(sock,[jid],plan);
  const run=(value,action='DATA',intro='')=>handleInner(m,out,value,true,intro,action);
  const respond=async value=>{await send(out,jid,value);return true;};
  const hasPatch=Object.keys(extracted.patch).length||extracted.clear.length||extracted.replacement;
  const scheduleChange=Object.keys(extracted.schedule).length||!!extracted.ambiguousHour;
  if(!db.rescheduleDrafts[jid]&&['DATA','BOOK'].includes(plan.action)&&!cancelCue&&!restartCue&&!repeat&&
     (hasPatch||d&&(extracted.correction||d.stage==='confirm')&&(scheduleChange||extracted.count))){
   if(!d&&(!extracted.patch.service&&!extracted.patch.pet&&plan.action!=='BOOK'))return respond('¿Quieres usar esos datos para una cita nueva?');
   if(!d)write(()=>{db.drafts[jid]={stage:'intake',count:extracted.count||1,members:[],updated:now()};});
   return handleInner(m,agentSocket(sock,[jid],{...plan,message:'{{RESULT}}'}),body,true,'','PATCH');
  }
  const faq={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?',APPOINTMENTS:'MIS CITAS',PRICE:'¿Cuánto cuesta el servicio?'};
  if(faq[plan.action]&&!['PRICE','DURATION'].includes(plan.action))return run(plan.action==='PRICE'&&/\b(?:precio|cuesta|valor|vale|cuanto)\b/.test(n)?text:faq[plan.action],'QUERY');
  if(plan.action==='HUMAN'){await handoff(out,jid,'Cliente solicita atención humana mediante Intelligence');return true;}
  if(plan.action==='RESUME')return respond(resumeText(d));
  if(plan.action==='HISTORY'){
   if(!/\b(?:historial|visitas|servicios anteriores|ultimas citas|ultima visita)\b/.test(n))return respond('¿De cuál mascota deseas consultar el historial?');
   const history=Object.values(db.appointments).filter(a=>a.jid===jid&&['completed','delivered'].includes(a.status))
    .sort((a,b)=>b.start-a.start);
   const named=pets.filter(p=>(' '+n+' ').includes(' '+manage.norm(p.name)+' '));
   if(!named.length&&/\bhistorial de (?!mi mascota\b|mis mascotas\b|servicios\b|citas\b)/.test(n))return respond('No encontré una mascota con ese nombre en tu cuenta.');
   const requested=appointmentMatches(history,text);
   const filtered=requested.filter(a=>(!d?.petUid||named.length||a.petUid===d.petUid)&&(!named.length||named.some(p=>a.petUid===p.uid)));
   return respond(filtered.length?filtered.slice(0,10).map(a=>appointmentDetails(a)+' · '+statusLabel[a.status]).join('\n'):'No encontré servicios anteriores que coincidan en tu cuenta.');
  }
  if(plan.action==='DURATION')return respond(db.settings.services.map(s=>s.name+' · '+s.minutes+' min').join('\n'));
  if(plan.action==='PRICE'){
   const entries=db.priceCatalog.filter(x=>(!serviceAt(service)||x.service===serviceAt(service).name)&&
     (d?.breed?manage.norm(x.breed)===manage.norm(d.breed):(' '+n+' ').includes(' '+manage.norm(x.breed)+' ')));
   if(entries.length)return respond(entries.slice(0,12).map(x=>x.breed+' · '+x.service+' · $'+x.price+' COP de referencia').join('\n'));
   return run(/\b(?:precio|cuesta|valor|vale|cuanto)\b/.test(n)?text:faq.PRICE,'QUERY');
  }
  const descriptive=text.trim().match(/^(REAGENDAR|ACEPTAR)\s+(PET-\d{8}-\d{4}-\d{4}-[A-F0-9]{8})$/i);
  if(descriptive){
   const a=Object.values(db.appointments).find(a=>a.jid===jid&&appointmentCode(a)===descriptive[2].toUpperCase());
   if(!a)return respond('No encontré ese código vigente entre tus citas.');
   return run(descriptive[1].toUpperCase()+' '+a.id,'QUERY');
  }
  if(plan.action==='CANCEL'){
   if(d&&cancelCue&&(!rows.length||/\b(?:solicitud|proceso|salir)\b/.test(n)))return run('SALIR');
   return respond('¿Deseas cerrar la solicitud en curso o cancelar una cita registrada?');
  }
  if(plan.action==='RESTART'){
   if(d&&!restartCue)return respond('¿Quieres descartar la solicitud actual y empezar de nuevo? No cambiaré tus citas registradas.');
   if(d)write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
   return run('AGENDAR','BOOK');
  }
  if(plan.action==='REPEAT_SERVICE'){
   if(!repeat)return respond('¿Deseas repetir un servicio anterior? '+resumeText(d));
   if(!d){
    const named=pets.filter(p=>(' '+n+' ').includes(' '+manage.norm(p.name)+' '));
    const explicitPet=/\bpara (?!mi mascota\b|mi perro\b|mi perra\b|mi gato\b|mi gata\b)/.test(n);
    const candidates=named.length||explicitPet?named:pets,pet=candidates.length===1?candidates[0]:null;
    if(!pet)return respond(candidates.length?'¿Para cuál mascota? '+candidates.map(p=>p.name).join(' · '):'Primero necesito identificar tu mascota para consultar el servicio anterior.');
    const previous=lastService(jid,{petUid:pet.uid});
    if(!previous||previous.index<0)return respond('No hay un servicio anterior disponible en el catálogo para '+pet.name+'.');
    write(()=>{db.drafts[jid]={stage:'returnService',count:1,members:[],petUid:pet.uid,pet:pet.name,breed:pet.breed,
     size:pet.size,species:pet.species,sex:pet.sex,owner:own.name,phone:own.phone,updated:now()};});
    return run(String(previous.index+1),'DATA','Encontré el último servicio realizado para '+pet.name+': '+previous.last.service+'.\n');
   }
   if(!d?.petUid||!['returnService','service'].includes(stage))return respond('Primero necesito saber a cuál de tus mascotas te refieres. '+resumeText(d));
   if(!last||last.index<0)return respond('No encuentro un servicio anterior realizado que siga en el catálogo para '+d.pet+'. '+resumeText(d));
   return run(String(last.index+1),'DATA','El último servicio realizado para '+d.pet+' fue '+last.last.service+'. Lo anoté para esta nueva solicitud.\n');
  }
  if(plan.action==='REBOOK'){
   if(!/\b(?:reagendar|reprogramar|cambiar|mover)\b/.test(n))return respond('¿Qué cita deseas reagendar? '+resumeText(d));
   const [source,...targetParts]=text.split(/\s+para\s+/i),target=targetParts.join(' para ');
   const candidates=appointmentMatches(ownedAppointments(jid,['confirmed']),source);
   if(candidates.length!==1)return respond(candidates.length?'¿Cuál cita deseas reagendar?\n'+candidates.map(a=>appointmentDetails(a)+' · REAGENDAR '+appointmentCode(a)).join('\n'):'No encontré una cita confirmada futura que coincida.');
   const a=candidates[0];
   if(a.groupId)return run('REAGENDAR '+a.id,'QUERY');
   const date=booking.dateAnswer(target,today(now())),hour=booking.hourAnswer(target);
   if(date&&rebookSlots(a,date).includes(hour)){
    write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'confirm',date,hour,at:now()};});
    return respond('Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.');
   }
   if(date&&rebookSlots(a,date).length){
    write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'hour',date,at:now()};});
    return respond('Cita actual: '+appointmentDetails(a)+'\nHorarios disponibles '+date+': '+rebookSlots(a,date).join(' · ')+'\n'+prompt.hour);
   }
   return run('REAGENDAR '+a.id,'QUERY');
  }
  if(plan.action==='ACCEPT_QUOTE'){
   if(!/^(?:aceptar|acepto|confirmo)(?:\s|$)/.test(n))return respond('Para aceptar una cotización necesito que indiques cuál deseas aceptar.');
   return run(text,'DATA');
  }
  if(plan.action==='AVAILABILITY'){
   if(!requested?.date)return respond('¿Para qué día deseas consultar la disponibilidad?');
   if(requested.unsupported||requested.separate)return respond('Indica cada fecha y hora por separado para revisar los horarios.');
   const count=requested.count||d?.count||1;
   const options=d?.service?[d.service]:serviceAt(service)?[serviceAt(service)]:db.settings.services;
   const results=options.map(s=>({name:s.name,slots:available(requested.date,reservedMinutes(s.minutes)*count)}));
   const availableText=results.map(r=>r.name+': '+(requested.hour?(r.slots.includes(requested.hour)?'hay disponibilidad preliminar':'no hay disponibilidad para esa hora'):r.slots.length?r.slots.join(' · '):'sin cupos')).join('\n');
   if(d&&stage==='count'&&requested.count&&/\b(?:agendar|reservar|solicitar|cita)\b/.test(n))return run(text,'BOOK');
   if(d&&requested.hour&&requested.count&&['count','returnService','service'].includes(stage)){
    // Retain the customer supplied date/hour but never book on a read-only check.
    write(()=>{d.plan={...(d.plan||{}),date:requested.date,hour:requested.hour,count:requested.count};d.updated=now();});
   }
   return respond('Disponibilidad para '+requested.date+(requested.hour?' a las '+requested.hour:'')+':\n'+availableText+'\nSujeta al servicio, duración y confirmación final. '+(d?resumeText(d):'¿Quieres solicitar una cita?'));
  }
  if(plan.action==='BOOK'){
   if(d&&!['count'].includes(stage)&&!restartCue){
    if(requested?.date&&requested?.hour&&(!d.count||!requested.count||d.count===requested.count)){
     write(()=>{d.plan={...(d.plan||{}),date:requested.date,hour:requested.hour};d.updated=now();});
     const options=d.service?[d.service]:db.settings.services;
     const availableText=options.map(s=>s.name+': '+(available(requested.date,reservedMinutes(s.minutes)*(d.count||1)).includes(requested.hour)?'hay disponibilidad preliminar':'sin disponibilidad a esa hora')).join('\n');
     return respond('Disponibilidad para '+requested.date+' a las '+requested.hour+':\n'+availableText+'\nAnoté el horario solicitado, sin reservarlo todavía. '+resumeText(d));
    }
    return respond(resumeText(d));
   }
   return run(requested?' '+text:'AGENDAR','BOOK');
  }
  if(plan.action==='DATA'){
   if(!d&&!db.rescheduleDrafts[jid]&&!/^(?:aceptar|cancelar|reagendar)\b/.test(n))return respond('¿Quieres agendar una cita? Cuéntame qué servicio necesitas.');
   if(repeat||resume||cancelCue||restartCue)return respond(repeat?'¿Quieres repetir el servicio anterior de tu mascota? '+resumeText(d):resumeText(d));
   if(type==='audio'){await handoff(out,jid,'Nota de voz pendiente de revisar');return true;}
   return run(body,'DATA');
  }
  return respond(resumeText(d));
 }


 // Experimental autonomous path: no call to handleInner's legacy conversation stages.
 // Synthetic laboratory only until a real-message privacy contract is approved.
 async function autonomousHandle(m,sock,body,jid,media){
  const {runAgent}=require('./autonomous-agent');
  if(!/^1000000000[1-9]@lid$/.test(jid)||typeof intelligence.autonomousTurn!=='function'){
   await send(sock,jid,UNAVAILABLE);return true;
  }
  const tools={
   update_draft:'Set only fields mentioned by customer. Args {owner?,phone?,count?,date?,hour?,members?:[{index,pet?,breed?,species?,sex?,size?,service?,observations?,petUid?}]}. Index starts at 0. Do not set count to 1 when describing one member of a group. service is exact catalog name. species exactly dog or cat, sex exactly M or F. Dates YYYY-MM-DD, hours HH:MM. Omit any unknown field (do not use null, empty strings or placeholders). Do not guess sex from species or name. Example {count:1,date:"2026-12-17",members:[{index:0,pet:"Lucas",breed:"Golden",species:"dog"}]}',
   remove_member:'Remove a specific member from an unconfirmed draft: {index}. Do not remove unless customer requested it.',
   availability:'Read availability for a date: {date,services?:[catalog service names]}. Uses current draft services if available.',
   attach_photo:'If state.media is image, use this tool first for the intended member {index}; use index 0 when there is only one member. If multiple members are ambiguous, ask which pet instead of guessing. Never claim image received unless stored. Do not use update_draft to process images.',
   review_booking:'Validate all members, date and hour; return missing fields or create a review proposal. Args {}.',
   appointment_status:'Read current owned appointments. Args {id?:string}. If omitted list active appointments. Required for questions about status, date, time or quote. Never infer from old history.',
   review_quote:'Review an existing quoted appointment and its estimated price. Args {id:string}. Do not change price; wait for explicit consent to confirm.',
   review_cancel:'Propose cancellation of owned appointments: {ids:[internal appointment IDs]}. No cancellation yet.',
   review_rebook:'Propose move of owned confirmed appointment: {id,date,hour}. Original reservation remains.',
   confirm:'When state.pending.offered and state.customerConfirmed are true, commit the previous reviewed proposal. Args {}. Do not repeat the review or change the draft on explicit confirmation.',
   discard_draft:'Discard only unconfirmed draft, after explicit request. Args {}.',
   handoff:'Request human attention. Args {}.',
   reply:'Respond naturally without tool call: {text}. Never invent prices, slots, confirmations or history.'
  };
  const session=()=>db.autonomousSessions[jid]||{history:[]};
  const owned=()=>Object.values(db.appointments).filter(a=>a.jid===jid);
  const owner=()=>Object.values(db.owners).find(x=>x.jid===jid);
  const state=()=>{
   const own=owner(),d=db.drafts[jid];
   return {today:today(now()),timezone:ZONE,profile:businessProfile()?.name||'TARS Pet',catalog:db.settings.services,prices:db.priceCatalog,info:db.botInfo,media:mediaKind(media),
    owner:own?{name:own.name,phone:own.phone}:null,pets:own?Object.values(db.pets).filter(p=>p.ownerUid===own.uid).map(({uid,name,breed,species,sex,size})=>({uid,name,breed,species,sex,size})):[],
    appointments:owned().slice(-30).map(a=>({id:a.id,code:appointmentCode(a),pet:a.pet,service:a.service,status:a.status,date:a.date,hour:clock(a.start),price:a.price})),
    draft:d?structuredClone(d):null,pending:session().pending?{kind:session().pending.kind,offered:!!session().pending.offerId}:null,customerConfirmed:bookingConsent(body)};
  };
  const reject=error=>({ok:false,error});
  const persistDraft=d=>write(()=>{db.drafts[jid]=d;const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const propose=(kind,data,verifiedText)=>{write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.pending={kind,data,at:now(),offerId:null};});return {ok:true,verifiedText,terminal:true};};
  const text=String(body||'').slice(0,1500);
  const exactConsent=bookingConsent(text);
  const execute=async(tool,args)=>{
   if(tool==='update_draft'){
    if(media.imageMessage&&!text.trim())return reject('Este turno contiene una foto sin texto. Usa attach_photo para guardarla; no cambies los datos ya registrados.');
    const allowed=['owner','phone','count','date','hour','members'];
    if(Object.keys(args).some(k=>!allowed.includes(k)))return reject('Campos no permitidos');
    const old=db.drafts[jid],own=owner();
    // Optional fields omitted by the client must be omitted by the model, never invented.
    const d=old?.stage==='autonomous'?structuredClone(old):{stage:'autonomous',count:1,members:[],owner:own?.name||'',phone:own?.phone||'',updated:now()};
    if(args.owner!==undefined){if(typeof args.owner!=='string'||!clean(args.owner,80))return reject('Nombre inválido');d.owner=clean(args.owner,80);}
    if(args.phone!==undefined){const phone=manage.phone(args.phone);if(!phoneRE.test(phone))return reject('Teléfono inválido');d.phone=phone;}
    if(args.count!==undefined){if(!Number.isInteger(args.count)||args.count<1||args.count>6||args.count<d.members.length||old?.count>args.count)return reject('Usa remove_member para reducir el grupo explícitamente');d.count=args.count;}
    if(args.date!==undefined){if(!validDate(args.date)||args.date<today(now()))return reject('Fecha inválida');d.date=args.date;}
    if(args.hour!==undefined){if(!timeRE.test(args.hour))return reject('Hora inválida');d.hour=args.hour;}
    if(args.members!==undefined){
     if(!Array.isArray(args.members)||args.members.length>6)return reject('Mascotas inválidas');
     for(const patch of args.members){
      if(!patch||!Number.isInteger(patch.index)||patch.index<0||patch.index>=d.count||patch.index>d.members.length||Object.keys(patch).some(k=>!['index','pet','breed','species','sex','size','service','observations','petUid'].includes(k)))return reject('Índice o campos inválidos');
      let member=d.members[patch.index]||{};
      if(patch.petUid!==undefined){const p=db.pets[patch.petUid];if(!own||!p||p.ownerUid!==own.uid)return reject('Mascota no autorizada');member={...member,petUid:p.uid,pet:p.name,breed:p.breed,species:p.species,sex:p.sex,size:p.size};}
      if(patch.pet!==undefined&&member.pet&&manage.norm(patch.pet)!==manage.norm(member.pet)){member={};}
      for(const key of ['pet','breed','size','observations'])if(patch[key]!==undefined){if(typeof patch[key]!=='string')return reject('Dato inválido');member[key]=clean(patch[key],key==='observations'?500:100);}
      if(patch.species!==undefined){if(!['dog','cat'].includes(patch.species))return reject('Especie inválida');member.species=patch.species;}
      if(patch.sex!==undefined){if(!['M','F'].includes(patch.sex))return reject('Sexo inválido');member.sex=patch.sex;}
      if(patch.service!==undefined){const svc=typeof patch.service==='string'&&db.settings.services.find(s=>manage.norm(s.name)===manage.norm(patch.service));if(!svc)return reject('Servicio no disponible. Usa uno de: '+db.settings.services.map(s=>s.name).join(', '));member.service={...svc};}
      d.members[patch.index]=member;
     }
    }
    d.updated=now();persistDraft(d);return {ok:true,draft:d};
   }
   if(tool==='remove_member'){
    const d=structuredClone(db.drafts[jid]);if(!d||!Number.isInteger(args.index)||args.index<0||args.index>=d.count||d.count<=1)return reject('No hay una mascota que retirar');
    if(!/\b(?:solo|solamente|quita|retira|elimina|no llevo|no llevar|no quiero)\b/.test(manage.norm(text)))return reject('Confirma qué mascota no deseas incluir');
    d.members.splice(args.index,1);d.count--;d.updated=now();persistDraft(d);return {ok:true,draft:d};
   }
   if(tool==='availability'){
    const d=db.drafts[jid];const names=args.services||d?.members.map(x=>x.service?.name).filter(Boolean)||[];
    if(!validDate(args.date)||!Array.isArray(names)||names.length>6)return reject('Fecha o servicios inválidos');
    const selected=names.map(n=>db.settings.services.find(s=>s.name===n));
    if(selected.some(x=>!x))return reject('Servicio no disponible');
    const minutes=selected.length?selected.reduce((n,s)=>n+reservedMinutes(s.minutes),0):reservedMinutes(90)*(d?.count||1);
    return {ok:true,date:args.date,minutes,slots:available(args.date,minutes),preliminary:selected.length!==(d?.count||1)};
   }
   if(tool==='attach_photo'){
    const d=structuredClone(db.drafts[jid]);if(!d||!Number.isInteger(args.index)||!d.members[args.index]||!media.imageMessage||!downloadPhoto)return reject('Se necesita una foto en este mensaje y una mascota identificada');
    const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)return reject('Foto inválida');
    const member=d.members[args.index],digest=crypto.createHash('sha256').update(b).digest('hex');
    if(member.photoDigest!==digest){member.photo=crypto.randomUUID()+'.jpg';member.photoDigest=digest;fs.writeFileSync(path.join(photos,member.photo),b,{flag:'wx',mode:0o600});}
    d.updated=now();persistDraft(d);return {ok:true,index:args.index,photoStored:true,...(!text.trim()?{terminal:true,verifiedText:'¡Gracias! Guardé la foto de '+member.pet+'.'}:{})};
   }
   if(tool==='review_booking'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    const d=structuredClone(db.drafts[jid]);if(!d)return reject('No existe solicitud');
    const missing=[];
    if(!d.owner)missing.push('nombre del propietario');if(!phoneRE.test(d.phone||''))missing.push('teléfono');
    if(d.members.length!==d.count)missing.push('datos de todas las mascotas');
    for(const [i,x] of d.members.entries())for(const k of ['pet','breed','species','sex','size','service','observations'])if(k==='observations'?!Object.hasOwn(x,k):!x[k])missing.push('mascota '+(i+1)+': '+k);
    for(const [i,x] of d.members.entries())if(!x.photo&&!x.petUid)missing.push('foto de mascota '+(i+1));
    if(!d.date)missing.push('fecha');if(!d.hour)missing.push('hora');
    if(missing.length)return {ok:false,missing};
    if(!available(d.date,bookingMinutes(d),'',false,jid).includes(d.hour))return reject('Horario no disponible');
    return propose('booking',{snapshot:JSON.stringify(d)},'Revisa tu solicitud:\n'+d.members.map(x=>x.pet+' · '+x.service.name).join('\n')+'\n'+d.date+' a las '+d.hour+' · '+bookingMinutes(d)+' minutos. Precio sujeto a valoración. ¿Confirmas la solicitud?');
   }
   if(tool==='appointment_status'){
    const rows=owned().filter(a=>args.id?a.id===args.id:active(a)||a.status==='completed');
    return {ok:true,terminal:true,verifiedText:rows.length?rows.map(a=>appointmentDetails(a)+' · '+statusLabel[a.status]+(Number.isSafeInteger(a.price)?' · 
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    if(!Array.isArray(args.ids)||!args.ids.length||args.ids.length>6||new Set(args.ids).size!==args.ids.length)return reject('Identifica las citas');
    const rows=args.ids.map(id=>db.appointments[id]);
    if(rows.some(a=>!a||a.jid!==jid||!['review','quoted','confirmed'].includes(a.status)||a.start<=now()))return reject('Cita no cancelable o no autorizada');
    return propose('cancel',{rows:rows.map(a=>({id:a.id,start:a.start,status:a.status}))},'¿Confirmas cancelar estas citas?\n'+rows.map(appointmentDetails).join('\n'));
   }
   if(tool==='review_rebook'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    const a=db.appointments[args.id];if(!a||a.jid!==jid||a.status!=='confirmed'||a.start<=now()||!rebookSlots(a,args.date).includes(args.hour))return reject('Cita o horario no disponible');
    return propose('rebook',{id:a.id,start:a.start,date:args.date,hour:args.hour},'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+args.date+' a las '+args.hour+'?');
   }
   if(tool==='confirm'){
    const pending=session().pending;
    if(!exactConsent||!pending?.offerId||now()-pending.at>10*MIN||!currentConfirmation(m,pending.at,pending.offerId))return reject('Se necesita confirmación explícita de la propuesta vigente');
    if(pending.kind==='quote'){
     const p=pending.data,a=db.appointments[p.id];
     if(!a||a.jid!==jid||a.start!==p.start||a.price!==p.price||a.minutes!==p.minutes||a.updated!==p.updated)return reject('La cotización cambió; revísala nuevamente');
     acceptQuote(a,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita confirmada: '+appointmentDetails(a)+' · Valor estimado 
     const d=structuredClone(db.drafts[jid]);if(!d||JSON.stringify(d)!==pending.data.snapshot)return reject('La solicitud cambió; vuelve a revisarla');
     for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}
     const rows=create(d,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Solicitud recibida: '+rows.map(appointmentCode).join(', ')+'. Pendiente de valoración y cotización; aún no es una cita confirmada.'};
    }
    if(pending.kind==='cancel'){
     const rows=pending.data.rows.map(x=>({expected:x,a:db.appointments[x.id]}));
     if(rows.some(({a,expected})=>!a||a.jid!==jid||a.start!==expected.start||a.status!==expected.status||a.start<=now()))return reject('La cita cambió; revisa de nuevo');
     write(()=>{for(const {a} of rows)cancel(a);delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Citas canceladas: '+rows.map(({a})=>appointmentDetails(a)).join('\n')};
    }
    if(pending.kind==='rebook'){
     const p=pending.data,a=db.appointments[p.id];if(!a||a.jid!==jid)return reject('Cita no autorizada');
     reschedule(a,p.date,p.hour,p.start,false);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita reagendada: '+appointmentDetails(a)};
    }
    return reject('Operación no autorizada');
   }
   if(tool==='discard_draft'){
    if(!/^(?:quiero |deseo |necesito )?(?:cancelar|cancela|cerrar|descartar|salir|abandonar)(?: (?:la|mi|esta|solicitud|proceso|borrador))*$/i.test(manage.norm(text)))return reject('Confirma si quieres cerrar únicamente la solicitud');
    write(()=>{delete db.drafts[jid];const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
    return {ok:true,terminal:true,verifiedText:'Solicitud incompleta cerrada. Tus citas registradas no cambian.'};
   }
   if(tool==='handoff'){write(()=>{const x=db.inbox[jid];if(x){x.manual=true;x.needsAttention=true;x.attentionReason='Solicitud de atención humana';}});return {ok:true,terminal:true,verifiedText:'Un encargado te atenderá personalmente.'};}
   return reject('Herramienta no autorizada');
  };
  if(/^(?:no|no gracias|no confirmo|no quiero confirmar)$/i.test(manage.norm(text)))write(()=>{const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const statusQuery=/^(?:mis citas|ver mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|como (?:esta|va|sigue) mi mascota)$/.test(manage.norm(text));
  const offeredTools=exactConsent&&session().pending?.offerId?{confirm:tools.confirm}:statusQuery?{appointment_status:tools.appointment_status}:media.imageMessage&&!text.trim()?{attach_photo:tools.attach_photo,reply:tools.reply}:tools;
  const result=await runAgent({intelligence,kind:'pet',scope:jid,message:media.imageMessage?'[El cliente adjuntó una foto en este mensaje] '+text:text,history:statusQuery?[]:(session().history||[]).filter(x=>x.role==='user').slice(-12),state,tools:offeredTools,execute});
  // Synthetic laboratory: expose tool outcomes, not provider credentials.
  console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error,missing})=>({tool,ok,error,missing}))}));
  const sent=await send(sock,jid,result.text);
  write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.history=[...(s.history||[]),{role:'user',text:text||'[imagen]'}, {role:'assistant',text:result.text}].slice(-24);if(s.pending&&!s.pending.offerId&&result.results.some(r=>r.ok&&r.verifiedText&&r.terminal))s.pending.offerId=sent?.key?.id||null;});
  return true;
 }

 async function handleInner(m,sock,body,classified=false,prefix='',agentExecution=''){
  const jid=m.key?.remoteJid;if(m.key?.fromMe||!jidRE.test(jid||''))return false;
  const received=Number(m.messageTimestamp);
  if(!classified&&received>0&&(now()/1000-received>600||received-now()/1000>120))return true;
  expire();
  const text=clean(body,500),upper=text.toUpperCase(),natural=manage.norm(text),mid=m.key.id?jid+'|'+m.key.id:'';
  if(!classified&&mid&&db.seen[mid])return true;
  // Mark before sending: duplicate delivery cannot create duplicate appointments.
  if(!classified)write(()=>{if(mid){db.seen[mid]=now();const keys=Object.keys(db.seen);for(const k of keys.slice(0,Math.max(0,keys.length-2000)))delete db.seen[k];}logMessage(jid,'in',text||((m.message?.ephemeralMessage?.message||m.message||{}).audioMessage?'[Nota de voz: revisar en WhatsApp]':'[Adjunto]'));});
  if(!db.settings.enabled||db.inbox[jid]?.manual){if(!classified)diagnostic(db.inbox[jid]?.manual?'manual':'disabled');return true;}
  const media=m.message?.ephemeralMessage?.message||m.message||{};
  if(!classified&&autonomousLab)return autonomousHandle(m,sock,body,jid,media);
  if(!classified&&(commercialSpeech(body)!=='statement'||db.cancelChoices[jid]&&negativeConfirmation.test(natural))&&await cancellation(sock,jid,String(body||''),m))return true;
  if(!classified&&!testMode&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){diagnostic('disabled');await send(sock,jid,UNAVAILABLE);return true;}
  if(!classified&&!testMode&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function')return agentHandle(m,sock,body,jid,media);
  const router=createTurnRouter(intelligence,'pet',{scope:jid,stage:draft(jid)?.stage||'idle',media:mediaKind(media),test:testMode||classified});
  let appliedPlan=null;
  const aiPlan=async(raw=body,options={})=>{const plan=await router.ask(raw,options);if(plan&&!appliedPlan){sock=conversationSocket(sock,[jid],plan);appliedPlan=plan;}return plan;};
  try{
  if(!agentExecution&&await cancellation(sock,jid,String(body||''),m))return true;
  if(media.audioMessage){await handoff(sock,jid,'Nota de voz pendiente de revisar en WhatsApp');return true;}
  // Explicit conversation controls take priority over any data-entry state.
  // Closing a draft never cancels a confirmed appointment, and vice versa.
  const controlText=natural.replace(/[¿?¡!.,]/g,'').trim();
  const current=draft(jid);
  const restart=/^(?:quiero |quisiera |necesito |puedo )?(?:agendar|reservar|empezar|comenzar|reiniciar|volver a agendar|volver a empezar|volver a comenzar)(?: (?:una cita|la cita|la solicitud|una reserva|la reserva|nuevamente|de nuevo|desde cero|otra vez|todo|por favor|porfa)){1,6}$/.test(controlText)&&/\b(?:desde cero|de nuevo|nuevamente|otra vez|reiniciar)\b/.test(controlText)||/^(?:reiniciar|empezar de cero|nueva cita|nueva reserva)$/.test(controlText);
  const stop=/^(?:quiero |quisiera |necesito |deseo |por favor )?(?:cancelar|cancela|anular|anula|cerrar|abandonar)(?: (?:mi|la|esta|el|una|solicitud|reserva|cita|proceso|todo|por favor|porfa)){0,8}$/.test(controlText)||/^(?:salir|no quiero continuar|ya no quiero agendar|no deseo continuar|no quiero la cita)$/.test(controlText);
  const scheduled=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
  const closeDraft=()=>write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
  if(current&&restart){closeDraft();return handleInner(m,sock,'AGENDAR',true,'Listo, cerré la solicitud incompleta anterior. Tus citas registradas no cambian.\n',agentExecution);}
  if((current||db.rescheduleDrafts[jid])&&stop){
   const rows=scheduled();
   if(rows.length&&/\b(?:cita|reserva)\b/.test(controlText)&&!/\b(?:solicitud|proceso)\b/.test(controlText)){
    await send(sock,jid,'Tienes una solicitud en curso y citas registradas. Para cerrar solo la solicitud escribe SALIR. Para cancelar una cita registrada, indica su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'));return true;
   }
   closeDraft();await send(sock,jid,'Listo, cerré tu solicitud en curso. No se canceló ninguna cita registrada. Puedes escribir AGENDAR cuando quieras comenzar de nuevo.');return true;
  }
  if(!current&&!db.rescheduleDrafts[jid]&&stop&&controlText!=='salir'){
   const rows=scheduled();await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar? Escribe el código indicado:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'):'No tienes citas activas ni solicitudes pendientes. Puedes iniciar una nueva cuando quieras.');return true;
  }
  if(current&&/^(?:hola(?: buenas(?: tardes| noches)?| buenos dias)?|buenos dias|buen dia|buenas tardes|buenas noches|buenas|holi|que mas)$/.test(controlText)){
   await send(sock,jid,'¡Hola! 🐾 Tienes una solicitud de cita en curso. Puedes continuar, hacerme una pregunta, escribir SALIR para cerrarla o REINICIAR para comenzar desde cero.');return true;
  }
  if(current&&/^(?:gracias|muchas gracias|mil gracias|perfecto gracias)$/.test(controlText)){await send(sock,jid,'¡Con gusto! 🐾 Tu solicitud sigue abierta.');return true;}
  // Read-only questions must not overwrite an active appointment draft.
  const questionLike=typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|me puedes|me podrias)\b/.test(natural));
  const info=db.botInfo,priceQuestion=/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural);
  const priceService=db.settings.services.filter(x=>natural.includes(manage.norm(x.name))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(priceQuestion&&!/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural)&&(!draft(jid)||questionLike||!['intake','observations'].includes(draft(jid).stage))){
   const candidates=info.ranges.filter(x=>(!priceService||x.service===priceService.name)&&(' '+natural+' ').includes(' '+manage.norm(x.breed)+' '));
   const best=candidates.reduce((n,x)=>Math.max(n,manage.norm(x.breed).length),0),ranges=candidates.filter(x=>manage.norm(x.breed).length===best).slice(0,4);
   const money=n=>'$ '+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
   await send(sock,jid,'El valor depende del tamaño y la condición del pelo de tu mascota. '+(ranges.length?'Para '+ranges.map(x=>x.breed+' · '+x.service+': '+money(x.min)+' a '+money(x.max)+' COP').join('\n')+'. ':'')+'Te invitamos a AGENDAR una cita para conocer el valor real tras la valoración.');return true;
  }
  if(/\b(asesor|encargad[oa]|persona real|atencion personalizada|hablar con alguien)\b/.test(natural)){await handoff(sock,jid,'Cliente solicita atención humana');return true;}
  let answer=null;
  if(/\b(donde estan|donde quedan|donde quedan ubicados|donde se ubican|ubicacion|direccion|ubicados|ubicadas|donde queda)\b/.test(natural)&&(!['intake','observations'].includes(draft(jid)?.stage)||questionLike)){if(info.address&&info.maps)answer=info.address+'\n'+info.maps;else{await handoff(sock,jid,'Consulta de ubicación sin configurar');return true;}}
  else if(/\b(incluye|incluido|incluyen)\b/.test(natural)&&/\b(bano|banito)\b/.test(natural)){if(info.bath)answer=info.bath;else{await handoff(sock,jid,'Consulta sobre baño');return true;}}
  else if(/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural))answer='El servicio suele tardar entre 1 y 2 horas, según el comportamiento y las condiciones de la mascota. Te avisaremos en cuanto esté lista.';
  else if(/\b(productos|champu|shampoo)\b/.test(natural)&&/\b(utilizan|usan|utiliza|usan|aplican)\b/.test(natural)){if(info.products)answer=info.products;else{await handoff(sock,jid,'Consulta sobre productos utilizados');return true;}}
  else if(/\b(puedo comprar|ustedes venden|ustedes manejan|venden|comprar)\b/.test(natural)){
   const products=Object.values(db.products||{}).filter(p=>p.active!==false&&p.stock>0).slice(0,30);
   answer=products.length?'Nuestro catálogo disponible:\n'+products.map(p=>p.name+' · $ '+String(p.price).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' COP').join('\n')+'\nUn encargado puede ayudarte a comprar.':null;
   if(!answer){await handoff(sock,jid,'Consulta de compra sin catálogo disponible');return true;}
  }else if((!draft(jid)||questionLike)&&/\b(list[oa]|recoger|como esta|como va)\b/.test(natural)&&/\b(perr[oa]|gat[oa]|mascota|peludit[oa])\b/.test(natural)){
   const latest=Object.values(db.appointments).filter(a=>a.jid===jid).sort((a,b)=>(b.updated??0)-(a.updated??0));
   const byPet=new Map();for(const a of latest)if(!byPet.has(a.petUid||a.pet))byPet.set(a.petUid||a.pet,a);
   const relevant=[...byPet.values()].filter(a=>['in_service','completed','delivered','confirmed'].includes(a.status));
   if(relevant.length)answer=relevant.map(a=>a.pet+': '+(statusLabel[a.status]||a.status)+(a.status==='in_service'?'. Está siendo atendida con cuidado; te avisaremos cuando termine.':a.status==='completed'?'. Ya puedes recogerla.':'')).join('\n');
   else{await handoff(sock,jid,'Consulta de estado de mascota sin servicio identificable');return true;}
  }
  if(answer!==null){await send(sock,jid,answer);return true;}
  if(!draft(jid)&&/^(gracias|muchas gracias|mil gracias|perfecto|ok|vale|entendido)$/.test(natural)){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
  let reply='';
  const plain=(!classified||agentExecution==='BOOK')&&!db.rescheduleDrafts[jid]&&!Object.keys(media).some(k=>/^(image|audio|video|document|location|contact|sticker)/.test(k));
  let naturalBooking=plain?booking.parseBooking(body,today(now()),agentExecution==='BOOK'):null,attemptedProjection=false;
  if(plain&&!classified&&!naturalBooking&&!draft(jid)){
   const projected=booking.intentProjection(body,today(now()));
   if(projected){attemptedProjection=true;const intent=(await aiPlan(projected))?.intent;if(intent==='BOOK')naturalBooking=booking.parseBooking(body,today(now()),true);}
  }
  if(plain&&natural==='nueva solicitud'&&draft(jid)?.pendingPlan){
   naturalBooking=draft(jid).pendingPlan;write(()=>{delete db.drafts[jid];});
  }
  if(naturalBooking&&draft(jid)&&draft(jid).stage!=='count'&&naturalBooking.count&&(naturalBooking.date||naturalBooking.requests?.some(x=>x.date||x.hour))){
   write(()=>{draft(jid).pendingPlan=naturalBooking;draft(jid).updated=now();});
   await send(sock,jid,'Tienes una solicitud en curso. Para iniciar la nueva solicitud con esos horarios, escribe NUEVA SOLICITUD. Si prefieres conservar la anterior, continúa enviando los datos que te pedí.');return true;
  }
  if(naturalBooking&&(!draft(jid)||draft(jid).stage==='count')){
   if(naturalBooking.unsupported){await send(sock,jid,'Puedo gestionar hasta 6 mascotas por solicitud. Indica una cantidad del 1 al 6 o escribe ENCARGADO.');return true;}
   const p=naturalBooking;
   if(p.count){
    const pre=p.separate?p.requests:p.date&&p.hour?[{date:p.date,hour:p.hour}]:[];
    const hints=pre.map((x,i)=>x.date&&x.hour?'Mascota '+(p.separate?i+1:'(s)')+' · '+x.date+' '+x.hour+' · '+(available(x.date,p.separate?90:p.count*90).includes(x.hour)?'cupo preliminar':'horario no disponible; buscaremos otro'):'').filter(Boolean);
    write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
    const intro='Entiendo que deseas solicitar servicio para '+p.count+' mascota(s).'+(hints.length?'\n'+hints.join('\n'):'')+'\nAún no hay reserva; validaremos la duración y disponibilidad al terminar los datos.\n';
    return handleInner(m,sock,String(p.count),true,intro,agentExecution?'DATA':'');
   }
   write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
   await send(sock,jid,'Entiendo que deseas una cita'+(p.date?' para '+p.date:'')+(p.hour?' a las '+p.hour:'')+(agentExecution?' . ¿Para cuántas mascotas? Puedes contarme el nombre y la raza en el mismo mensaje.':'. ¿Para cuántas mascotas? Responde del 1 al 6.'));return true;
  }
  const proposalReply=upper.replace(/^CAMBIAR FECHA\b/,'CAMBIAR CAMBIO').match(/^(ACEPTAR|RECHAZAR|CAMBIAR)\s+CAMBIO(?:\s+([A-F0-9]{8}))?$/);
   if(proposalReply){
    const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.expiresAt>now()&&(!proposalReply[2]||a.rebookProposal.id===proposalReply[2]));
    if(candidates.length!==1){await send(sock,jid,candidates.length?'Indica el código de la propuesta que deseas responder.':'No hay una propuesta de cambio vigente. Escribe MIS CITAS o REAGENDAR.');return true;}
    const a=candidates[0],p=a.rebookProposal;
    if(proposalReply[1]==='ACEPTAR'){
     try{reschedule(a,p.date,p.hour,p.fromStart,false,p.reason,'staff-proposal');reply='¡Listo! Cita reagendada: '+a.pet+' · '+a.date+' '+clock(a.start)+'.';}
     catch{reply='El nuevo horario ya no está disponible. Tu cita original se conserva; escribe REAGENDAR para elegir otra fecha.';}
    }else{
     write(()=>{delete a.rebookProposal;a.updated=now();if(proposalReply[1]==='CAMBIAR')db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});
     reply=proposalReply[1]==='CAMBIAR'?'Elige otra fecha para '+a.pet+'. Tu cita original sigue vigente.\n'+dateOptions({service:{minutes:a.minutes}},a.id):'Entendido. Conservamos tu cita original: '+a.date+' '+clock(a.start)+'. Si prefieres otro día, escribe REAGENDAR.';
    }
    await send(sock,jid,reply);return true;
   }
   const rebook=upper.match(/^REAGENDAR(?:\s+(PET-[A-F0-9]{8}))?$/);
  const eligible=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.start>now()).sort((a,b)=>a.start-b.start);
  if(rebook){
   const rows=eligible(),a=rebook[1]?rows.find(x=>x.id===rebook[1]):rows.length===1?rows[0]:null;
   if(a?.groupId){await handoff(sock,jid,'Reagendar reserva de varias mascotas');return true;}
   if(a){write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});reply='Vamos a reagendar a '+a.pet+'. Tu cita anterior se mantiene hasta confirmar el nuevo horario.\n'+dateOptions({service:{minutes:a.minutes}},a.id);}
   else reply=rows.length?'¿Cuál cita deseas reagendar?\n'+rows.map(x=>x.pet+' · '+x.date+' '+clock(x.start)+'\nREAGENDAR '+x.id).join('\n'):'No tienes citas confirmadas futuras para reagendar.';
   await send(sock,jid,reply);return true;
  }
  const rd=db.rescheduleDrafts[jid];
  if(rd&&(now()-rd.at>=DAY||upper==='AGENDAR'))write(()=>{delete db.rescheduleDrafts[jid];});
  if(rd&&db.rescheduleDrafts[jid]&&!/^(AGENDAR|MIS CITAS|ACEPTAR|CANCELAR)(?:\s|$)/.test(upper)){
   const a=eligible().find(x=>x.id===rd.id&&x.start===rd.start);
   if(!a||upper==='SALIR'){write(()=>{delete db.rescheduleDrafts[jid];});reply='Reprogramación cerrada. No se cambió tu reserva desde este asistente.';}
   else if(agentExecution==='DATA'&&/\b(?:mejor|cambia|prefiero|corregir)\b/.test(natural)){
    const date=booking.dateAnswer(body,today(now()))||rd.date,hour=booking.hourAnswer(body);
    const slots=rebookSlots(a,date);
    write(()=>{delete rd.offerAt;delete rd.offerId;rd.date=date;rd.hour=slots.includes(hour)?hour:'';rd.stage=rd.hour?'confirm':slots.length?'hour':'date';rd.at=now();});
    reply=rd.hour?'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.':
     slots.length?'Horarios disponibles '+date+': '+slots.join(' · ')+'\n'+prompt.hour:'No hay horarios disponibles. Elige otra fecha.';
   }
   else if(rd.stage==='date'){const date=dates(text),slots=rebookSlots(a,date);if(!slots.length)reply='No hay horarios disponibles. Elige otra fecha.';else{write(()=>{rd.date=date;rd.stage='hour';rd.at=now();});reply='Horarios disponibles '+date+':\n'+slots.join(' · ')+'\n¿Cuál prefieres?';}}
   else if(rd.stage==='hour'){const hour=manage.hourInput(text);if(!rebookSlots(a,rd.date).includes(hour))reply='Horario no disponible. Elige otro o escribe SALIR.';else{write(()=>{rd.hour=hour;rd.stage='confirm';rd.at=now();delete rd.offerAt;delete rd.offerId;});reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+hour+'? Responde SI o NO.';}}
   else if(bookingConsent(body)&&(!rd.offerAt||!currentConfirmation(m,rd.offerAt,rd.offerId))){
    reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+rd.hour+'? Responde sí o no.';
   }
   else if(bookingConsent(body)){try{reschedule(a,rd.date,rd.hour,rd.start,false);write(()=>{delete db.rescheduleDrafts[jid];});reply='¡Listo! Cita reagendada para '+a.pet+' · '+a.date+' '+clock(a.start)+'. Código: '+appointmentCode(a)+'.';}catch{write(()=>{rd.stage='date';rd.at=now();});reply='El horario cambió. Tu reserva anterior sigue vigente; elige otra fecha.';}}
   else if(natural==='no'){write(()=>{rd.stage='date';rd.at=now();});reply='Elige otra fecha. Tu reserva anterior sigue vigente.';}else reply='Responde SI para confirmar, NO para elegir otro día o SALIR.';
   await send(sock,jid,reply);return true;
  }
  let command=upper.match(/^(ACEPTAR)\s+(PET-[A-F0-9]{8})$/);
  const numbered=natural.match(/^aceptar\s+(\d+)$/);
  if(!command&&numbered){const choice=db.acceptChoices[jid],id=choice?.ids[Number(numbered[1])-1];if(choice&&now()-choice.at<DAY&&id)command=['','ACEPTAR',id];else{await send(sock,jid,'Escribe ACEPTAR para ver tus propuestas disponibles.');return true;}}
  if(!command&&/^(aceptar|acepto|acepto la cotizacion|confirmo la cita|si acepto|dale confirmo|de una confirmo)$/.test(natural)){
   const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='quoted'&&a.start>now()).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   if(candidates.length===1)command=['','ACEPTAR',candidates[0].id];
   else if(candidates.length>1){write(()=>{db.acceptChoices[jid]={ids:candidates.map(a=>a.id),at:now()};});await send(sock,jid,'Tienes varias propuestas. ¿Cuál deseas aceptar?\n'+candidates.map((a,i)=>(i+1)+'. '+a.pet+' · '+a.date+' '+clock(a.start)+' · '+a.service+' · $'+a.price).join('\n')+'\nResponde ACEPTAR 1, ACEPTAR 2, etc.');return true;}
   else{await send(sock,jid,'No tienes propuestas pendientes de aceptar. Escribe MIS CITAS para consultar tus reservas.');return true;}
  }
  if(!command&&!draft(jid)){
   const intent=/^(quiero cancelar mi cita|cancela mi cita|necesito cancelar la cita|no puedo asistir cancela mi cita)$/.test(natural)?'CANCELAR':null;
   if(intent){const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&(intent==='ACEPTAR'?a.status==='quoted':['review','quoted','confirmed'].includes(a.status)));
    if(intent==='ACEPTAR'&&candidates.length===1)command=['',intent,candidates[0].id];
    else {reply=candidates.length?candidates.map(a=>a.pet+' · '+a.date+' '+clock(a.start)+' · '+intent+' '+a.id).join('\n'):'No tienes citas que coincidan.';
     await send(sock,jid,reply);return true;}
   }
  }
  if(command){
   const a=db.appointments[command[2]];
   if(!a||a.jid!==jid)reply='No encontré esa cita para tu cuenta.';
   else if(a.status==='confirmed')reply='Tu cita '+a.id+' ya está confirmada.';
   else if(a.status!=='quoted'||a.start<=now())reply='La cotización no está disponible. Contacta a la peluquería.';
   else if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))reply='El turno ya no está disponible. Contacta a la peluquería.';
   else {acceptQuote(a,jid);reply='¡Listo! Cita confirmada 🐾\n'+a.pet+' · '+a.date+' '+clock(a.start)+'\nCódigo: '+appointmentCode(a)+'\nValor estimado: $'+a.price+' COP, sujeto a valoración presencial. Te informaremos de cualquier cambio antes del servicio.\nPara otra cita escribe AGENDAR; para cambiarla, REAGENDAR; para consultar o cancelar, MIS CITAS.\n'+messages().closing;}
  }else if(upper==='MIS CITAS'||upper==='CANCELAR'||/^(mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|no puedo ir)$/.test(natural)){
   const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
   reply=rows.length?rows.map(a=>appointmentCode(a)+' · '+a.pet+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end)+' · '+statusLabel[a.status]+(a.status==='quoted'?'\n$'+a.price+' COP · ACEPTAR '+a.id:'')+'\nCANCELAR '+a.id).join('\n\n'):'No tienes citas activas.';
  }else if(upper==='SALIR'){
   write(()=>{delete db.drafts[jid];});reply='Solicitud cerrada. Escribe AGENDAR cuando quieras comenzar.\n'+messages().closing;
  }else if(!draft(jid)&&/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural)){
   const i=manage.serviceIndex(text,db.settings.services),svc=db.settings.services[i],entries=svc?db.priceCatalog.filter(x=>x.service===svc.name):[];
   reply=(svc?'Para '+svc.name.toLowerCase()+':\n':'')+(entries.length?entries.slice(0,12).map(x=>x.breed+' precio de referencia '+x.price+' COP').join('\n')+'\n':'')+'El precio final depende del tamaño, estado del pelo y valoración. Si quieres sacar una cita, dime AGENDAR o que necesitas un turno.';
  }else if((m.message?.ephemeralMessage?.message||m.message||{}).imageMessage&&draft(jid)?.stage!=='photo'){
   // Media re-delivery with a different WhatsApp message ID must not advance a later step.
   return true;
  }else if(upper==='AGENDAR'||!draft(jid)){
   if(upper==='AGENDAR'||/^(hola(?: buenas(?: tardes| noches)?| buenos dias)?|buen[oa]s|buenos dias|buen dia|que mas|holi|buenas tardes|buenas noches)$/.test(natural)||/^(?:puedo|podria|me puedes|me podrias|quiero|quisiera|necesito) (?:agendar|reservar|sacar|programar|solicitar)(?: una? (?:cita|turno))?(?: por favor)?$/.test(natural)||/^(?:tienen|hay) (?:citas|turnos|cupos)(?: disponibles)?$/.test(natural)||(!questionLike&&!/\b(no quiero|no necesito|no puedo|cancelar|reagendar|reprogramar|anular)\b/.test(natural)&&/\b(cita|agendar|turno|banar|banito|bano|peluquear|motilar)\b/.test(natural))){
    write(()=>{db.drafts[jid]={stage:'count',updated:now()};});reply=messages().welcome+'\n¿Para cuántas mascotas deseas solicitar servicio? Responde del 1 al 6. Escribe SALIR si quieres parar.\nDespués te indicaré cómo enviarnos los datos (Copia y pega el formato cuando aparezca).';
   }else {
    const plan=!classified?await aiPlan():null;
    const canonical={BOOK:'AGENDAR',LOCATION:'Dónde están ubicados',BATH:'Qué incluye el baño',DURATION:'Cuánto demora el servicio',PRODUCTS:'Qué productos utilizan',CATALOG:'Ustedes venden productos',STATUS:'Cómo está mi mascota'}[plan?.intent];
    if(canonical&&!db.inbox[jid]?.manual)return handleInner(m,sock,canonical,true);
    if(plan?.intent==='CANCEL'||plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
    if(plan?.intent==='RESTART')return handleInner(m,sock,'AGENDAR',true);
    if(plan?.intent==='THANKS'){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
    if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
    router.clarify();
    if(intelligence.enabled?.()&&!testMode){await send(sock,jid,'¿Quieres solicitar una cita, consultar nuestros servicios, conocer precios de referencia o revisar el estado de tu mascota? Si necesitas ayuda personalizada, escribe ENCARGADO. 🐾');return true;}
    await handoff(sock,jid,'Mensaje no reconocido');return true;}
   }else{
    // Do not save an unresolved question as customer data.
    const stage=draft(jid).stage;
    const expectedQuestion=(['date','splitDate'].includes(stage)&&!!dates(text))||(['hour','splitHour'].includes(stage)&&!!booking.hourAnswer(text))||(['service','returnService'].includes(stage)&&!!serviceAt(manage.serviceIndex(text,db.settings.services)));
    // The form is a local handler only when its input is actually a form.
    // Free-form messages, even without a question mark, need arbitration.
    const hasFormFields=/(?:^|\n)\s*\**\s*(?:nombre del cliente|nombre completo|cliente|tel[eé]fono|celular|nombre de la mascota|mascota|raza|especie(?: \(perro\/gato\))?|tama[nñ]o|servicio)\s*\**\s*:/i.test(String(body||''));
    const ordinaryForm=stage==='intake'&&hasFormFields;
    const strictService=['service','returnService'].includes(stage)&&(/^\d+$/.test(text)||db.settings.services.some(x=>manage.norm(x.name)===natural));
    const invalidInput=mediaKind(media)==='text'&&(
     stage==='intake'&&!ordinaryForm||
     stage==='count'&&!/^(?:[1-6]|un|una|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)&&!hasFormFields||
     ['returnPet','petChoice'].includes(stage)&&!/^\d+$/.test(text)||
     ['returnService','service'].includes(stage)&&!strictService&&!/^(?:nueva mascota|otra mascota|registrar otra mascota|bano|banito|banar|bano y corte|corte de unas)$/.test(natural)||
     stage==='photo'||
     ['date','splitDate'].includes(stage)&&!dates(text)||
     ['hour','splitHour'].includes(stage)&&!booking.hourAnswer(text)||
     ['owner','pet','breed','size','phone','observations'].includes(stage)&&/^(?:quiero|quisiera|necesito|puedo|podria|me puedes|me podrias|no quiero|no necesito|ayuda|consultar|saber|como|donde|cuando|que|cual|cuanto)\b/.test(natural)||
     stage==='confirm'&&!/^(?:si|si porfa|si por favor|dale|listo|de una|confirmo|hagale|esta bien|perfecto|no|no gracias|cambiar horario|otra hora)$/.test(natural)
    );
    if(!classified&&((questionLike&&!expectedQuestion)||invalidInput)){
     const plan=await aiPlan(body,{control:true});
     const queries={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?'};
     if(queries[plan?.intent])return handleInner(m,sock,queries[plan.intent],true);
     if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
     if(plan?.intent==='GREETING'||plan?.intent==='THANKS'){await send(sock,jid,'Tu solicitud sigue abierta. Puedes continuar, consultar algo o escribir SALIR para cerrarla.');return true;}
     if(plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
     if(plan?.intent==='CANCEL'){const rows=scheduled();await send(sock,jid,'Puedo ayudarte a cancelar. Para cerrar la solicitud incompleta escribe SALIR.'+(rows.length?' Para cancelar una cita registrada, elige su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'): ' No tienes citas registradas activas.'));return true;}
     if(plan?.intent==='RESTART'){await send(sock,jid,'¿Deseas descartar la solicitud actual y empezar otra? Escribe REINICIAR para confirmarlo. Las citas registradas no se modificarán.');return true;}
     if(plan?.intent==='BOOK'){await send(sock,jid,'Tienes una solicitud de cita en curso. ¿Quieres continuar con ella o comenzar otra desde cero? Escribe REINICIAR para comenzar de nuevo.');return true;}
     router.clarify();await send(sock,jid,'No quiero confundir tu mensaje con los datos de tu cita. ¿Qué necesitas hacer: continuar la solicitud, consultar algo, reiniciar o cancelarla? Escribe ENCARGADO si prefieres atención personalizada.');return true;
    }
    const d=structuredClone(draft(jid)),next=(stage)=>{delete d.offerAt;delete d.offerId;delete d.pendingPlan;d.stage=stage;d.updated=now();write(()=>{db.drafts[jid]=d;});};
   function startMember(){
    const owner=Object.values(db.owners).find(x=>x.jid===jid),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&!d.members.some(x=>x.petUid===p.uid)):[];
    const n=d.members.length+1;
    if(owner){d.owner=owner.name;d.phone=owner.phone;}
    if(!d.newPetSelected&&pets.length===1&&d.count===1){const pet=pets[0];d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');return 'Hola '+owner.name+' 🐾. ¿Qué servicio deseas para '+pet.name+'?\n'+services()+'\nSi deseas registrar otra mascota, escribe NUEVA MASCOTA.';}
    if(!d.newPetSelected&&pets.length){d.petChoices=pets.map(p=>p.uid);next('returnPet');return 'Mascota '+n+' de '+d.count+': selecciona una mascota registrada:\n'+pets.map((p,i)=>(i+1)+'. '+p.name+' · '+p.breed).join('\n')+'\n0. Registrar otra mascota';}
    if(agentExecution){d.agentAwait=nextIntake(d);next('intake');return 'Mascota '+n+' de '+d.count+'\n'+intakeQuestion(d.agentAwait);}
    next('intake');return 'Mascota '+n+' de '+d.count+'\n'+(d.owner&&d.phone?intakeForm().replace('Nombre del cliente:\nTeléfono:\n',''):intakeForm());
   }
   function finishMember(){
    d.members??=[];for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}const member={owner:d.owner,phone:d.phone,pet:d.pet,petUid:d.petUid,breed:d.breed,size:d.size,species:d.species,sex:d.sex,service:d.service,photo:d.photo,observations:d.observations};
    if(Number.isInteger(d.editMemberIndex)){d.members[d.editMemberIndex]=member;delete d.editMemberIndex;}else d.members.push(member);
    if(d.members.length<(d.count||1)){
     for(const k of ['pet','petUid','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','newPetSelected'])delete d[k];
     return startMember();
    }
    if(d.plan){
     d.separate=d.plan.separate===true&&d.members.length>1;
     if(d.separate){d.requests=Array.from({length:d.members.length},(_,i)=>({...d.plan.requests?.[i]}));d.scheduleIndex=0;return nextSplit();}
     d.date=d.plan.date;d.hour=d.plan.hour;
     if(d.date&&available(d.date,bookingMinutes(d)).length){
      const slots=available(d.date,bookingMinutes(d));
      if(!d.hour&&Array.isArray(d.plan.hourChoices)){
       const valid=d.plan.hourChoices.filter(h=>slots.includes(h));
       if(valid.length===1)d.hour=valid[0];
      }
      if(d.hour&&slots.includes(d.hour)){next('confirm');return bookingSummary(d);}
      next('hour');return 'Disponibilidad '+d.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;
     }
    }
    next('date');return dateOptions(d);
   }
   function nextSplit(){
    for(let i=d.scheduleIndex||0;i<d.members.length;i++){
     d.scheduleIndex=i;const p=d.requests[i],name=d.members[i].pet;
     if(!p.date||!splitSlots(d,i,p.date).length){p.hour='';next('splitDate');return '¿Qué fecha deseas para '+name+'? Indica hoy, mañana o una fecha AAAA-MM-DD.';}
     const slots=splitSlots(d,i,p.date);
     if(!slots.includes(p.hour)){p.hour='';next('splitHour');return 'Horarios disponibles para '+name+' · '+p.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;}
    }
    next('confirm');return bookingSummary(d);
   }
   function continueIntake(){
    const missing=nextIntake(d);
    if(missing){d.agentAwait=missing;next('intake');return intakeQuestion(missing);}
    delete d.agentAwait;
    if(!d.photo&&!d.petUid){next('photo');return prompt.photo;}
    if(!Object.hasOwn(d,'observations')){next('observations');return prompt.observations;}
    return finishMember();
   }
   if(agentExecution==='PATCH'||agentExecution==='DATA'&&d.stage==='correctionPet'){
    let extracted=extractIntake(body,db.settings.services,today(now()));
    // A singular pet profile describes one member, not a reduction of an existing group.
    if(d.count>1&&extracted.count===1&&extracted.patch.pet&&!extracted.correction)delete extracted.count;
    if(d.stage==='correctionPet'){
     extracted=d.pendingCorrection;
     const keepCount=extracted.count<d.members.length?extracted.count:1;
     const names=text.split(/\s+y\s+|[,;]+/i).map(manage.norm).filter(Boolean);
     const indices=names.map(name=>d.members.findIndex(x=>manage.norm(x.pet)===name));
     if(indices.length!==keepCount||new Set(indices).size!==keepCount||indices.some(index=>index<0)){
      await send(sock,jid,'Indica '+keepCount+' nombre(s) de la lista: '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     if(extracted.count<d.members.length){
      d.members=indices.map(index=>d.members[index]);
      delete d.plan?.requests;delete d.plan?.separate;delete d.requests;delete d.separate;
     }else d.editMemberIndex=indices[0];
     delete d.pendingCorrection;
    }
    const {patch,clear,schedule,replacement,count,invalidCount,separate,requests,ambiguousHour}=extracted;
    if(invalidCount){await send(sock,jid,'Puedo gestionar entre una y seis mascotas. ¿Cuántas deseas agendar?');return true;}
    d.members??=[];
    const previousCount=d.count||1;
    if(count&&count<d.members.length){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Qué '+count+' mascota(s) deseas conservar? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    const needsPetSelection=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    if(needsPetSelection&&d.members.length>1&&d.members.length>=previousCount&&!Number.isInteger(d.editMemberIndex)){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    d.count=count||previousCount;
    d.plan={...(d.plan||{}),date:d.date||d.plan?.date,hour:d.hour||d.plan?.hour,...schedule};
    if(ambiguousHour&&!schedule.hour){
     delete d.plan.hour;
     d.plan.hourChoices=ambiguousHour;
    }else if(schedule.hour)delete d.plan.hourChoices;
    if(separate){d.plan.separate=true;d.plan.requests=requests;}
    else if(d.separate&&d.requests)d.plan.requests=structuredClone(d.requests);
    delete d.date;delete d.hour;
    const petFields=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    const own=Object.values(db.owners).find(x=>x.jid===jid);
    if(!d.owner&&own)d.owner=own.name;
    if(!d.phone&&own)d.phone=own.phone;
    const complete=d.members.length>=d.count||d.members.length>=previousCount;
    if(complete&&petFields){
     if(d.members.length>1&&!Number.isInteger(d.editMemberIndex)){
      d.pendingCorrection=extracted;next('correctionPet');
      await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     d.editMemberIndex??=0;Object.assign(d,d.members[d.editMemberIndex]);
    }
    for(const k of ['owner','phone'])if(patch[k]||clear.includes(k)){
     for(const x of d.members)if(patch[k])x[k]=patch[k];else delete x[k];
    }
    if(replacement&&!patch.pet||patch.pet&&manage.norm(patch.pet)!==manage.norm(d.pet)){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','petChoices','agentAwait'])delete d[k];
     d.newPetSelected=true;
    }
    for(const k of clear)delete d[k];
    Object.assign(d,patch);
    if(d.pet&&!d.petUid&&own&&!d.newPetSelected){
     const known=Object.values(db.pets).filter(x=>x.ownerUid===own.uid&&manage.norm(x.name)===manage.norm(d.pet));
     if(known.length===1){
      const p=known[0];d.petUid=p.uid;
      for(const k of ['breed','species','sex','size'])d[k]||=p[k];
     }
    }
    if(complete&&!petFields&&d.count>previousCount){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','service','petChoices','newPetSelected'])delete d[k];
     await send(sock,jid,startMember());return true;
    }
    if(complete&&!petFields&&d.count<=previousCount){
     Object.assign(d,d.members.at(-1),patch);for(const k of clear)delete d[k];
     d.editMemberIndex=d.members.length-1;
    }
    await send(sock,jid,continueIntake());return true;
   }
   switch(d.stage){
    case 'count':{
     if(/^[1-6]$/.test(text)||/^(una?|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)){d.count=/^[1-6]$/.test(text)?Number(text):({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[natural];d.members=[];reply=startMember();break;}
     // Allow an existing client using the older complete text format to continue.
     if(!parseIntake(body).missing.length){d.count=1;d.members=[];Object.assign(d,parseIntake(body).data);next('photo');reply=prompt.photo;break;}
     if(!/^\d+$/.test(text))router.clarify();reply='¿Para cuántas mascotas? Responde del 1 al 6. Si necesitas más, escribe ENCARGADO.';break;
    }
    case 'returnPet':{
     if(text==='0'){next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const pet=db.pets[d.petChoices?.[Number(text)-1]];
     if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para otra mascota.';break;}
     d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');reply=services();break;
    }
    case 'returnService':{
     if(/^(nueva mascota|otra mascota|registrar otra mascota)$/.test(natural)){for(const k of ['petUid','pet','breed','size','species','sex','service','photo'])delete d[k];next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}
     d.service={...serviceAt(i)};d.observations='Cliente recurrente: confirmar condiciones actuales antes de valorar.';if(agentExecution&&!petSex(d.sex)){next('returnSex');reply=intakeQuestion('sex');break;}reply=finishMember();break;
    }
    case 'returnSex':{const sex=petSex(text);if(!sex){reply=intakeQuestion('sex');break;}d.sex=sex;reply=finishMember();break;}
    case 'intake':{if(agentExecution==='DATA'){
     const missing=collectIntake(d,body);if(missing){d.agentAwait=missing;next('intake');reply=intakeQuestion(missing);break;}
     reply=continueIntake();break;
    }const parsed=parseIntake((d.owner&&d.phone?'Nombre del cliente: '+d.owner+'\nTeléfono: '+d.phone+'\n':'')+body);if(parsed.missing.length){reply='Revisa estos datos: '+parsed.missing.join(', ')+'.\n'+intakeForm();break;}Object.assign(d,parsed.data);next('photo');reply=prompt.photo;break;}
    case 'owner':if(text.length<2){reply=prompt.owner;break;}d.owner=clean(text,100);next('phone');reply=prompt.phone;break;
    case 'phone':{const phone=manage.phone(text);if(!phoneRE.test(phone)){reply=prompt.phone;break;}d.phone=phone;const linked=Object.values(db.owners).find(x=>x.jid===jid);const matches=jid.endsWith('@s.whatsapp.net')&&phone===jid.split('@')[0]?Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===phone):[];const owner=linked||(matches.length===1?matches[0]:null);const pets=owner?Object.values(db.pets).filter(x=>x.ownerUid===owner.uid):[];if(pets.length){d.petChoices=pets.map(x=>x.uid);next('petChoice');reply='Selecciona tu mascota:\n'+pets.map((x,i)=>(i+1)+'. '+x.name+' · '+(x.breed||x.size)).join('\n')+'\n0. Registrar otra mascota';}else{next('pet');reply=prompt.pet;}break;}
    case 'petChoice':{if(text==='0'){next('pet');reply=prompt.pet;break;}const i=Number(text)-1,pet=db.pets[d.petChoices?.[i]];if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para registrar otra mascota.';break;}d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed||'';d.species=pet.species||'';next(d.breed?'size':'breed');reply=d.breed?prompt.size:prompt.breed;break;}
    case 'pet':if(text.length<1){reply=prompt.pet;break;}d.pet=clean(text,80);next('breed');reply=prompt.breed;break;
    case 'breed':if(text.length<2){reply=prompt.breed;break;}d.breed=clean(text,100);next('size');reply=prompt.size;break;
    case 'size':if(text.length<3){reply=prompt.size;break;}d.size=clean(text,200);next('photo');reply=prompt.photo;break;
    case 'photo':{
     const media=m.message?.ephemeralMessage?.message||m.message||{};
     if(!media.imageMessage||!downloadPhoto){reply=prompt.photo;break;}
     try{const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('format');
      const digest=crypto.createHash('sha256').update(b).digest('hex');
      if(d.photoDigest===digest&&d.photo)return true;
      d.photoDigest=digest;d.photo=crypto.randomUUID()+'.jpg';fs.writeFileSync(path.join(photos,d.photo),b,{flag:'wx',mode:0o600});
      if(agentExecution&&d.service){reply=continueIntake();}else if(d.service){next('observations');reply=prompt.observations;}else{next('service');reply=services();}
     }catch{reply='No pude guardar la foto. Envíala como imagen JPG de hasta 1 MB, no como documento.';}break;}
    case 'service':{const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}d.serviceIndex=i;d.service={...serviceAt(i)};next('observations');const price=db.priceCatalog.find(x=>x.breed.toLocaleLowerCase('es')===(d.breed||'').toLocaleLowerCase('es')&&x.service===d.service.name)?.price;reply=(price==null?'':'Precio de referencia: $'+price+' COP, sujeto a valoración.\n')+prompt.observations;break;}
    case 'observations':if(!text){reply=prompt.observations;break;}d.observations=clean(text,500);reply=finishMember();break;
    case 'splitDate':{
     const i=d.scheduleIndex,date=dates(text),slots=splitSlots(d,i,date);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. Indica otra fecha para '+d.members[i].pet+'.';break;}
     d.requests[i]={date,hour:''};next('splitHour');reply='Horarios para '+d.members[i].pet+' · '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;
    }
    case 'splitHour':{
     const i=d.scheduleIndex,p=d.requests[i],hour=booking.hourAnswer(text);
     if(!splitSlots(d,i,p.date).includes(hour)){reply='Ese horario no está disponible o es ambiguo. '+prompt.hour;break;}
     p.hour=hour;d.scheduleIndex=i+1;reply=nextSplit();break;
    }
    case 'date':{
     const date=dates(text),slots=available(date,bookingMinutes(d),'',false,jid);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. '+dateOptions(d);break;}
     d.date=date;next('hour');reply='Disponibilidad '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;}
    case 'hour':{
     const hour=booking.hourAnswer(text);if(!available(d.date,bookingMinutes(d),'',false,jid).includes(hour)){reply='Ese horario no está disponible o falta indicar a. m. / p. m. '+prompt.hour;break;}
     d.hour=hour;next('confirm');reply=bookingSummary(d);break;}
    case 'confirm':
     if(bookingConsent(body)&&(!d.offerAt||!currentConfirmation(m,d.offerAt,d.offerId))){reply=bookingSummary(d);break;}
     if(bookingConsent(body)){try{const rows=create(d,jid);reply='Solicitud '+rows.map(a=>appointmentCode(a)).join(', ')+' recibida. Reservamos provisionalmente el turno; la peluquería revisará tu foto y enviará una cotización. Aún no es una cita confirmada.';}catch{if(d.separate){d.scheduleIndex=0;reply='Algún horario cambió. '+nextSplit();}else{next('date');reply='Ese turno ya no está disponible. '+dateOptions(d);}}}
     else if(['no','no gracias','cambiar horario','otra hora'].includes(natural)){if(d.separate){d.scheduleIndex=0;d.requests=d.members.map(()=>({date:'',hour:''}));reply=nextSplit();}else{next('date');reply=dateOptions(d);}}else reply=prompt.confirm;break;
    default:write(()=>{delete db.drafts[jid];});reply='Escribe AGENDAR para volver a comenzar.';
   }
  }
  await send(sock,jid,prefix+reply);return true;
  }finally{router.finish();}
 }
 function handle(m,sock,body){const task=chain.then(()=>handleInner(m,sock,body));chain=task.catch(()=>{diagnostic('tool_error');diagnostic('unanswered');});return task;}
 async function tick(sock,getSocket=()=>sock){
  if(busyTick||!sock)return;busyTick=true;
  try{
   expire();const at=now(),day=today(at);
   for(const o of Object.values(db.staffOutbox)){if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}if(o.state!=='queued')continue;if(!getSocket())break;write(()=>{o.state='sending';});try{await send(sock,o.jid,o.text);write(()=>{o.state='sent';o.sentAt=now();});}catch{write(()=>{o.state='uncertain';});}break;}
   if(!db.settings.enabled)return;
   // Schedule at configured local time one calendar day before. Do not send after start/cancellation.
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.date===shift(day,1)&&at>=instant(day,db.settings.reminder)&&a.start>at&&!db.outbox[a.id+':reminder']){
    write(()=>queue(a,'reminder','🐾 Recordatorio TARS Pet: mañana '+a.date+' a las '+clock(a.start)+' tienes la cita '+a.id+' de '+a.pet+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.start>at&&a.start-at<=120*MIN&&!db.outbox[a.id+':reminder2h']){
    write(()=>queue(a,'reminder2h','🐾 Recordatorio TARS Pet: tu cita '+a.id+' de '+a.pet+' es hoy a las '+clock(a.start)+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const o of Object.values(db.outbox)){
    if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}
    if(o.state!=='queued')continue;
    const a=db.appointments[o.appointment];
    if(!a||(o.type.startsWith('rebook-proposal:')&&(a.status!=='confirmed'||!a.rebookProposal||o.type!=='rebook-proposal:'+a.rebookProposal.id||a.rebookProposal.expiresAt<=at))||(o.type.startsWith('reschedule:')&&(a.status!=='confirmed'||o.type!=='reschedule:'+a.reschedules?.length))||(o.type==='quote'&&(a.status!=='quoted'||a.start<=at))||(o.type==='reminder'&&(a.status!=='confirmed'||a.date!==shift(day,1)))||(o.type==='reminder2h'&&(a.status!=='confirmed'||a.start<=at))){write(()=>{o.state='skipped';});continue;}
    if(!jidRE.test(o.jid||'')){write(()=>{o.state='skipped';});continue;}
    if(!getSocket())break;
    write(()=>{o.state='sending';});
    try{await send(sock,o.jid,o.body);write(()=>{o.state='sent';o.sentAt=now();});}
    catch{write(()=>{o.state='uncertain';});}
    break;
   }
  }finally{busyTick=false;}
 }
 return {handle,tick,admin,list,available,settings:()=>structuredClone(db.settings)};
}
module.exports={createPet,today,shift,instant,defaults,petReceipt};
+a.price+' COP':'')).join('\n\n'):'No tienes citas que coincidan con la consulta.'};
   }
   if(tool==='review_quote'){
    const a=db.appointments[args.id];
    if(!a||a.jid!==jid||a.status!=='quoted'||a.start<=now()||!Number.isSafeInteger(a.price))return reject('No hay cotización vigente para esta cita');
    return propose('quote',{id:a.id,start:a.start,price:a.price,minutes:a.minutes,updated:a.updated},'Cotización: '+appointmentDetails(a)+' · 
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    if(!Array.isArray(args.ids)||!args.ids.length||args.ids.length>6||new Set(args.ids).size!==args.ids.length)return reject('Identifica las citas');
    const rows=args.ids.map(id=>db.appointments[id]);
    if(rows.some(a=>!a||a.jid!==jid||!['review','quoted','confirmed'].includes(a.status)||a.start<=now()))return reject('Cita no cancelable o no autorizada');
    return propose('cancel',{rows:rows.map(a=>({id:a.id,start:a.start,status:a.status}))},'¿Confirmas cancelar estas citas?\n'+rows.map(appointmentDetails).join('\n'));
   }
   if(tool==='review_rebook'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    const a=db.appointments[args.id];if(!a||a.jid!==jid||a.status!=='confirmed'||a.start<=now()||!rebookSlots(a,args.date).includes(args.hour))return reject('Cita o horario no disponible');
    return propose('rebook',{id:a.id,start:a.start,date:args.date,hour:args.hour},'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+args.date+' a las '+args.hour+'?');
   }
   if(tool==='confirm'){
    const pending=session().pending;
    if(!exactConsent||!pending?.offerId||now()-pending.at>10*MIN||!currentConfirmation(m,pending.at,pending.offerId))return reject('Se necesita confirmación explícita de la propuesta vigente');
    if(pending.kind==='booking'){
     const d=structuredClone(db.drafts[jid]);if(!d||JSON.stringify(d)!==pending.data.snapshot)return reject('La solicitud cambió; vuelve a revisarla');
     for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}
     const rows=create(d,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Solicitud recibida: '+rows.map(appointmentCode).join(', ')+'. Pendiente de valoración y cotización; aún no es una cita confirmada.'};
    }
    if(pending.kind==='cancel'){
     const rows=pending.data.rows.map(x=>({expected:x,a:db.appointments[x.id]}));
     if(rows.some(({a,expected})=>!a||a.jid!==jid||a.start!==expected.start||a.status!==expected.status||a.start<=now()))return reject('La cita cambió; revisa de nuevo');
     write(()=>{for(const {a} of rows)cancel(a);delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Citas canceladas: '+rows.map(({a})=>appointmentDetails(a)).join('\n')};
    }
    if(pending.kind==='rebook'){
     const p=pending.data,a=db.appointments[p.id];if(!a||a.jid!==jid)return reject('Cita no autorizada');
     reschedule(a,p.date,p.hour,p.start,false);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita reagendada: '+appointmentDetails(a)};
    }
    return reject('Operación no autorizada');
   }
   if(tool==='discard_draft'){
    if(!/^(?:quiero |deseo |necesito )?(?:cancelar|cancela|cerrar|descartar|salir|abandonar)(?: (?:la|mi|esta|solicitud|proceso|borrador))*$/i.test(manage.norm(text)))return reject('Confirma si quieres cerrar únicamente la solicitud');
    write(()=>{delete db.drafts[jid];const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
    return {ok:true,terminal:true,verifiedText:'Solicitud incompleta cerrada. Tus citas registradas no cambian.'};
   }
   if(tool==='handoff'){write(()=>{const x=db.inbox[jid];if(x){x.manual=true;x.needsAttention=true;x.attentionReason='Solicitud de atención humana';}});return {ok:true,terminal:true,verifiedText:'Un encargado te atenderá personalmente.'};}
   return reject('Herramienta no autorizada');
  };
  if(/^(?:no|no gracias|no confirmo|no quiero confirmar)$/i.test(manage.norm(text)))write(()=>{const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const offeredTools=exactConsent&&session().pending?.offerId?{confirm:tools.confirm}:tools;
  const result=await runAgent({intelligence,kind:'pet',scope:jid,message:media.imageMessage?'[El cliente adjuntó una foto en este mensaje] '+text:text,history:session().history||[],state,tools:offeredTools,execute});
  // Synthetic laboratory: expose tool outcomes, not provider credentials.
  console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error,missing})=>({tool,ok,error,missing}))}));
  const sent=await send(sock,jid,result.text);
  write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.history=[...(s.history||[]),{role:'user',text:text||'[imagen]'}, {role:'assistant',text:result.text}].slice(-24);if(s.pending&&!s.pending.offerId&&result.results.some(r=>r.ok&&r.verifiedText&&r.terminal))s.pending.offerId=sent?.key?.id||null;});
  return true;
 }

 async function handleInner(m,sock,body,classified=false,prefix='',agentExecution=''){
  const jid=m.key?.remoteJid;if(m.key?.fromMe||!jidRE.test(jid||''))return false;
  const received=Number(m.messageTimestamp);
  if(!classified&&received>0&&(now()/1000-received>600||received-now()/1000>120))return true;
  expire();
  const text=clean(body,500),upper=text.toUpperCase(),natural=manage.norm(text),mid=m.key.id?jid+'|'+m.key.id:'';
  if(!classified&&mid&&db.seen[mid])return true;
  // Mark before sending: duplicate delivery cannot create duplicate appointments.
  if(!classified)write(()=>{if(mid){db.seen[mid]=now();const keys=Object.keys(db.seen);for(const k of keys.slice(0,Math.max(0,keys.length-2000)))delete db.seen[k];}logMessage(jid,'in',text||((m.message?.ephemeralMessage?.message||m.message||{}).audioMessage?'[Nota de voz: revisar en WhatsApp]':'[Adjunto]'));});
  if(!db.settings.enabled||db.inbox[jid]?.manual){if(!classified)diagnostic(db.inbox[jid]?.manual?'manual':'disabled');return true;}
  const media=m.message?.ephemeralMessage?.message||m.message||{};
  if(!classified&&autonomousLab)return autonomousHandle(m,sock,body,jid,media);
  if(!classified&&(commercialSpeech(body)!=='statement'||db.cancelChoices[jid]&&negativeConfirmation.test(natural))&&await cancellation(sock,jid,String(body||''),m))return true;
  if(!classified&&!testMode&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){diagnostic('disabled');await send(sock,jid,UNAVAILABLE);return true;}
  if(!classified&&!testMode&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function')return agentHandle(m,sock,body,jid,media);
  const router=createTurnRouter(intelligence,'pet',{scope:jid,stage:draft(jid)?.stage||'idle',media:mediaKind(media),test:testMode||classified});
  let appliedPlan=null;
  const aiPlan=async(raw=body,options={})=>{const plan=await router.ask(raw,options);if(plan&&!appliedPlan){sock=conversationSocket(sock,[jid],plan);appliedPlan=plan;}return plan;};
  try{
  if(!agentExecution&&await cancellation(sock,jid,String(body||''),m))return true;
  if(media.audioMessage){await handoff(sock,jid,'Nota de voz pendiente de revisar en WhatsApp');return true;}
  // Explicit conversation controls take priority over any data-entry state.
  // Closing a draft never cancels a confirmed appointment, and vice versa.
  const controlText=natural.replace(/[¿?¡!.,]/g,'').trim();
  const current=draft(jid);
  const restart=/^(?:quiero |quisiera |necesito |puedo )?(?:agendar|reservar|empezar|comenzar|reiniciar|volver a agendar|volver a empezar|volver a comenzar)(?: (?:una cita|la cita|la solicitud|una reserva|la reserva|nuevamente|de nuevo|desde cero|otra vez|todo|por favor|porfa)){1,6}$/.test(controlText)&&/\b(?:desde cero|de nuevo|nuevamente|otra vez|reiniciar)\b/.test(controlText)||/^(?:reiniciar|empezar de cero|nueva cita|nueva reserva)$/.test(controlText);
  const stop=/^(?:quiero |quisiera |necesito |deseo |por favor )?(?:cancelar|cancela|anular|anula|cerrar|abandonar)(?: (?:mi|la|esta|el|una|solicitud|reserva|cita|proceso|todo|por favor|porfa)){0,8}$/.test(controlText)||/^(?:salir|no quiero continuar|ya no quiero agendar|no deseo continuar|no quiero la cita)$/.test(controlText);
  const scheduled=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
  const closeDraft=()=>write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
  if(current&&restart){closeDraft();return handleInner(m,sock,'AGENDAR',true,'Listo, cerré la solicitud incompleta anterior. Tus citas registradas no cambian.\n',agentExecution);}
  if((current||db.rescheduleDrafts[jid])&&stop){
   const rows=scheduled();
   if(rows.length&&/\b(?:cita|reserva)\b/.test(controlText)&&!/\b(?:solicitud|proceso)\b/.test(controlText)){
    await send(sock,jid,'Tienes una solicitud en curso y citas registradas. Para cerrar solo la solicitud escribe SALIR. Para cancelar una cita registrada, indica su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'));return true;
   }
   closeDraft();await send(sock,jid,'Listo, cerré tu solicitud en curso. No se canceló ninguna cita registrada. Puedes escribir AGENDAR cuando quieras comenzar de nuevo.');return true;
  }
  if(!current&&!db.rescheduleDrafts[jid]&&stop&&controlText!=='salir'){
   const rows=scheduled();await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar? Escribe el código indicado:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'):'No tienes citas activas ni solicitudes pendientes. Puedes iniciar una nueva cuando quieras.');return true;
  }
  if(current&&/^(?:hola(?: buenas(?: tardes| noches)?| buenos dias)?|buenos dias|buen dia|buenas tardes|buenas noches|buenas|holi|que mas)$/.test(controlText)){
   await send(sock,jid,'¡Hola! 🐾 Tienes una solicitud de cita en curso. Puedes continuar, hacerme una pregunta, escribir SALIR para cerrarla o REINICIAR para comenzar desde cero.');return true;
  }
  if(current&&/^(?:gracias|muchas gracias|mil gracias|perfecto gracias)$/.test(controlText)){await send(sock,jid,'¡Con gusto! 🐾 Tu solicitud sigue abierta.');return true;}
  // Read-only questions must not overwrite an active appointment draft.
  const questionLike=typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|me puedes|me podrias)\b/.test(natural));
  const info=db.botInfo,priceQuestion=/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural);
  const priceService=db.settings.services.filter(x=>natural.includes(manage.norm(x.name))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(priceQuestion&&!/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural)&&(!draft(jid)||questionLike||!['intake','observations'].includes(draft(jid).stage))){
   const candidates=info.ranges.filter(x=>(!priceService||x.service===priceService.name)&&(' '+natural+' ').includes(' '+manage.norm(x.breed)+' '));
   const best=candidates.reduce((n,x)=>Math.max(n,manage.norm(x.breed).length),0),ranges=candidates.filter(x=>manage.norm(x.breed).length===best).slice(0,4);
   const money=n=>'$ '+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
   await send(sock,jid,'El valor depende del tamaño y la condición del pelo de tu mascota. '+(ranges.length?'Para '+ranges.map(x=>x.breed+' · '+x.service+': '+money(x.min)+' a '+money(x.max)+' COP').join('\n')+'. ':'')+'Te invitamos a AGENDAR una cita para conocer el valor real tras la valoración.');return true;
  }
  if(/\b(asesor|encargad[oa]|persona real|atencion personalizada|hablar con alguien)\b/.test(natural)){await handoff(sock,jid,'Cliente solicita atención humana');return true;}
  let answer=null;
  if(/\b(donde estan|donde quedan|donde quedan ubicados|donde se ubican|ubicacion|direccion|ubicados|ubicadas|donde queda)\b/.test(natural)&&(!['intake','observations'].includes(draft(jid)?.stage)||questionLike)){if(info.address&&info.maps)answer=info.address+'\n'+info.maps;else{await handoff(sock,jid,'Consulta de ubicación sin configurar');return true;}}
  else if(/\b(incluye|incluido|incluyen)\b/.test(natural)&&/\b(bano|banito)\b/.test(natural)){if(info.bath)answer=info.bath;else{await handoff(sock,jid,'Consulta sobre baño');return true;}}
  else if(/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural))answer='El servicio suele tardar entre 1 y 2 horas, según el comportamiento y las condiciones de la mascota. Te avisaremos en cuanto esté lista.';
  else if(/\b(productos|champu|shampoo)\b/.test(natural)&&/\b(utilizan|usan|utiliza|usan|aplican)\b/.test(natural)){if(info.products)answer=info.products;else{await handoff(sock,jid,'Consulta sobre productos utilizados');return true;}}
  else if(/\b(puedo comprar|ustedes venden|ustedes manejan|venden|comprar)\b/.test(natural)){
   const products=Object.values(db.products||{}).filter(p=>p.active!==false&&p.stock>0).slice(0,30);
   answer=products.length?'Nuestro catálogo disponible:\n'+products.map(p=>p.name+' · $ '+String(p.price).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' COP').join('\n')+'\nUn encargado puede ayudarte a comprar.':null;
   if(!answer){await handoff(sock,jid,'Consulta de compra sin catálogo disponible');return true;}
  }else if((!draft(jid)||questionLike)&&/\b(list[oa]|recoger|como esta|como va)\b/.test(natural)&&/\b(perr[oa]|gat[oa]|mascota|peludit[oa])\b/.test(natural)){
   const latest=Object.values(db.appointments).filter(a=>a.jid===jid).sort((a,b)=>(b.updated??0)-(a.updated??0));
   const byPet=new Map();for(const a of latest)if(!byPet.has(a.petUid||a.pet))byPet.set(a.petUid||a.pet,a);
   const relevant=[...byPet.values()].filter(a=>['in_service','completed','delivered','confirmed'].includes(a.status));
   if(relevant.length)answer=relevant.map(a=>a.pet+': '+(statusLabel[a.status]||a.status)+(a.status==='in_service'?'. Está siendo atendida con cuidado; te avisaremos cuando termine.':a.status==='completed'?'. Ya puedes recogerla.':'')).join('\n');
   else{await handoff(sock,jid,'Consulta de estado de mascota sin servicio identificable');return true;}
  }
  if(answer!==null){await send(sock,jid,answer);return true;}
  if(!draft(jid)&&/^(gracias|muchas gracias|mil gracias|perfecto|ok|vale|entendido)$/.test(natural)){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
  let reply='';
  const plain=(!classified||agentExecution==='BOOK')&&!db.rescheduleDrafts[jid]&&!Object.keys(media).some(k=>/^(image|audio|video|document|location|contact|sticker)/.test(k));
  let naturalBooking=plain?booking.parseBooking(body,today(now()),agentExecution==='BOOK'):null,attemptedProjection=false;
  if(plain&&!classified&&!naturalBooking&&!draft(jid)){
   const projected=booking.intentProjection(body,today(now()));
   if(projected){attemptedProjection=true;const intent=(await aiPlan(projected))?.intent;if(intent==='BOOK')naturalBooking=booking.parseBooking(body,today(now()),true);}
  }
  if(plain&&natural==='nueva solicitud'&&draft(jid)?.pendingPlan){
   naturalBooking=draft(jid).pendingPlan;write(()=>{delete db.drafts[jid];});
  }
  if(naturalBooking&&draft(jid)&&draft(jid).stage!=='count'&&naturalBooking.count&&(naturalBooking.date||naturalBooking.requests?.some(x=>x.date||x.hour))){
   write(()=>{draft(jid).pendingPlan=naturalBooking;draft(jid).updated=now();});
   await send(sock,jid,'Tienes una solicitud en curso. Para iniciar la nueva solicitud con esos horarios, escribe NUEVA SOLICITUD. Si prefieres conservar la anterior, continúa enviando los datos que te pedí.');return true;
  }
  if(naturalBooking&&(!draft(jid)||draft(jid).stage==='count')){
   if(naturalBooking.unsupported){await send(sock,jid,'Puedo gestionar hasta 6 mascotas por solicitud. Indica una cantidad del 1 al 6 o escribe ENCARGADO.');return true;}
   const p=naturalBooking;
   if(p.count){
    const pre=p.separate?p.requests:p.date&&p.hour?[{date:p.date,hour:p.hour}]:[];
    const hints=pre.map((x,i)=>x.date&&x.hour?'Mascota '+(p.separate?i+1:'(s)')+' · '+x.date+' '+x.hour+' · '+(available(x.date,p.separate?90:p.count*90).includes(x.hour)?'cupo preliminar':'horario no disponible; buscaremos otro'):'').filter(Boolean);
    write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
    const intro='Entiendo que deseas solicitar servicio para '+p.count+' mascota(s).'+(hints.length?'\n'+hints.join('\n'):'')+'\nAún no hay reserva; validaremos la duración y disponibilidad al terminar los datos.\n';
    return handleInner(m,sock,String(p.count),true,intro,agentExecution?'DATA':'');
   }
   write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
   await send(sock,jid,'Entiendo que deseas una cita'+(p.date?' para '+p.date:'')+(p.hour?' a las '+p.hour:'')+(agentExecution?' . ¿Para cuántas mascotas? Puedes contarme el nombre y la raza en el mismo mensaje.':'. ¿Para cuántas mascotas? Responde del 1 al 6.'));return true;
  }
  const proposalReply=upper.replace(/^CAMBIAR FECHA\b/,'CAMBIAR CAMBIO').match(/^(ACEPTAR|RECHAZAR|CAMBIAR)\s+CAMBIO(?:\s+([A-F0-9]{8}))?$/);
   if(proposalReply){
    const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.expiresAt>now()&&(!proposalReply[2]||a.rebookProposal.id===proposalReply[2]));
    if(candidates.length!==1){await send(sock,jid,candidates.length?'Indica el código de la propuesta que deseas responder.':'No hay una propuesta de cambio vigente. Escribe MIS CITAS o REAGENDAR.');return true;}
    const a=candidates[0],p=a.rebookProposal;
    if(proposalReply[1]==='ACEPTAR'){
     try{reschedule(a,p.date,p.hour,p.fromStart,false,p.reason,'staff-proposal');reply='¡Listo! Cita reagendada: '+a.pet+' · '+a.date+' '+clock(a.start)+'.';}
     catch{reply='El nuevo horario ya no está disponible. Tu cita original se conserva; escribe REAGENDAR para elegir otra fecha.';}
    }else{
     write(()=>{delete a.rebookProposal;a.updated=now();if(proposalReply[1]==='CAMBIAR')db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});
     reply=proposalReply[1]==='CAMBIAR'?'Elige otra fecha para '+a.pet+'. Tu cita original sigue vigente.\n'+dateOptions({service:{minutes:a.minutes}},a.id):'Entendido. Conservamos tu cita original: '+a.date+' '+clock(a.start)+'. Si prefieres otro día, escribe REAGENDAR.';
    }
    await send(sock,jid,reply);return true;
   }
   const rebook=upper.match(/^REAGENDAR(?:\s+(PET-[A-F0-9]{8}))?$/);
  const eligible=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.start>now()).sort((a,b)=>a.start-b.start);
  if(rebook){
   const rows=eligible(),a=rebook[1]?rows.find(x=>x.id===rebook[1]):rows.length===1?rows[0]:null;
   if(a?.groupId){await handoff(sock,jid,'Reagendar reserva de varias mascotas');return true;}
   if(a){write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});reply='Vamos a reagendar a '+a.pet+'. Tu cita anterior se mantiene hasta confirmar el nuevo horario.\n'+dateOptions({service:{minutes:a.minutes}},a.id);}
   else reply=rows.length?'¿Cuál cita deseas reagendar?\n'+rows.map(x=>x.pet+' · '+x.date+' '+clock(x.start)+'\nREAGENDAR '+x.id).join('\n'):'No tienes citas confirmadas futuras para reagendar.';
   await send(sock,jid,reply);return true;
  }
  const rd=db.rescheduleDrafts[jid];
  if(rd&&(now()-rd.at>=DAY||upper==='AGENDAR'))write(()=>{delete db.rescheduleDrafts[jid];});
  if(rd&&db.rescheduleDrafts[jid]&&!/^(AGENDAR|MIS CITAS|ACEPTAR|CANCELAR)(?:\s|$)/.test(upper)){
   const a=eligible().find(x=>x.id===rd.id&&x.start===rd.start);
   if(!a||upper==='SALIR'){write(()=>{delete db.rescheduleDrafts[jid];});reply='Reprogramación cerrada. No se cambió tu reserva desde este asistente.';}
   else if(agentExecution==='DATA'&&/\b(?:mejor|cambia|prefiero|corregir)\b/.test(natural)){
    const date=booking.dateAnswer(body,today(now()))||rd.date,hour=booking.hourAnswer(body);
    const slots=rebookSlots(a,date);
    write(()=>{delete rd.offerAt;delete rd.offerId;rd.date=date;rd.hour=slots.includes(hour)?hour:'';rd.stage=rd.hour?'confirm':slots.length?'hour':'date';rd.at=now();});
    reply=rd.hour?'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.':
     slots.length?'Horarios disponibles '+date+': '+slots.join(' · ')+'\n'+prompt.hour:'No hay horarios disponibles. Elige otra fecha.';
   }
   else if(rd.stage==='date'){const date=dates(text),slots=rebookSlots(a,date);if(!slots.length)reply='No hay horarios disponibles. Elige otra fecha.';else{write(()=>{rd.date=date;rd.stage='hour';rd.at=now();});reply='Horarios disponibles '+date+':\n'+slots.join(' · ')+'\n¿Cuál prefieres?';}}
   else if(rd.stage==='hour'){const hour=manage.hourInput(text);if(!rebookSlots(a,rd.date).includes(hour))reply='Horario no disponible. Elige otro o escribe SALIR.';else{write(()=>{rd.hour=hour;rd.stage='confirm';rd.at=now();delete rd.offerAt;delete rd.offerId;});reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+hour+'? Responde SI o NO.';}}
   else if(bookingConsent(body)&&(!rd.offerAt||!currentConfirmation(m,rd.offerAt,rd.offerId))){
    reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+rd.hour+'? Responde sí o no.';
   }
   else if(bookingConsent(body)){try{reschedule(a,rd.date,rd.hour,rd.start,false);write(()=>{delete db.rescheduleDrafts[jid];});reply='¡Listo! Cita reagendada para '+a.pet+' · '+a.date+' '+clock(a.start)+'. Código: '+appointmentCode(a)+'.';}catch{write(()=>{rd.stage='date';rd.at=now();});reply='El horario cambió. Tu reserva anterior sigue vigente; elige otra fecha.';}}
   else if(natural==='no'){write(()=>{rd.stage='date';rd.at=now();});reply='Elige otra fecha. Tu reserva anterior sigue vigente.';}else reply='Responde SI para confirmar, NO para elegir otro día o SALIR.';
   await send(sock,jid,reply);return true;
  }
  let command=upper.match(/^(ACEPTAR)\s+(PET-[A-F0-9]{8})$/);
  const numbered=natural.match(/^aceptar\s+(\d+)$/);
  if(!command&&numbered){const choice=db.acceptChoices[jid],id=choice?.ids[Number(numbered[1])-1];if(choice&&now()-choice.at<DAY&&id)command=['','ACEPTAR',id];else{await send(sock,jid,'Escribe ACEPTAR para ver tus propuestas disponibles.');return true;}}
  if(!command&&/^(aceptar|acepto|acepto la cotizacion|confirmo la cita|si acepto|dale confirmo|de una confirmo)$/.test(natural)){
   const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='quoted'&&a.start>now()).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   if(candidates.length===1)command=['','ACEPTAR',candidates[0].id];
   else if(candidates.length>1){write(()=>{db.acceptChoices[jid]={ids:candidates.map(a=>a.id),at:now()};});await send(sock,jid,'Tienes varias propuestas. ¿Cuál deseas aceptar?\n'+candidates.map((a,i)=>(i+1)+'. '+a.pet+' · '+a.date+' '+clock(a.start)+' · '+a.service+' · $'+a.price).join('\n')+'\nResponde ACEPTAR 1, ACEPTAR 2, etc.');return true;}
   else{await send(sock,jid,'No tienes propuestas pendientes de aceptar. Escribe MIS CITAS para consultar tus reservas.');return true;}
  }
  if(!command&&!draft(jid)){
   const intent=/^(quiero cancelar mi cita|cancela mi cita|necesito cancelar la cita|no puedo asistir cancela mi cita)$/.test(natural)?'CANCELAR':null;
   if(intent){const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&(intent==='ACEPTAR'?a.status==='quoted':['review','quoted','confirmed'].includes(a.status)));
    if(intent==='ACEPTAR'&&candidates.length===1)command=['',intent,candidates[0].id];
    else {reply=candidates.length?candidates.map(a=>a.pet+' · '+a.date+' '+clock(a.start)+' · '+intent+' '+a.id).join('\n'):'No tienes citas que coincidan.';
     await send(sock,jid,reply);return true;}
   }
  }
  if(command){
   const a=db.appointments[command[2]];
   if(!a||a.jid!==jid)reply='No encontré esa cita para tu cuenta.';
   else if(a.status==='confirmed')reply='Tu cita '+a.id+' ya está confirmada.';
   else if(a.status!=='quoted'||a.start<=now())reply='La cotización no está disponible. Contacta a la peluquería.';
   else if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))reply='El turno ya no está disponible. Contacta a la peluquería.';
   else {acceptQuote(a,jid);reply='¡Listo! Cita confirmada 🐾\n'+a.pet+' · '+a.date+' '+clock(a.start)+'\nCódigo: '+appointmentCode(a)+'\nValor estimado: $'+a.price+' COP, sujeto a valoración presencial. Te informaremos de cualquier cambio antes del servicio.\nPara otra cita escribe AGENDAR; para cambiarla, REAGENDAR; para consultar o cancelar, MIS CITAS.\n'+messages().closing;}
  }else if(upper==='MIS CITAS'||upper==='CANCELAR'||/^(mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|no puedo ir)$/.test(natural)){
   const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
   reply=rows.length?rows.map(a=>appointmentCode(a)+' · '+a.pet+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end)+' · '+statusLabel[a.status]+(a.status==='quoted'?'\n$'+a.price+' COP · ACEPTAR '+a.id:'')+'\nCANCELAR '+a.id).join('\n\n'):'No tienes citas activas.';
  }else if(upper==='SALIR'){
   write(()=>{delete db.drafts[jid];});reply='Solicitud cerrada. Escribe AGENDAR cuando quieras comenzar.\n'+messages().closing;
  }else if(!draft(jid)&&/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural)){
   const i=manage.serviceIndex(text,db.settings.services),svc=db.settings.services[i],entries=svc?db.priceCatalog.filter(x=>x.service===svc.name):[];
   reply=(svc?'Para '+svc.name.toLowerCase()+':\n':'')+(entries.length?entries.slice(0,12).map(x=>x.breed+' precio de referencia '+x.price+' COP').join('\n')+'\n':'')+'El precio final depende del tamaño, estado del pelo y valoración. Si quieres sacar una cita, dime AGENDAR o que necesitas un turno.';
  }else if((m.message?.ephemeralMessage?.message||m.message||{}).imageMessage&&draft(jid)?.stage!=='photo'){
   // Media re-delivery with a different WhatsApp message ID must not advance a later step.
   return true;
  }else if(upper==='AGENDAR'||!draft(jid)){
   if(upper==='AGENDAR'||/^(hola(?: buenas(?: tardes| noches)?| buenos dias)?|buen[oa]s|buenos dias|buen dia|que mas|holi|buenas tardes|buenas noches)$/.test(natural)||/^(?:puedo|podria|me puedes|me podrias|quiero|quisiera|necesito) (?:agendar|reservar|sacar|programar|solicitar)(?: una? (?:cita|turno))?(?: por favor)?$/.test(natural)||/^(?:tienen|hay) (?:citas|turnos|cupos)(?: disponibles)?$/.test(natural)||(!questionLike&&!/\b(no quiero|no necesito|no puedo|cancelar|reagendar|reprogramar|anular)\b/.test(natural)&&/\b(cita|agendar|turno|banar|banito|bano|peluquear|motilar)\b/.test(natural))){
    write(()=>{db.drafts[jid]={stage:'count',updated:now()};});reply=messages().welcome+'\n¿Para cuántas mascotas deseas solicitar servicio? Responde del 1 al 6. Escribe SALIR si quieres parar.\nDespués te indicaré cómo enviarnos los datos (Copia y pega el formato cuando aparezca).';
   }else {
    const plan=!classified?await aiPlan():null;
    const canonical={BOOK:'AGENDAR',LOCATION:'Dónde están ubicados',BATH:'Qué incluye el baño',DURATION:'Cuánto demora el servicio',PRODUCTS:'Qué productos utilizan',CATALOG:'Ustedes venden productos',STATUS:'Cómo está mi mascota'}[plan?.intent];
    if(canonical&&!db.inbox[jid]?.manual)return handleInner(m,sock,canonical,true);
    if(plan?.intent==='CANCEL'||plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
    if(plan?.intent==='RESTART')return handleInner(m,sock,'AGENDAR',true);
    if(plan?.intent==='THANKS'){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
    if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
    router.clarify();
    if(intelligence.enabled?.()&&!testMode){await send(sock,jid,'¿Quieres solicitar una cita, consultar nuestros servicios, conocer precios de referencia o revisar el estado de tu mascota? Si necesitas ayuda personalizada, escribe ENCARGADO. 🐾');return true;}
    await handoff(sock,jid,'Mensaje no reconocido');return true;}
   }else{
    // Do not save an unresolved question as customer data.
    const stage=draft(jid).stage;
    const expectedQuestion=(['date','splitDate'].includes(stage)&&!!dates(text))||(['hour','splitHour'].includes(stage)&&!!booking.hourAnswer(text))||(['service','returnService'].includes(stage)&&!!serviceAt(manage.serviceIndex(text,db.settings.services)));
    // The form is a local handler only when its input is actually a form.
    // Free-form messages, even without a question mark, need arbitration.
    const hasFormFields=/(?:^|\n)\s*\**\s*(?:nombre del cliente|nombre completo|cliente|tel[eé]fono|celular|nombre de la mascota|mascota|raza|especie(?: \(perro\/gato\))?|tama[nñ]o|servicio)\s*\**\s*:/i.test(String(body||''));
    const ordinaryForm=stage==='intake'&&hasFormFields;
    const strictService=['service','returnService'].includes(stage)&&(/^\d+$/.test(text)||db.settings.services.some(x=>manage.norm(x.name)===natural));
    const invalidInput=mediaKind(media)==='text'&&(
     stage==='intake'&&!ordinaryForm||
     stage==='count'&&!/^(?:[1-6]|un|una|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)&&!hasFormFields||
     ['returnPet','petChoice'].includes(stage)&&!/^\d+$/.test(text)||
     ['returnService','service'].includes(stage)&&!strictService&&!/^(?:nueva mascota|otra mascota|registrar otra mascota|bano|banito|banar|bano y corte|corte de unas)$/.test(natural)||
     stage==='photo'||
     ['date','splitDate'].includes(stage)&&!dates(text)||
     ['hour','splitHour'].includes(stage)&&!booking.hourAnswer(text)||
     ['owner','pet','breed','size','phone','observations'].includes(stage)&&/^(?:quiero|quisiera|necesito|puedo|podria|me puedes|me podrias|no quiero|no necesito|ayuda|consultar|saber|como|donde|cuando|que|cual|cuanto)\b/.test(natural)||
     stage==='confirm'&&!/^(?:si|si porfa|si por favor|dale|listo|de una|confirmo|hagale|esta bien|perfecto|no|no gracias|cambiar horario|otra hora)$/.test(natural)
    );
    if(!classified&&((questionLike&&!expectedQuestion)||invalidInput)){
     const plan=await aiPlan(body,{control:true});
     const queries={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?'};
     if(queries[plan?.intent])return handleInner(m,sock,queries[plan.intent],true);
     if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
     if(plan?.intent==='GREETING'||plan?.intent==='THANKS'){await send(sock,jid,'Tu solicitud sigue abierta. Puedes continuar, consultar algo o escribir SALIR para cerrarla.');return true;}
     if(plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
     if(plan?.intent==='CANCEL'){const rows=scheduled();await send(sock,jid,'Puedo ayudarte a cancelar. Para cerrar la solicitud incompleta escribe SALIR.'+(rows.length?' Para cancelar una cita registrada, elige su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'): ' No tienes citas registradas activas.'));return true;}
     if(plan?.intent==='RESTART'){await send(sock,jid,'¿Deseas descartar la solicitud actual y empezar otra? Escribe REINICIAR para confirmarlo. Las citas registradas no se modificarán.');return true;}
     if(plan?.intent==='BOOK'){await send(sock,jid,'Tienes una solicitud de cita en curso. ¿Quieres continuar con ella o comenzar otra desde cero? Escribe REINICIAR para comenzar de nuevo.');return true;}
     router.clarify();await send(sock,jid,'No quiero confundir tu mensaje con los datos de tu cita. ¿Qué necesitas hacer: continuar la solicitud, consultar algo, reiniciar o cancelarla? Escribe ENCARGADO si prefieres atención personalizada.');return true;
    }
    const d=structuredClone(draft(jid)),next=(stage)=>{delete d.offerAt;delete d.offerId;delete d.pendingPlan;d.stage=stage;d.updated=now();write(()=>{db.drafts[jid]=d;});};
   function startMember(){
    const owner=Object.values(db.owners).find(x=>x.jid===jid),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&!d.members.some(x=>x.petUid===p.uid)):[];
    const n=d.members.length+1;
    if(owner){d.owner=owner.name;d.phone=owner.phone;}
    if(!d.newPetSelected&&pets.length===1&&d.count===1){const pet=pets[0];d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');return 'Hola '+owner.name+' 🐾. ¿Qué servicio deseas para '+pet.name+'?\n'+services()+'\nSi deseas registrar otra mascota, escribe NUEVA MASCOTA.';}
    if(!d.newPetSelected&&pets.length){d.petChoices=pets.map(p=>p.uid);next('returnPet');return 'Mascota '+n+' de '+d.count+': selecciona una mascota registrada:\n'+pets.map((p,i)=>(i+1)+'. '+p.name+' · '+p.breed).join('\n')+'\n0. Registrar otra mascota';}
    if(agentExecution){d.agentAwait=nextIntake(d);next('intake');return 'Mascota '+n+' de '+d.count+'\n'+intakeQuestion(d.agentAwait);}
    next('intake');return 'Mascota '+n+' de '+d.count+'\n'+(d.owner&&d.phone?intakeForm().replace('Nombre del cliente:\nTeléfono:\n',''):intakeForm());
   }
   function finishMember(){
    d.members??=[];for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}const member={owner:d.owner,phone:d.phone,pet:d.pet,petUid:d.petUid,breed:d.breed,size:d.size,species:d.species,sex:d.sex,service:d.service,photo:d.photo,observations:d.observations};
    if(Number.isInteger(d.editMemberIndex)){d.members[d.editMemberIndex]=member;delete d.editMemberIndex;}else d.members.push(member);
    if(d.members.length<(d.count||1)){
     for(const k of ['pet','petUid','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','newPetSelected'])delete d[k];
     return startMember();
    }
    if(d.plan){
     d.separate=d.plan.separate===true&&d.members.length>1;
     if(d.separate){d.requests=Array.from({length:d.members.length},(_,i)=>({...d.plan.requests?.[i]}));d.scheduleIndex=0;return nextSplit();}
     d.date=d.plan.date;d.hour=d.plan.hour;
     if(d.date&&available(d.date,bookingMinutes(d)).length){
      const slots=available(d.date,bookingMinutes(d));
      if(!d.hour&&Array.isArray(d.plan.hourChoices)){
       const valid=d.plan.hourChoices.filter(h=>slots.includes(h));
       if(valid.length===1)d.hour=valid[0];
      }
      if(d.hour&&slots.includes(d.hour)){next('confirm');return bookingSummary(d);}
      next('hour');return 'Disponibilidad '+d.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;
     }
    }
    next('date');return dateOptions(d);
   }
   function nextSplit(){
    for(let i=d.scheduleIndex||0;i<d.members.length;i++){
     d.scheduleIndex=i;const p=d.requests[i],name=d.members[i].pet;
     if(!p.date||!splitSlots(d,i,p.date).length){p.hour='';next('splitDate');return '¿Qué fecha deseas para '+name+'? Indica hoy, mañana o una fecha AAAA-MM-DD.';}
     const slots=splitSlots(d,i,p.date);
     if(!slots.includes(p.hour)){p.hour='';next('splitHour');return 'Horarios disponibles para '+name+' · '+p.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;}
    }
    next('confirm');return bookingSummary(d);
   }
   function continueIntake(){
    const missing=nextIntake(d);
    if(missing){d.agentAwait=missing;next('intake');return intakeQuestion(missing);}
    delete d.agentAwait;
    if(!d.photo&&!d.petUid){next('photo');return prompt.photo;}
    if(!Object.hasOwn(d,'observations')){next('observations');return prompt.observations;}
    return finishMember();
   }
   if(agentExecution==='PATCH'||agentExecution==='DATA'&&d.stage==='correctionPet'){
    let extracted=extractIntake(body,db.settings.services,today(now()));
    // A singular pet profile describes one member, not a reduction of an existing group.
    if(d.count>1&&extracted.count===1&&extracted.patch.pet&&!extracted.correction)delete extracted.count;
    if(d.stage==='correctionPet'){
     extracted=d.pendingCorrection;
     const keepCount=extracted.count<d.members.length?extracted.count:1;
     const names=text.split(/\s+y\s+|[,;]+/i).map(manage.norm).filter(Boolean);
     const indices=names.map(name=>d.members.findIndex(x=>manage.norm(x.pet)===name));
     if(indices.length!==keepCount||new Set(indices).size!==keepCount||indices.some(index=>index<0)){
      await send(sock,jid,'Indica '+keepCount+' nombre(s) de la lista: '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     if(extracted.count<d.members.length){
      d.members=indices.map(index=>d.members[index]);
      delete d.plan?.requests;delete d.plan?.separate;delete d.requests;delete d.separate;
     }else d.editMemberIndex=indices[0];
     delete d.pendingCorrection;
    }
    const {patch,clear,schedule,replacement,count,invalidCount,separate,requests,ambiguousHour}=extracted;
    if(invalidCount){await send(sock,jid,'Puedo gestionar entre una y seis mascotas. ¿Cuántas deseas agendar?');return true;}
    d.members??=[];
    const previousCount=d.count||1;
    if(count&&count<d.members.length){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Qué '+count+' mascota(s) deseas conservar? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    const needsPetSelection=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    if(needsPetSelection&&d.members.length>1&&d.members.length>=previousCount&&!Number.isInteger(d.editMemberIndex)){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    d.count=count||previousCount;
    d.plan={...(d.plan||{}),date:d.date||d.plan?.date,hour:d.hour||d.plan?.hour,...schedule};
    if(ambiguousHour&&!schedule.hour){
     delete d.plan.hour;
     d.plan.hourChoices=ambiguousHour;
    }else if(schedule.hour)delete d.plan.hourChoices;
    if(separate){d.plan.separate=true;d.plan.requests=requests;}
    else if(d.separate&&d.requests)d.plan.requests=structuredClone(d.requests);
    delete d.date;delete d.hour;
    const petFields=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    const own=Object.values(db.owners).find(x=>x.jid===jid);
    if(!d.owner&&own)d.owner=own.name;
    if(!d.phone&&own)d.phone=own.phone;
    const complete=d.members.length>=d.count||d.members.length>=previousCount;
    if(complete&&petFields){
     if(d.members.length>1&&!Number.isInteger(d.editMemberIndex)){
      d.pendingCorrection=extracted;next('correctionPet');
      await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     d.editMemberIndex??=0;Object.assign(d,d.members[d.editMemberIndex]);
    }
    for(const k of ['owner','phone'])if(patch[k]||clear.includes(k)){
     for(const x of d.members)if(patch[k])x[k]=patch[k];else delete x[k];
    }
    if(replacement&&!patch.pet||patch.pet&&manage.norm(patch.pet)!==manage.norm(d.pet)){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','petChoices','agentAwait'])delete d[k];
     d.newPetSelected=true;
    }
    for(const k of clear)delete d[k];
    Object.assign(d,patch);
    if(d.pet&&!d.petUid&&own&&!d.newPetSelected){
     const known=Object.values(db.pets).filter(x=>x.ownerUid===own.uid&&manage.norm(x.name)===manage.norm(d.pet));
     if(known.length===1){
      const p=known[0];d.petUid=p.uid;
      for(const k of ['breed','species','sex','size'])d[k]||=p[k];
     }
    }
    if(complete&&!petFields&&d.count>previousCount){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','service','petChoices','newPetSelected'])delete d[k];
     await send(sock,jid,startMember());return true;
    }
    if(complete&&!petFields&&d.count<=previousCount){
     Object.assign(d,d.members.at(-1),patch);for(const k of clear)delete d[k];
     d.editMemberIndex=d.members.length-1;
    }
    await send(sock,jid,continueIntake());return true;
   }
   switch(d.stage){
    case 'count':{
     if(/^[1-6]$/.test(text)||/^(una?|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)){d.count=/^[1-6]$/.test(text)?Number(text):({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[natural];d.members=[];reply=startMember();break;}
     // Allow an existing client using the older complete text format to continue.
     if(!parseIntake(body).missing.length){d.count=1;d.members=[];Object.assign(d,parseIntake(body).data);next('photo');reply=prompt.photo;break;}
     if(!/^\d+$/.test(text))router.clarify();reply='¿Para cuántas mascotas? Responde del 1 al 6. Si necesitas más, escribe ENCARGADO.';break;
    }
    case 'returnPet':{
     if(text==='0'){next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const pet=db.pets[d.petChoices?.[Number(text)-1]];
     if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para otra mascota.';break;}
     d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');reply=services();break;
    }
    case 'returnService':{
     if(/^(nueva mascota|otra mascota|registrar otra mascota)$/.test(natural)){for(const k of ['petUid','pet','breed','size','species','sex','service','photo'])delete d[k];next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}
     d.service={...serviceAt(i)};d.observations='Cliente recurrente: confirmar condiciones actuales antes de valorar.';if(agentExecution&&!petSex(d.sex)){next('returnSex');reply=intakeQuestion('sex');break;}reply=finishMember();break;
    }
    case 'returnSex':{const sex=petSex(text);if(!sex){reply=intakeQuestion('sex');break;}d.sex=sex;reply=finishMember();break;}
    case 'intake':{if(agentExecution==='DATA'){
     const missing=collectIntake(d,body);if(missing){d.agentAwait=missing;next('intake');reply=intakeQuestion(missing);break;}
     reply=continueIntake();break;
    }const parsed=parseIntake((d.owner&&d.phone?'Nombre del cliente: '+d.owner+'\nTeléfono: '+d.phone+'\n':'')+body);if(parsed.missing.length){reply='Revisa estos datos: '+parsed.missing.join(', ')+'.\n'+intakeForm();break;}Object.assign(d,parsed.data);next('photo');reply=prompt.photo;break;}
    case 'owner':if(text.length<2){reply=prompt.owner;break;}d.owner=clean(text,100);next('phone');reply=prompt.phone;break;
    case 'phone':{const phone=manage.phone(text);if(!phoneRE.test(phone)){reply=prompt.phone;break;}d.phone=phone;const linked=Object.values(db.owners).find(x=>x.jid===jid);const matches=jid.endsWith('@s.whatsapp.net')&&phone===jid.split('@')[0]?Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===phone):[];const owner=linked||(matches.length===1?matches[0]:null);const pets=owner?Object.values(db.pets).filter(x=>x.ownerUid===owner.uid):[];if(pets.length){d.petChoices=pets.map(x=>x.uid);next('petChoice');reply='Selecciona tu mascota:\n'+pets.map((x,i)=>(i+1)+'. '+x.name+' · '+(x.breed||x.size)).join('\n')+'\n0. Registrar otra mascota';}else{next('pet');reply=prompt.pet;}break;}
    case 'petChoice':{if(text==='0'){next('pet');reply=prompt.pet;break;}const i=Number(text)-1,pet=db.pets[d.petChoices?.[i]];if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para registrar otra mascota.';break;}d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed||'';d.species=pet.species||'';next(d.breed?'size':'breed');reply=d.breed?prompt.size:prompt.breed;break;}
    case 'pet':if(text.length<1){reply=prompt.pet;break;}d.pet=clean(text,80);next('breed');reply=prompt.breed;break;
    case 'breed':if(text.length<2){reply=prompt.breed;break;}d.breed=clean(text,100);next('size');reply=prompt.size;break;
    case 'size':if(text.length<3){reply=prompt.size;break;}d.size=clean(text,200);next('photo');reply=prompt.photo;break;
    case 'photo':{
     const media=m.message?.ephemeralMessage?.message||m.message||{};
     if(!media.imageMessage||!downloadPhoto){reply=prompt.photo;break;}
     try{const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('format');
      const digest=crypto.createHash('sha256').update(b).digest('hex');
      if(d.photoDigest===digest&&d.photo)return true;
      d.photoDigest=digest;d.photo=crypto.randomUUID()+'.jpg';fs.writeFileSync(path.join(photos,d.photo),b,{flag:'wx',mode:0o600});
      if(agentExecution&&d.service){reply=continueIntake();}else if(d.service){next('observations');reply=prompt.observations;}else{next('service');reply=services();}
     }catch{reply='No pude guardar la foto. Envíala como imagen JPG de hasta 1 MB, no como documento.';}break;}
    case 'service':{const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}d.serviceIndex=i;d.service={...serviceAt(i)};next('observations');const price=db.priceCatalog.find(x=>x.breed.toLocaleLowerCase('es')===(d.breed||'').toLocaleLowerCase('es')&&x.service===d.service.name)?.price;reply=(price==null?'':'Precio de referencia: $'+price+' COP, sujeto a valoración.\n')+prompt.observations;break;}
    case 'observations':if(!text){reply=prompt.observations;break;}d.observations=clean(text,500);reply=finishMember();break;
    case 'splitDate':{
     const i=d.scheduleIndex,date=dates(text),slots=splitSlots(d,i,date);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. Indica otra fecha para '+d.members[i].pet+'.';break;}
     d.requests[i]={date,hour:''};next('splitHour');reply='Horarios para '+d.members[i].pet+' · '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;
    }
    case 'splitHour':{
     const i=d.scheduleIndex,p=d.requests[i],hour=booking.hourAnswer(text);
     if(!splitSlots(d,i,p.date).includes(hour)){reply='Ese horario no está disponible o es ambiguo. '+prompt.hour;break;}
     p.hour=hour;d.scheduleIndex=i+1;reply=nextSplit();break;
    }
    case 'date':{
     const date=dates(text),slots=available(date,bookingMinutes(d),'',false,jid);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. '+dateOptions(d);break;}
     d.date=date;next('hour');reply='Disponibilidad '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;}
    case 'hour':{
     const hour=booking.hourAnswer(text);if(!available(d.date,bookingMinutes(d),'',false,jid).includes(hour)){reply='Ese horario no está disponible o falta indicar a. m. / p. m. '+prompt.hour;break;}
     d.hour=hour;next('confirm');reply=bookingSummary(d);break;}
    case 'confirm':
     if(bookingConsent(body)&&(!d.offerAt||!currentConfirmation(m,d.offerAt,d.offerId))){reply=bookingSummary(d);break;}
     if(bookingConsent(body)){try{const rows=create(d,jid);reply='Solicitud '+rows.map(a=>appointmentCode(a)).join(', ')+' recibida. Reservamos provisionalmente el turno; la peluquería revisará tu foto y enviará una cotización. Aún no es una cita confirmada.';}catch{if(d.separate){d.scheduleIndex=0;reply='Algún horario cambió. '+nextSplit();}else{next('date');reply='Ese turno ya no está disponible. '+dateOptions(d);}}}
     else if(['no','no gracias','cambiar horario','otra hora'].includes(natural)){if(d.separate){d.scheduleIndex=0;d.requests=d.members.map(()=>({date:'',hour:''}));reply=nextSplit();}else{next('date');reply=dateOptions(d);}}else reply=prompt.confirm;break;
    default:write(()=>{delete db.drafts[jid];});reply='Escribe AGENDAR para volver a comenzar.';
   }
  }
  await send(sock,jid,prefix+reply);return true;
  }finally{router.finish();}
 }
 function handle(m,sock,body){const task=chain.then(()=>handleInner(m,sock,body));chain=task.catch(()=>{diagnostic('tool_error');diagnostic('unanswered');});return task;}
 async function tick(sock,getSocket=()=>sock){
  if(busyTick||!sock)return;busyTick=true;
  try{
   expire();const at=now(),day=today(at);
   for(const o of Object.values(db.staffOutbox)){if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}if(o.state!=='queued')continue;if(!getSocket())break;write(()=>{o.state='sending';});try{await send(sock,o.jid,o.text);write(()=>{o.state='sent';o.sentAt=now();});}catch{write(()=>{o.state='uncertain';});}break;}
   if(!db.settings.enabled)return;
   // Schedule at configured local time one calendar day before. Do not send after start/cancellation.
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.date===shift(day,1)&&at>=instant(day,db.settings.reminder)&&a.start>at&&!db.outbox[a.id+':reminder']){
    write(()=>queue(a,'reminder','🐾 Recordatorio TARS Pet: mañana '+a.date+' a las '+clock(a.start)+' tienes la cita '+a.id+' de '+a.pet+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.start>at&&a.start-at<=120*MIN&&!db.outbox[a.id+':reminder2h']){
    write(()=>queue(a,'reminder2h','🐾 Recordatorio TARS Pet: tu cita '+a.id+' de '+a.pet+' es hoy a las '+clock(a.start)+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const o of Object.values(db.outbox)){
    if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}
    if(o.state!=='queued')continue;
    const a=db.appointments[o.appointment];
    if(!a||(o.type.startsWith('rebook-proposal:')&&(a.status!=='confirmed'||!a.rebookProposal||o.type!=='rebook-proposal:'+a.rebookProposal.id||a.rebookProposal.expiresAt<=at))||(o.type.startsWith('reschedule:')&&(a.status!=='confirmed'||o.type!=='reschedule:'+a.reschedules?.length))||(o.type==='quote'&&(a.status!=='quoted'||a.start<=at))||(o.type==='reminder'&&(a.status!=='confirmed'||a.date!==shift(day,1)))||(o.type==='reminder2h'&&(a.status!=='confirmed'||a.start<=at))){write(()=>{o.state='skipped';});continue;}
    if(!jidRE.test(o.jid||'')){write(()=>{o.state='skipped';});continue;}
    if(!getSocket())break;
    write(()=>{o.state='sending';});
    try{await send(sock,o.jid,o.body);write(()=>{o.state='sent';o.sentAt=now();});}
    catch{write(()=>{o.state='uncertain';});}
    break;
   }
  }finally{busyTick=false;}
 }
 return {handle,tick,admin,list,available,settings:()=>structuredClone(db.settings)};
}
module.exports={createPet,today,shift,instant,defaults,petReceipt};
+a.price+' COP. Valor estimado, sujeto a valoración presencial. ¿Confirmas aceptar esta cotización?');
   }
   if(tool==='review_cancel'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    if(!Array.isArray(args.ids)||!args.ids.length||args.ids.length>6||new Set(args.ids).size!==args.ids.length)return reject('Identifica las citas');
    const rows=args.ids.map(id=>db.appointments[id]);
    if(rows.some(a=>!a||a.jid!==jid||!['review','quoted','confirmed'].includes(a.status)||a.start<=now()))return reject('Cita no cancelable o no autorizada');
    return propose('cancel',{rows:rows.map(a=>({id:a.id,start:a.start,status:a.status}))},'¿Confirmas cancelar estas citas?\n'+rows.map(appointmentDetails).join('\n'));
   }
   if(tool==='review_rebook'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    const a=db.appointments[args.id];if(!a||a.jid!==jid||a.status!=='confirmed'||a.start<=now()||!rebookSlots(a,args.date).includes(args.hour))return reject('Cita o horario no disponible');
    return propose('rebook',{id:a.id,start:a.start,date:args.date,hour:args.hour},'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+args.date+' a las '+args.hour+'?');
   }
   if(tool==='confirm'){
    const pending=session().pending;
    if(!exactConsent||!pending?.offerId||now()-pending.at>10*MIN||!currentConfirmation(m,pending.at,pending.offerId))return reject('Se necesita confirmación explícita de la propuesta vigente');
    if(pending.kind==='booking'){
     const d=structuredClone(db.drafts[jid]);if(!d||JSON.stringify(d)!==pending.data.snapshot)return reject('La solicitud cambió; vuelve a revisarla');
     for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}
     const rows=create(d,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Solicitud recibida: '+rows.map(appointmentCode).join(', ')+'. Pendiente de valoración y cotización; aún no es una cita confirmada.'};
    }
    if(pending.kind==='cancel'){
     const rows=pending.data.rows.map(x=>({expected:x,a:db.appointments[x.id]}));
     if(rows.some(({a,expected})=>!a||a.jid!==jid||a.start!==expected.start||a.status!==expected.status||a.start<=now()))return reject('La cita cambió; revisa de nuevo');
     write(()=>{for(const {a} of rows)cancel(a);delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Citas canceladas: '+rows.map(({a})=>appointmentDetails(a)).join('\n')};
    }
    if(pending.kind==='rebook'){
     const p=pending.data,a=db.appointments[p.id];if(!a||a.jid!==jid)return reject('Cita no autorizada');
     reschedule(a,p.date,p.hour,p.start,false);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita reagendada: '+appointmentDetails(a)};
    }
    return reject('Operación no autorizada');
   }
   if(tool==='discard_draft'){
    if(!/^(?:quiero |deseo |necesito )?(?:cancelar|cancela|cerrar|descartar|salir|abandonar)(?: (?:la|mi|esta|solicitud|proceso|borrador))*$/i.test(manage.norm(text)))return reject('Confirma si quieres cerrar únicamente la solicitud');
    write(()=>{delete db.drafts[jid];const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
    return {ok:true,terminal:true,verifiedText:'Solicitud incompleta cerrada. Tus citas registradas no cambian.'};
   }
   if(tool==='handoff'){write(()=>{const x=db.inbox[jid];if(x){x.manual=true;x.needsAttention=true;x.attentionReason='Solicitud de atención humana';}});return {ok:true,terminal:true,verifiedText:'Un encargado te atenderá personalmente.'};}
   return reject('Herramienta no autorizada');
  };
  if(/^(?:no|no gracias|no confirmo|no quiero confirmar)$/i.test(manage.norm(text)))write(()=>{const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const offeredTools=exactConsent&&session().pending?.offerId?{confirm:tools.confirm}:tools;
  const result=await runAgent({intelligence,kind:'pet',scope:jid,message:media.imageMessage?'[El cliente adjuntó una foto en este mensaje] '+text:text,history:session().history||[],state,tools:offeredTools,execute});
  // Synthetic laboratory: expose tool outcomes, not provider credentials.
  console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error,missing})=>({tool,ok,error,missing}))}));
  const sent=await send(sock,jid,result.text);
  write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.history=[...(s.history||[]),{role:'user',text:text||'[imagen]'}, {role:'assistant',text:result.text}].slice(-24);if(s.pending&&!s.pending.offerId&&result.results.some(r=>r.ok&&r.verifiedText&&r.terminal))s.pending.offerId=sent?.key?.id||null;});
  return true;
 }

 async function handleInner(m,sock,body,classified=false,prefix='',agentExecution=''){
  const jid=m.key?.remoteJid;if(m.key?.fromMe||!jidRE.test(jid||''))return false;
  const received=Number(m.messageTimestamp);
  if(!classified&&received>0&&(now()/1000-received>600||received-now()/1000>120))return true;
  expire();
  const text=clean(body,500),upper=text.toUpperCase(),natural=manage.norm(text),mid=m.key.id?jid+'|'+m.key.id:'';
  if(!classified&&mid&&db.seen[mid])return true;
  // Mark before sending: duplicate delivery cannot create duplicate appointments.
  if(!classified)write(()=>{if(mid){db.seen[mid]=now();const keys=Object.keys(db.seen);for(const k of keys.slice(0,Math.max(0,keys.length-2000)))delete db.seen[k];}logMessage(jid,'in',text||((m.message?.ephemeralMessage?.message||m.message||{}).audioMessage?'[Nota de voz: revisar en WhatsApp]':'[Adjunto]'));});
  if(!db.settings.enabled||db.inbox[jid]?.manual){if(!classified)diagnostic(db.inbox[jid]?.manual?'manual':'disabled');return true;}
  const media=m.message?.ephemeralMessage?.message||m.message||{};
  if(!classified&&autonomousLab)return autonomousHandle(m,sock,body,jid,media);
  if(!classified&&(commercialSpeech(body)!=='statement'||db.cancelChoices[jid]&&negativeConfirmation.test(natural))&&await cancellation(sock,jid,String(body||''),m))return true;
  if(!classified&&!testMode&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){diagnostic('disabled');await send(sock,jid,UNAVAILABLE);return true;}
  if(!classified&&!testMode&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function')return agentHandle(m,sock,body,jid,media);
  const router=createTurnRouter(intelligence,'pet',{scope:jid,stage:draft(jid)?.stage||'idle',media:mediaKind(media),test:testMode||classified});
  let appliedPlan=null;
  const aiPlan=async(raw=body,options={})=>{const plan=await router.ask(raw,options);if(plan&&!appliedPlan){sock=conversationSocket(sock,[jid],plan);appliedPlan=plan;}return plan;};
  try{
  if(!agentExecution&&await cancellation(sock,jid,String(body||''),m))return true;
  if(media.audioMessage){await handoff(sock,jid,'Nota de voz pendiente de revisar en WhatsApp');return true;}
  // Explicit conversation controls take priority over any data-entry state.
  // Closing a draft never cancels a confirmed appointment, and vice versa.
  const controlText=natural.replace(/[¿?¡!.,]/g,'').trim();
  const current=draft(jid);
  const restart=/^(?:quiero |quisiera |necesito |puedo )?(?:agendar|reservar|empezar|comenzar|reiniciar|volver a agendar|volver a empezar|volver a comenzar)(?: (?:una cita|la cita|la solicitud|una reserva|la reserva|nuevamente|de nuevo|desde cero|otra vez|todo|por favor|porfa)){1,6}$/.test(controlText)&&/\b(?:desde cero|de nuevo|nuevamente|otra vez|reiniciar)\b/.test(controlText)||/^(?:reiniciar|empezar de cero|nueva cita|nueva reserva)$/.test(controlText);
  const stop=/^(?:quiero |quisiera |necesito |deseo |por favor )?(?:cancelar|cancela|anular|anula|cerrar|abandonar)(?: (?:mi|la|esta|el|una|solicitud|reserva|cita|proceso|todo|por favor|porfa)){0,8}$/.test(controlText)||/^(?:salir|no quiero continuar|ya no quiero agendar|no deseo continuar|no quiero la cita)$/.test(controlText);
  const scheduled=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
  const closeDraft=()=>write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
  if(current&&restart){closeDraft();return handleInner(m,sock,'AGENDAR',true,'Listo, cerré la solicitud incompleta anterior. Tus citas registradas no cambian.\n',agentExecution);}
  if((current||db.rescheduleDrafts[jid])&&stop){
   const rows=scheduled();
   if(rows.length&&/\b(?:cita|reserva)\b/.test(controlText)&&!/\b(?:solicitud|proceso)\b/.test(controlText)){
    await send(sock,jid,'Tienes una solicitud en curso y citas registradas. Para cerrar solo la solicitud escribe SALIR. Para cancelar una cita registrada, indica su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'));return true;
   }
   closeDraft();await send(sock,jid,'Listo, cerré tu solicitud en curso. No se canceló ninguna cita registrada. Puedes escribir AGENDAR cuando quieras comenzar de nuevo.');return true;
  }
  if(!current&&!db.rescheduleDrafts[jid]&&stop&&controlText!=='salir'){
   const rows=scheduled();await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar? Escribe el código indicado:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'):'No tienes citas activas ni solicitudes pendientes. Puedes iniciar una nueva cuando quieras.');return true;
  }
  if(current&&/^(?:hola(?: buenas(?: tardes| noches)?| buenos dias)?|buenos dias|buen dia|buenas tardes|buenas noches|buenas|holi|que mas)$/.test(controlText)){
   await send(sock,jid,'¡Hola! 🐾 Tienes una solicitud de cita en curso. Puedes continuar, hacerme una pregunta, escribir SALIR para cerrarla o REINICIAR para comenzar desde cero.');return true;
  }
  if(current&&/^(?:gracias|muchas gracias|mil gracias|perfecto gracias)$/.test(controlText)){await send(sock,jid,'¡Con gusto! 🐾 Tu solicitud sigue abierta.');return true;}
  // Read-only questions must not overwrite an active appointment draft.
  const questionLike=typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|me puedes|me podrias)\b/.test(natural));
  const info=db.botInfo,priceQuestion=/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural);
  const priceService=db.settings.services.filter(x=>natural.includes(manage.norm(x.name))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(priceQuestion&&!/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural)&&(!draft(jid)||questionLike||!['intake','observations'].includes(draft(jid).stage))){
   const candidates=info.ranges.filter(x=>(!priceService||x.service===priceService.name)&&(' '+natural+' ').includes(' '+manage.norm(x.breed)+' '));
   const best=candidates.reduce((n,x)=>Math.max(n,manage.norm(x.breed).length),0),ranges=candidates.filter(x=>manage.norm(x.breed).length===best).slice(0,4);
   const money=n=>'$ '+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
   await send(sock,jid,'El valor depende del tamaño y la condición del pelo de tu mascota. '+(ranges.length?'Para '+ranges.map(x=>x.breed+' · '+x.service+': '+money(x.min)+' a '+money(x.max)+' COP').join('\n')+'. ':'')+'Te invitamos a AGENDAR una cita para conocer el valor real tras la valoración.');return true;
  }
  if(/\b(asesor|encargad[oa]|persona real|atencion personalizada|hablar con alguien)\b/.test(natural)){await handoff(sock,jid,'Cliente solicita atención humana');return true;}
  let answer=null;
  if(/\b(donde estan|donde quedan|donde quedan ubicados|donde se ubican|ubicacion|direccion|ubicados|ubicadas|donde queda)\b/.test(natural)&&(!['intake','observations'].includes(draft(jid)?.stage)||questionLike)){if(info.address&&info.maps)answer=info.address+'\n'+info.maps;else{await handoff(sock,jid,'Consulta de ubicación sin configurar');return true;}}
  else if(/\b(incluye|incluido|incluyen)\b/.test(natural)&&/\b(bano|banito)\b/.test(natural)){if(info.bath)answer=info.bath;else{await handoff(sock,jid,'Consulta sobre baño');return true;}}
  else if(/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural))answer='El servicio suele tardar entre 1 y 2 horas, según el comportamiento y las condiciones de la mascota. Te avisaremos en cuanto esté lista.';
  else if(/\b(productos|champu|shampoo)\b/.test(natural)&&/\b(utilizan|usan|utiliza|usan|aplican)\b/.test(natural)){if(info.products)answer=info.products;else{await handoff(sock,jid,'Consulta sobre productos utilizados');return true;}}
  else if(/\b(puedo comprar|ustedes venden|ustedes manejan|venden|comprar)\b/.test(natural)){
   const products=Object.values(db.products||{}).filter(p=>p.active!==false&&p.stock>0).slice(0,30);
   answer=products.length?'Nuestro catálogo disponible:\n'+products.map(p=>p.name+' · $ '+String(p.price).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' COP').join('\n')+'\nUn encargado puede ayudarte a comprar.':null;
   if(!answer){await handoff(sock,jid,'Consulta de compra sin catálogo disponible');return true;}
  }else if((!draft(jid)||questionLike)&&/\b(list[oa]|recoger|como esta|como va)\b/.test(natural)&&/\b(perr[oa]|gat[oa]|mascota|peludit[oa])\b/.test(natural)){
   const latest=Object.values(db.appointments).filter(a=>a.jid===jid).sort((a,b)=>(b.updated??0)-(a.updated??0));
   const byPet=new Map();for(const a of latest)if(!byPet.has(a.petUid||a.pet))byPet.set(a.petUid||a.pet,a);
   const relevant=[...byPet.values()].filter(a=>['in_service','completed','delivered','confirmed'].includes(a.status));
   if(relevant.length)answer=relevant.map(a=>a.pet+': '+(statusLabel[a.status]||a.status)+(a.status==='in_service'?'. Está siendo atendida con cuidado; te avisaremos cuando termine.':a.status==='completed'?'. Ya puedes recogerla.':'')).join('\n');
   else{await handoff(sock,jid,'Consulta de estado de mascota sin servicio identificable');return true;}
  }
  if(answer!==null){await send(sock,jid,answer);return true;}
  if(!draft(jid)&&/^(gracias|muchas gracias|mil gracias|perfecto|ok|vale|entendido)$/.test(natural)){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
  let reply='';
  const plain=(!classified||agentExecution==='BOOK')&&!db.rescheduleDrafts[jid]&&!Object.keys(media).some(k=>/^(image|audio|video|document|location|contact|sticker)/.test(k));
  let naturalBooking=plain?booking.parseBooking(body,today(now()),agentExecution==='BOOK'):null,attemptedProjection=false;
  if(plain&&!classified&&!naturalBooking&&!draft(jid)){
   const projected=booking.intentProjection(body,today(now()));
   if(projected){attemptedProjection=true;const intent=(await aiPlan(projected))?.intent;if(intent==='BOOK')naturalBooking=booking.parseBooking(body,today(now()),true);}
  }
  if(plain&&natural==='nueva solicitud'&&draft(jid)?.pendingPlan){
   naturalBooking=draft(jid).pendingPlan;write(()=>{delete db.drafts[jid];});
  }
  if(naturalBooking&&draft(jid)&&draft(jid).stage!=='count'&&naturalBooking.count&&(naturalBooking.date||naturalBooking.requests?.some(x=>x.date||x.hour))){
   write(()=>{draft(jid).pendingPlan=naturalBooking;draft(jid).updated=now();});
   await send(sock,jid,'Tienes una solicitud en curso. Para iniciar la nueva solicitud con esos horarios, escribe NUEVA SOLICITUD. Si prefieres conservar la anterior, continúa enviando los datos que te pedí.');return true;
  }
  if(naturalBooking&&(!draft(jid)||draft(jid).stage==='count')){
   if(naturalBooking.unsupported){await send(sock,jid,'Puedo gestionar hasta 6 mascotas por solicitud. Indica una cantidad del 1 al 6 o escribe ENCARGADO.');return true;}
   const p=naturalBooking;
   if(p.count){
    const pre=p.separate?p.requests:p.date&&p.hour?[{date:p.date,hour:p.hour}]:[];
    const hints=pre.map((x,i)=>x.date&&x.hour?'Mascota '+(p.separate?i+1:'(s)')+' · '+x.date+' '+x.hour+' · '+(available(x.date,p.separate?90:p.count*90).includes(x.hour)?'cupo preliminar':'horario no disponible; buscaremos otro'):'').filter(Boolean);
    write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
    const intro='Entiendo que deseas solicitar servicio para '+p.count+' mascota(s).'+(hints.length?'\n'+hints.join('\n'):'')+'\nAún no hay reserva; validaremos la duración y disponibilidad al terminar los datos.\n';
    return handleInner(m,sock,String(p.count),true,intro,agentExecution?'DATA':'');
   }
   write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
   await send(sock,jid,'Entiendo que deseas una cita'+(p.date?' para '+p.date:'')+(p.hour?' a las '+p.hour:'')+(agentExecution?' . ¿Para cuántas mascotas? Puedes contarme el nombre y la raza en el mismo mensaje.':'. ¿Para cuántas mascotas? Responde del 1 al 6.'));return true;
  }
  const proposalReply=upper.replace(/^CAMBIAR FECHA\b/,'CAMBIAR CAMBIO').match(/^(ACEPTAR|RECHAZAR|CAMBIAR)\s+CAMBIO(?:\s+([A-F0-9]{8}))?$/);
   if(proposalReply){
    const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.expiresAt>now()&&(!proposalReply[2]||a.rebookProposal.id===proposalReply[2]));
    if(candidates.length!==1){await send(sock,jid,candidates.length?'Indica el código de la propuesta que deseas responder.':'No hay una propuesta de cambio vigente. Escribe MIS CITAS o REAGENDAR.');return true;}
    const a=candidates[0],p=a.rebookProposal;
    if(proposalReply[1]==='ACEPTAR'){
     try{reschedule(a,p.date,p.hour,p.fromStart,false,p.reason,'staff-proposal');reply='¡Listo! Cita reagendada: '+a.pet+' · '+a.date+' '+clock(a.start)+'.';}
     catch{reply='El nuevo horario ya no está disponible. Tu cita original se conserva; escribe REAGENDAR para elegir otra fecha.';}
    }else{
     write(()=>{delete a.rebookProposal;a.updated=now();if(proposalReply[1]==='CAMBIAR')db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});
     reply=proposalReply[1]==='CAMBIAR'?'Elige otra fecha para '+a.pet+'. Tu cita original sigue vigente.\n'+dateOptions({service:{minutes:a.minutes}},a.id):'Entendido. Conservamos tu cita original: '+a.date+' '+clock(a.start)+'. Si prefieres otro día, escribe REAGENDAR.';
    }
    await send(sock,jid,reply);return true;
   }
   const rebook=upper.match(/^REAGENDAR(?:\s+(PET-[A-F0-9]{8}))?$/);
  const eligible=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.start>now()).sort((a,b)=>a.start-b.start);
  if(rebook){
   const rows=eligible(),a=rebook[1]?rows.find(x=>x.id===rebook[1]):rows.length===1?rows[0]:null;
   if(a?.groupId){await handoff(sock,jid,'Reagendar reserva de varias mascotas');return true;}
   if(a){write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});reply='Vamos a reagendar a '+a.pet+'. Tu cita anterior se mantiene hasta confirmar el nuevo horario.\n'+dateOptions({service:{minutes:a.minutes}},a.id);}
   else reply=rows.length?'¿Cuál cita deseas reagendar?\n'+rows.map(x=>x.pet+' · '+x.date+' '+clock(x.start)+'\nREAGENDAR '+x.id).join('\n'):'No tienes citas confirmadas futuras para reagendar.';
   await send(sock,jid,reply);return true;
  }
  const rd=db.rescheduleDrafts[jid];
  if(rd&&(now()-rd.at>=DAY||upper==='AGENDAR'))write(()=>{delete db.rescheduleDrafts[jid];});
  if(rd&&db.rescheduleDrafts[jid]&&!/^(AGENDAR|MIS CITAS|ACEPTAR|CANCELAR)(?:\s|$)/.test(upper)){
   const a=eligible().find(x=>x.id===rd.id&&x.start===rd.start);
   if(!a||upper==='SALIR'){write(()=>{delete db.rescheduleDrafts[jid];});reply='Reprogramación cerrada. No se cambió tu reserva desde este asistente.';}
   else if(agentExecution==='DATA'&&/\b(?:mejor|cambia|prefiero|corregir)\b/.test(natural)){
    const date=booking.dateAnswer(body,today(now()))||rd.date,hour=booking.hourAnswer(body);
    const slots=rebookSlots(a,date);
    write(()=>{delete rd.offerAt;delete rd.offerId;rd.date=date;rd.hour=slots.includes(hour)?hour:'';rd.stage=rd.hour?'confirm':slots.length?'hour':'date';rd.at=now();});
    reply=rd.hour?'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.':
     slots.length?'Horarios disponibles '+date+': '+slots.join(' · ')+'\n'+prompt.hour:'No hay horarios disponibles. Elige otra fecha.';
   }
   else if(rd.stage==='date'){const date=dates(text),slots=rebookSlots(a,date);if(!slots.length)reply='No hay horarios disponibles. Elige otra fecha.';else{write(()=>{rd.date=date;rd.stage='hour';rd.at=now();});reply='Horarios disponibles '+date+':\n'+slots.join(' · ')+'\n¿Cuál prefieres?';}}
   else if(rd.stage==='hour'){const hour=manage.hourInput(text);if(!rebookSlots(a,rd.date).includes(hour))reply='Horario no disponible. Elige otro o escribe SALIR.';else{write(()=>{rd.hour=hour;rd.stage='confirm';rd.at=now();delete rd.offerAt;delete rd.offerId;});reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+hour+'? Responde SI o NO.';}}
   else if(bookingConsent(body)&&(!rd.offerAt||!currentConfirmation(m,rd.offerAt,rd.offerId))){
    reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+rd.hour+'? Responde sí o no.';
   }
   else if(bookingConsent(body)){try{reschedule(a,rd.date,rd.hour,rd.start,false);write(()=>{delete db.rescheduleDrafts[jid];});reply='¡Listo! Cita reagendada para '+a.pet+' · '+a.date+' '+clock(a.start)+'. Código: '+appointmentCode(a)+'.';}catch{write(()=>{rd.stage='date';rd.at=now();});reply='El horario cambió. Tu reserva anterior sigue vigente; elige otra fecha.';}}
   else if(natural==='no'){write(()=>{rd.stage='date';rd.at=now();});reply='Elige otra fecha. Tu reserva anterior sigue vigente.';}else reply='Responde SI para confirmar, NO para elegir otro día o SALIR.';
   await send(sock,jid,reply);return true;
  }
  let command=upper.match(/^(ACEPTAR)\s+(PET-[A-F0-9]{8})$/);
  const numbered=natural.match(/^aceptar\s+(\d+)$/);
  if(!command&&numbered){const choice=db.acceptChoices[jid],id=choice?.ids[Number(numbered[1])-1];if(choice&&now()-choice.at<DAY&&id)command=['','ACEPTAR',id];else{await send(sock,jid,'Escribe ACEPTAR para ver tus propuestas disponibles.');return true;}}
  if(!command&&/^(aceptar|acepto|acepto la cotizacion|confirmo la cita|si acepto|dale confirmo|de una confirmo)$/.test(natural)){
   const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='quoted'&&a.start>now()).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   if(candidates.length===1)command=['','ACEPTAR',candidates[0].id];
   else if(candidates.length>1){write(()=>{db.acceptChoices[jid]={ids:candidates.map(a=>a.id),at:now()};});await send(sock,jid,'Tienes varias propuestas. ¿Cuál deseas aceptar?\n'+candidates.map((a,i)=>(i+1)+'. '+a.pet+' · '+a.date+' '+clock(a.start)+' · '+a.service+' · $'+a.price).join('\n')+'\nResponde ACEPTAR 1, ACEPTAR 2, etc.');return true;}
   else{await send(sock,jid,'No tienes propuestas pendientes de aceptar. Escribe MIS CITAS para consultar tus reservas.');return true;}
  }
  if(!command&&!draft(jid)){
   const intent=/^(quiero cancelar mi cita|cancela mi cita|necesito cancelar la cita|no puedo asistir cancela mi cita)$/.test(natural)?'CANCELAR':null;
   if(intent){const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&(intent==='ACEPTAR'?a.status==='quoted':['review','quoted','confirmed'].includes(a.status)));
    if(intent==='ACEPTAR'&&candidates.length===1)command=['',intent,candidates[0].id];
    else {reply=candidates.length?candidates.map(a=>a.pet+' · '+a.date+' '+clock(a.start)+' · '+intent+' '+a.id).join('\n'):'No tienes citas que coincidan.';
     await send(sock,jid,reply);return true;}
   }
  }
  if(command){
   const a=db.appointments[command[2]];
   if(!a||a.jid!==jid)reply='No encontré esa cita para tu cuenta.';
   else if(a.status==='confirmed')reply='Tu cita '+a.id+' ya está confirmada.';
   else if(a.status!=='quoted'||a.start<=now())reply='La cotización no está disponible. Contacta a la peluquería.';
   else if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))reply='El turno ya no está disponible. Contacta a la peluquería.';
   else {acceptQuote(a,jid);reply='¡Listo! Cita confirmada 🐾\n'+a.pet+' · '+a.date+' '+clock(a.start)+'\nCódigo: '+appointmentCode(a)+'\nValor estimado: $'+a.price+' COP, sujeto a valoración presencial. Te informaremos de cualquier cambio antes del servicio.\nPara otra cita escribe AGENDAR; para cambiarla, REAGENDAR; para consultar o cancelar, MIS CITAS.\n'+messages().closing;}
  }else if(upper==='MIS CITAS'||upper==='CANCELAR'||/^(mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|no puedo ir)$/.test(natural)){
   const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
   reply=rows.length?rows.map(a=>appointmentCode(a)+' · '+a.pet+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end)+' · '+statusLabel[a.status]+(a.status==='quoted'?'\n$'+a.price+' COP · ACEPTAR '+a.id:'')+'\nCANCELAR '+a.id).join('\n\n'):'No tienes citas activas.';
  }else if(upper==='SALIR'){
   write(()=>{delete db.drafts[jid];});reply='Solicitud cerrada. Escribe AGENDAR cuando quieras comenzar.\n'+messages().closing;
  }else if(!draft(jid)&&/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural)){
   const i=manage.serviceIndex(text,db.settings.services),svc=db.settings.services[i],entries=svc?db.priceCatalog.filter(x=>x.service===svc.name):[];
   reply=(svc?'Para '+svc.name.toLowerCase()+':\n':'')+(entries.length?entries.slice(0,12).map(x=>x.breed+' precio de referencia '+x.price+' COP').join('\n')+'\n':'')+'El precio final depende del tamaño, estado del pelo y valoración. Si quieres sacar una cita, dime AGENDAR o que necesitas un turno.';
  }else if((m.message?.ephemeralMessage?.message||m.message||{}).imageMessage&&draft(jid)?.stage!=='photo'){
   // Media re-delivery with a different WhatsApp message ID must not advance a later step.
   return true;
  }else if(upper==='AGENDAR'||!draft(jid)){
   if(upper==='AGENDAR'||/^(hola(?: buenas(?: tardes| noches)?| buenos dias)?|buen[oa]s|buenos dias|buen dia|que mas|holi|buenas tardes|buenas noches)$/.test(natural)||/^(?:puedo|podria|me puedes|me podrias|quiero|quisiera|necesito) (?:agendar|reservar|sacar|programar|solicitar)(?: una? (?:cita|turno))?(?: por favor)?$/.test(natural)||/^(?:tienen|hay) (?:citas|turnos|cupos)(?: disponibles)?$/.test(natural)||(!questionLike&&!/\b(no quiero|no necesito|no puedo|cancelar|reagendar|reprogramar|anular)\b/.test(natural)&&/\b(cita|agendar|turno|banar|banito|bano|peluquear|motilar)\b/.test(natural))){
    write(()=>{db.drafts[jid]={stage:'count',updated:now()};});reply=messages().welcome+'\n¿Para cuántas mascotas deseas solicitar servicio? Responde del 1 al 6. Escribe SALIR si quieres parar.\nDespués te indicaré cómo enviarnos los datos (Copia y pega el formato cuando aparezca).';
   }else {
    const plan=!classified?await aiPlan():null;
    const canonical={BOOK:'AGENDAR',LOCATION:'Dónde están ubicados',BATH:'Qué incluye el baño',DURATION:'Cuánto demora el servicio',PRODUCTS:'Qué productos utilizan',CATALOG:'Ustedes venden productos',STATUS:'Cómo está mi mascota'}[plan?.intent];
    if(canonical&&!db.inbox[jid]?.manual)return handleInner(m,sock,canonical,true);
    if(plan?.intent==='CANCEL'||plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
    if(plan?.intent==='RESTART')return handleInner(m,sock,'AGENDAR',true);
    if(plan?.intent==='THANKS'){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
    if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
    router.clarify();
    if(intelligence.enabled?.()&&!testMode){await send(sock,jid,'¿Quieres solicitar una cita, consultar nuestros servicios, conocer precios de referencia o revisar el estado de tu mascota? Si necesitas ayuda personalizada, escribe ENCARGADO. 🐾');return true;}
    await handoff(sock,jid,'Mensaje no reconocido');return true;}
   }else{
    // Do not save an unresolved question as customer data.
    const stage=draft(jid).stage;
    const expectedQuestion=(['date','splitDate'].includes(stage)&&!!dates(text))||(['hour','splitHour'].includes(stage)&&!!booking.hourAnswer(text))||(['service','returnService'].includes(stage)&&!!serviceAt(manage.serviceIndex(text,db.settings.services)));
    // The form is a local handler only when its input is actually a form.
    // Free-form messages, even without a question mark, need arbitration.
    const hasFormFields=/(?:^|\n)\s*\**\s*(?:nombre del cliente|nombre completo|cliente|tel[eé]fono|celular|nombre de la mascota|mascota|raza|especie(?: \(perro\/gato\))?|tama[nñ]o|servicio)\s*\**\s*:/i.test(String(body||''));
    const ordinaryForm=stage==='intake'&&hasFormFields;
    const strictService=['service','returnService'].includes(stage)&&(/^\d+$/.test(text)||db.settings.services.some(x=>manage.norm(x.name)===natural));
    const invalidInput=mediaKind(media)==='text'&&(
     stage==='intake'&&!ordinaryForm||
     stage==='count'&&!/^(?:[1-6]|un|una|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)&&!hasFormFields||
     ['returnPet','petChoice'].includes(stage)&&!/^\d+$/.test(text)||
     ['returnService','service'].includes(stage)&&!strictService&&!/^(?:nueva mascota|otra mascota|registrar otra mascota|bano|banito|banar|bano y corte|corte de unas)$/.test(natural)||
     stage==='photo'||
     ['date','splitDate'].includes(stage)&&!dates(text)||
     ['hour','splitHour'].includes(stage)&&!booking.hourAnswer(text)||
     ['owner','pet','breed','size','phone','observations'].includes(stage)&&/^(?:quiero|quisiera|necesito|puedo|podria|me puedes|me podrias|no quiero|no necesito|ayuda|consultar|saber|como|donde|cuando|que|cual|cuanto)\b/.test(natural)||
     stage==='confirm'&&!/^(?:si|si porfa|si por favor|dale|listo|de una|confirmo|hagale|esta bien|perfecto|no|no gracias|cambiar horario|otra hora)$/.test(natural)
    );
    if(!classified&&((questionLike&&!expectedQuestion)||invalidInput)){
     const plan=await aiPlan(body,{control:true});
     const queries={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?'};
     if(queries[plan?.intent])return handleInner(m,sock,queries[plan.intent],true);
     if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
     if(plan?.intent==='GREETING'||plan?.intent==='THANKS'){await send(sock,jid,'Tu solicitud sigue abierta. Puedes continuar, consultar algo o escribir SALIR para cerrarla.');return true;}
     if(plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
     if(plan?.intent==='CANCEL'){const rows=scheduled();await send(sock,jid,'Puedo ayudarte a cancelar. Para cerrar la solicitud incompleta escribe SALIR.'+(rows.length?' Para cancelar una cita registrada, elige su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'): ' No tienes citas registradas activas.'));return true;}
     if(plan?.intent==='RESTART'){await send(sock,jid,'¿Deseas descartar la solicitud actual y empezar otra? Escribe REINICIAR para confirmarlo. Las citas registradas no se modificarán.');return true;}
     if(plan?.intent==='BOOK'){await send(sock,jid,'Tienes una solicitud de cita en curso. ¿Quieres continuar con ella o comenzar otra desde cero? Escribe REINICIAR para comenzar de nuevo.');return true;}
     router.clarify();await send(sock,jid,'No quiero confundir tu mensaje con los datos de tu cita. ¿Qué necesitas hacer: continuar la solicitud, consultar algo, reiniciar o cancelarla? Escribe ENCARGADO si prefieres atención personalizada.');return true;
    }
    const d=structuredClone(draft(jid)),next=(stage)=>{delete d.offerAt;delete d.offerId;delete d.pendingPlan;d.stage=stage;d.updated=now();write(()=>{db.drafts[jid]=d;});};
   function startMember(){
    const owner=Object.values(db.owners).find(x=>x.jid===jid),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&!d.members.some(x=>x.petUid===p.uid)):[];
    const n=d.members.length+1;
    if(owner){d.owner=owner.name;d.phone=owner.phone;}
    if(!d.newPetSelected&&pets.length===1&&d.count===1){const pet=pets[0];d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');return 'Hola '+owner.name+' 🐾. ¿Qué servicio deseas para '+pet.name+'?\n'+services()+'\nSi deseas registrar otra mascota, escribe NUEVA MASCOTA.';}
    if(!d.newPetSelected&&pets.length){d.petChoices=pets.map(p=>p.uid);next('returnPet');return 'Mascota '+n+' de '+d.count+': selecciona una mascota registrada:\n'+pets.map((p,i)=>(i+1)+'. '+p.name+' · '+p.breed).join('\n')+'\n0. Registrar otra mascota';}
    if(agentExecution){d.agentAwait=nextIntake(d);next('intake');return 'Mascota '+n+' de '+d.count+'\n'+intakeQuestion(d.agentAwait);}
    next('intake');return 'Mascota '+n+' de '+d.count+'\n'+(d.owner&&d.phone?intakeForm().replace('Nombre del cliente:\nTeléfono:\n',''):intakeForm());
   }
   function finishMember(){
    d.members??=[];for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}const member={owner:d.owner,phone:d.phone,pet:d.pet,petUid:d.petUid,breed:d.breed,size:d.size,species:d.species,sex:d.sex,service:d.service,photo:d.photo,observations:d.observations};
    if(Number.isInteger(d.editMemberIndex)){d.members[d.editMemberIndex]=member;delete d.editMemberIndex;}else d.members.push(member);
    if(d.members.length<(d.count||1)){
     for(const k of ['pet','petUid','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','newPetSelected'])delete d[k];
     return startMember();
    }
    if(d.plan){
     d.separate=d.plan.separate===true&&d.members.length>1;
     if(d.separate){d.requests=Array.from({length:d.members.length},(_,i)=>({...d.plan.requests?.[i]}));d.scheduleIndex=0;return nextSplit();}
     d.date=d.plan.date;d.hour=d.plan.hour;
     if(d.date&&available(d.date,bookingMinutes(d)).length){
      const slots=available(d.date,bookingMinutes(d));
      if(!d.hour&&Array.isArray(d.plan.hourChoices)){
       const valid=d.plan.hourChoices.filter(h=>slots.includes(h));
       if(valid.length===1)d.hour=valid[0];
      }
      if(d.hour&&slots.includes(d.hour)){next('confirm');return bookingSummary(d);}
      next('hour');return 'Disponibilidad '+d.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;
     }
    }
    next('date');return dateOptions(d);
   }
   function nextSplit(){
    for(let i=d.scheduleIndex||0;i<d.members.length;i++){
     d.scheduleIndex=i;const p=d.requests[i],name=d.members[i].pet;
     if(!p.date||!splitSlots(d,i,p.date).length){p.hour='';next('splitDate');return '¿Qué fecha deseas para '+name+'? Indica hoy, mañana o una fecha AAAA-MM-DD.';}
     const slots=splitSlots(d,i,p.date);
     if(!slots.includes(p.hour)){p.hour='';next('splitHour');return 'Horarios disponibles para '+name+' · '+p.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;}
    }
    next('confirm');return bookingSummary(d);
   }
   function continueIntake(){
    const missing=nextIntake(d);
    if(missing){d.agentAwait=missing;next('intake');return intakeQuestion(missing);}
    delete d.agentAwait;
    if(!d.photo&&!d.petUid){next('photo');return prompt.photo;}
    if(!Object.hasOwn(d,'observations')){next('observations');return prompt.observations;}
    return finishMember();
   }
   if(agentExecution==='PATCH'||agentExecution==='DATA'&&d.stage==='correctionPet'){
    let extracted=extractIntake(body,db.settings.services,today(now()));
    // A singular pet profile describes one member, not a reduction of an existing group.
    if(d.count>1&&extracted.count===1&&extracted.patch.pet&&!extracted.correction)delete extracted.count;
    if(d.stage==='correctionPet'){
     extracted=d.pendingCorrection;
     const keepCount=extracted.count<d.members.length?extracted.count:1;
     const names=text.split(/\s+y\s+|[,;]+/i).map(manage.norm).filter(Boolean);
     const indices=names.map(name=>d.members.findIndex(x=>manage.norm(x.pet)===name));
     if(indices.length!==keepCount||new Set(indices).size!==keepCount||indices.some(index=>index<0)){
      await send(sock,jid,'Indica '+keepCount+' nombre(s) de la lista: '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     if(extracted.count<d.members.length){
      d.members=indices.map(index=>d.members[index]);
      delete d.plan?.requests;delete d.plan?.separate;delete d.requests;delete d.separate;
     }else d.editMemberIndex=indices[0];
     delete d.pendingCorrection;
    }
    const {patch,clear,schedule,replacement,count,invalidCount,separate,requests,ambiguousHour}=extracted;
    if(invalidCount){await send(sock,jid,'Puedo gestionar entre una y seis mascotas. ¿Cuántas deseas agendar?');return true;}
    d.members??=[];
    const previousCount=d.count||1;
    if(count&&count<d.members.length){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Qué '+count+' mascota(s) deseas conservar? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    const needsPetSelection=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    if(needsPetSelection&&d.members.length>1&&d.members.length>=previousCount&&!Number.isInteger(d.editMemberIndex)){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    d.count=count||previousCount;
    d.plan={...(d.plan||{}),date:d.date||d.plan?.date,hour:d.hour||d.plan?.hour,...schedule};
    if(ambiguousHour&&!schedule.hour){
     delete d.plan.hour;
     d.plan.hourChoices=ambiguousHour;
    }else if(schedule.hour)delete d.plan.hourChoices;
    if(separate){d.plan.separate=true;d.plan.requests=requests;}
    else if(d.separate&&d.requests)d.plan.requests=structuredClone(d.requests);
    delete d.date;delete d.hour;
    const petFields=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    const own=Object.values(db.owners).find(x=>x.jid===jid);
    if(!d.owner&&own)d.owner=own.name;
    if(!d.phone&&own)d.phone=own.phone;
    const complete=d.members.length>=d.count||d.members.length>=previousCount;
    if(complete&&petFields){
     if(d.members.length>1&&!Number.isInteger(d.editMemberIndex)){
      d.pendingCorrection=extracted;next('correctionPet');
      await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     d.editMemberIndex??=0;Object.assign(d,d.members[d.editMemberIndex]);
    }
    for(const k of ['owner','phone'])if(patch[k]||clear.includes(k)){
     for(const x of d.members)if(patch[k])x[k]=patch[k];else delete x[k];
    }
    if(replacement&&!patch.pet||patch.pet&&manage.norm(patch.pet)!==manage.norm(d.pet)){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','petChoices','agentAwait'])delete d[k];
     d.newPetSelected=true;
    }
    for(const k of clear)delete d[k];
    Object.assign(d,patch);
    if(d.pet&&!d.petUid&&own&&!d.newPetSelected){
     const known=Object.values(db.pets).filter(x=>x.ownerUid===own.uid&&manage.norm(x.name)===manage.norm(d.pet));
     if(known.length===1){
      const p=known[0];d.petUid=p.uid;
      for(const k of ['breed','species','sex','size'])d[k]||=p[k];
     }
    }
    if(complete&&!petFields&&d.count>previousCount){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','service','petChoices','newPetSelected'])delete d[k];
     await send(sock,jid,startMember());return true;
    }
    if(complete&&!petFields&&d.count<=previousCount){
     Object.assign(d,d.members.at(-1),patch);for(const k of clear)delete d[k];
     d.editMemberIndex=d.members.length-1;
    }
    await send(sock,jid,continueIntake());return true;
   }
   switch(d.stage){
    case 'count':{
     if(/^[1-6]$/.test(text)||/^(una?|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)){d.count=/^[1-6]$/.test(text)?Number(text):({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[natural];d.members=[];reply=startMember();break;}
     // Allow an existing client using the older complete text format to continue.
     if(!parseIntake(body).missing.length){d.count=1;d.members=[];Object.assign(d,parseIntake(body).data);next('photo');reply=prompt.photo;break;}
     if(!/^\d+$/.test(text))router.clarify();reply='¿Para cuántas mascotas? Responde del 1 al 6. Si necesitas más, escribe ENCARGADO.';break;
    }
    case 'returnPet':{
     if(text==='0'){next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const pet=db.pets[d.petChoices?.[Number(text)-1]];
     if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para otra mascota.';break;}
     d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');reply=services();break;
    }
    case 'returnService':{
     if(/^(nueva mascota|otra mascota|registrar otra mascota)$/.test(natural)){for(const k of ['petUid','pet','breed','size','species','sex','service','photo'])delete d[k];next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}
     d.service={...serviceAt(i)};d.observations='Cliente recurrente: confirmar condiciones actuales antes de valorar.';if(agentExecution&&!petSex(d.sex)){next('returnSex');reply=intakeQuestion('sex');break;}reply=finishMember();break;
    }
    case 'returnSex':{const sex=petSex(text);if(!sex){reply=intakeQuestion('sex');break;}d.sex=sex;reply=finishMember();break;}
    case 'intake':{if(agentExecution==='DATA'){
     const missing=collectIntake(d,body);if(missing){d.agentAwait=missing;next('intake');reply=intakeQuestion(missing);break;}
     reply=continueIntake();break;
    }const parsed=parseIntake((d.owner&&d.phone?'Nombre del cliente: '+d.owner+'\nTeléfono: '+d.phone+'\n':'')+body);if(parsed.missing.length){reply='Revisa estos datos: '+parsed.missing.join(', ')+'.\n'+intakeForm();break;}Object.assign(d,parsed.data);next('photo');reply=prompt.photo;break;}
    case 'owner':if(text.length<2){reply=prompt.owner;break;}d.owner=clean(text,100);next('phone');reply=prompt.phone;break;
    case 'phone':{const phone=manage.phone(text);if(!phoneRE.test(phone)){reply=prompt.phone;break;}d.phone=phone;const linked=Object.values(db.owners).find(x=>x.jid===jid);const matches=jid.endsWith('@s.whatsapp.net')&&phone===jid.split('@')[0]?Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===phone):[];const owner=linked||(matches.length===1?matches[0]:null);const pets=owner?Object.values(db.pets).filter(x=>x.ownerUid===owner.uid):[];if(pets.length){d.petChoices=pets.map(x=>x.uid);next('petChoice');reply='Selecciona tu mascota:\n'+pets.map((x,i)=>(i+1)+'. '+x.name+' · '+(x.breed||x.size)).join('\n')+'\n0. Registrar otra mascota';}else{next('pet');reply=prompt.pet;}break;}
    case 'petChoice':{if(text==='0'){next('pet');reply=prompt.pet;break;}const i=Number(text)-1,pet=db.pets[d.petChoices?.[i]];if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para registrar otra mascota.';break;}d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed||'';d.species=pet.species||'';next(d.breed?'size':'breed');reply=d.breed?prompt.size:prompt.breed;break;}
    case 'pet':if(text.length<1){reply=prompt.pet;break;}d.pet=clean(text,80);next('breed');reply=prompt.breed;break;
    case 'breed':if(text.length<2){reply=prompt.breed;break;}d.breed=clean(text,100);next('size');reply=prompt.size;break;
    case 'size':if(text.length<3){reply=prompt.size;break;}d.size=clean(text,200);next('photo');reply=prompt.photo;break;
    case 'photo':{
     const media=m.message?.ephemeralMessage?.message||m.message||{};
     if(!media.imageMessage||!downloadPhoto){reply=prompt.photo;break;}
     try{const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('format');
      const digest=crypto.createHash('sha256').update(b).digest('hex');
      if(d.photoDigest===digest&&d.photo)return true;
      d.photoDigest=digest;d.photo=crypto.randomUUID()+'.jpg';fs.writeFileSync(path.join(photos,d.photo),b,{flag:'wx',mode:0o600});
      if(agentExecution&&d.service){reply=continueIntake();}else if(d.service){next('observations');reply=prompt.observations;}else{next('service');reply=services();}
     }catch{reply='No pude guardar la foto. Envíala como imagen JPG de hasta 1 MB, no como documento.';}break;}
    case 'service':{const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}d.serviceIndex=i;d.service={...serviceAt(i)};next('observations');const price=db.priceCatalog.find(x=>x.breed.toLocaleLowerCase('es')===(d.breed||'').toLocaleLowerCase('es')&&x.service===d.service.name)?.price;reply=(price==null?'':'Precio de referencia: $'+price+' COP, sujeto a valoración.\n')+prompt.observations;break;}
    case 'observations':if(!text){reply=prompt.observations;break;}d.observations=clean(text,500);reply=finishMember();break;
    case 'splitDate':{
     const i=d.scheduleIndex,date=dates(text),slots=splitSlots(d,i,date);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. Indica otra fecha para '+d.members[i].pet+'.';break;}
     d.requests[i]={date,hour:''};next('splitHour');reply='Horarios para '+d.members[i].pet+' · '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;
    }
    case 'splitHour':{
     const i=d.scheduleIndex,p=d.requests[i],hour=booking.hourAnswer(text);
     if(!splitSlots(d,i,p.date).includes(hour)){reply='Ese horario no está disponible o es ambiguo. '+prompt.hour;break;}
     p.hour=hour;d.scheduleIndex=i+1;reply=nextSplit();break;
    }
    case 'date':{
     const date=dates(text),slots=available(date,bookingMinutes(d),'',false,jid);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. '+dateOptions(d);break;}
     d.date=date;next('hour');reply='Disponibilidad '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;}
    case 'hour':{
     const hour=booking.hourAnswer(text);if(!available(d.date,bookingMinutes(d),'',false,jid).includes(hour)){reply='Ese horario no está disponible o falta indicar a. m. / p. m. '+prompt.hour;break;}
     d.hour=hour;next('confirm');reply=bookingSummary(d);break;}
    case 'confirm':
     if(bookingConsent(body)&&(!d.offerAt||!currentConfirmation(m,d.offerAt,d.offerId))){reply=bookingSummary(d);break;}
     if(bookingConsent(body)){try{const rows=create(d,jid);reply='Solicitud '+rows.map(a=>appointmentCode(a)).join(', ')+' recibida. Reservamos provisionalmente el turno; la peluquería revisará tu foto y enviará una cotización. Aún no es una cita confirmada.';}catch{if(d.separate){d.scheduleIndex=0;reply='Algún horario cambió. '+nextSplit();}else{next('date');reply='Ese turno ya no está disponible. '+dateOptions(d);}}}
     else if(['no','no gracias','cambiar horario','otra hora'].includes(natural)){if(d.separate){d.scheduleIndex=0;d.requests=d.members.map(()=>({date:'',hour:''}));reply=nextSplit();}else{next('date');reply=dateOptions(d);}}else reply=prompt.confirm;break;
    default:write(()=>{delete db.drafts[jid];});reply='Escribe AGENDAR para volver a comenzar.';
   }
  }
  await send(sock,jid,prefix+reply);return true;
  }finally{router.finish();}
 }
 function handle(m,sock,body){const task=chain.then(()=>handleInner(m,sock,body));chain=task.catch(()=>{diagnostic('tool_error');diagnostic('unanswered');});return task;}
 async function tick(sock,getSocket=()=>sock){
  if(busyTick||!sock)return;busyTick=true;
  try{
   expire();const at=now(),day=today(at);
   for(const o of Object.values(db.staffOutbox)){if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}if(o.state!=='queued')continue;if(!getSocket())break;write(()=>{o.state='sending';});try{await send(sock,o.jid,o.text);write(()=>{o.state='sent';o.sentAt=now();});}catch{write(()=>{o.state='uncertain';});}break;}
   if(!db.settings.enabled)return;
   // Schedule at configured local time one calendar day before. Do not send after start/cancellation.
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.date===shift(day,1)&&at>=instant(day,db.settings.reminder)&&a.start>at&&!db.outbox[a.id+':reminder']){
    write(()=>queue(a,'reminder','🐾 Recordatorio TARS Pet: mañana '+a.date+' a las '+clock(a.start)+' tienes la cita '+a.id+' de '+a.pet+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.start>at&&a.start-at<=120*MIN&&!db.outbox[a.id+':reminder2h']){
    write(()=>queue(a,'reminder2h','🐾 Recordatorio TARS Pet: tu cita '+a.id+' de '+a.pet+' es hoy a las '+clock(a.start)+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const o of Object.values(db.outbox)){
    if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}
    if(o.state!=='queued')continue;
    const a=db.appointments[o.appointment];
    if(!a||(o.type.startsWith('rebook-proposal:')&&(a.status!=='confirmed'||!a.rebookProposal||o.type!=='rebook-proposal:'+a.rebookProposal.id||a.rebookProposal.expiresAt<=at))||(o.type.startsWith('reschedule:')&&(a.status!=='confirmed'||o.type!=='reschedule:'+a.reschedules?.length))||(o.type==='quote'&&(a.status!=='quoted'||a.start<=at))||(o.type==='reminder'&&(a.status!=='confirmed'||a.date!==shift(day,1)))||(o.type==='reminder2h'&&(a.status!=='confirmed'||a.start<=at))){write(()=>{o.state='skipped';});continue;}
    if(!jidRE.test(o.jid||'')){write(()=>{o.state='skipped';});continue;}
    if(!getSocket())break;
    write(()=>{o.state='sending';});
    try{await send(sock,o.jid,o.body);write(()=>{o.state='sent';o.sentAt=now();});}
    catch{write(()=>{o.state='uncertain';});}
    break;
   }
  }finally{busyTick=false;}
 }
 return {handle,tick,admin,list,available,settings:()=>structuredClone(db.settings)};
}
module.exports={createPet,today,shift,instant,defaults,petReceipt};
+a.price+' COP.'};
    }
    if(pending.kind==='booking'){
     const d=structuredClone(db.drafts[jid]);if(!d||JSON.stringify(d)!==pending.data.snapshot)return reject('La solicitud cambió; vuelve a revisarla');
     for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}
     const rows=create(d,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Solicitud recibida: '+rows.map(appointmentCode).join(', ')+'. Pendiente de valoración y cotización; aún no es una cita confirmada.'};
    }
    if(pending.kind==='cancel'){
     const rows=pending.data.rows.map(x=>({expected:x,a:db.appointments[x.id]}));
     if(rows.some(({a,expected})=>!a||a.jid!==jid||a.start!==expected.start||a.status!==expected.status||a.start<=now()))return reject('La cita cambió; revisa de nuevo');
     write(()=>{for(const {a} of rows)cancel(a);delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Citas canceladas: '+rows.map(({a})=>appointmentDetails(a)).join('\n')};
    }
    if(pending.kind==='rebook'){
     const p=pending.data,a=db.appointments[p.id];if(!a||a.jid!==jid)return reject('Cita no autorizada');
     reschedule(a,p.date,p.hour,p.start,false);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita reagendada: '+appointmentDetails(a)};
    }
    return reject('Operación no autorizada');
   }
   if(tool==='discard_draft'){
    if(!/^(?:quiero |deseo |necesito )?(?:cancelar|cancela|cerrar|descartar|salir|abandonar)(?: (?:la|mi|esta|solicitud|proceso|borrador))*$/i.test(manage.norm(text)))return reject('Confirma si quieres cerrar únicamente la solicitud');
    write(()=>{delete db.drafts[jid];const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
    return {ok:true,terminal:true,verifiedText:'Solicitud incompleta cerrada. Tus citas registradas no cambian.'};
   }
   if(tool==='handoff'){write(()=>{const x=db.inbox[jid];if(x){x.manual=true;x.needsAttention=true;x.attentionReason='Solicitud de atención humana';}});return {ok:true,terminal:true,verifiedText:'Un encargado te atenderá personalmente.'};}
   return reject('Herramienta no autorizada');
  };
  if(/^(?:no|no gracias|no confirmo|no quiero confirmar)$/i.test(manage.norm(text)))write(()=>{const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const offeredTools=exactConsent&&session().pending?.offerId?{confirm:tools.confirm}:tools;
  const result=await runAgent({intelligence,kind:'pet',scope:jid,message:media.imageMessage?'[El cliente adjuntó una foto en este mensaje] '+text:text,history:session().history||[],state,tools:offeredTools,execute});
  // Synthetic laboratory: expose tool outcomes, not provider credentials.
  console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error,missing})=>({tool,ok,error,missing}))}));
  const sent=await send(sock,jid,result.text);
  write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.history=[...(s.history||[]),{role:'user',text:text||'[imagen]'}, {role:'assistant',text:result.text}].slice(-24);if(s.pending&&!s.pending.offerId&&result.results.some(r=>r.ok&&r.verifiedText&&r.terminal))s.pending.offerId=sent?.key?.id||null;});
  return true;
 }

 async function handleInner(m,sock,body,classified=false,prefix='',agentExecution=''){
  const jid=m.key?.remoteJid;if(m.key?.fromMe||!jidRE.test(jid||''))return false;
  const received=Number(m.messageTimestamp);
  if(!classified&&received>0&&(now()/1000-received>600||received-now()/1000>120))return true;
  expire();
  const text=clean(body,500),upper=text.toUpperCase(),natural=manage.norm(text),mid=m.key.id?jid+'|'+m.key.id:'';
  if(!classified&&mid&&db.seen[mid])return true;
  // Mark before sending: duplicate delivery cannot create duplicate appointments.
  if(!classified)write(()=>{if(mid){db.seen[mid]=now();const keys=Object.keys(db.seen);for(const k of keys.slice(0,Math.max(0,keys.length-2000)))delete db.seen[k];}logMessage(jid,'in',text||((m.message?.ephemeralMessage?.message||m.message||{}).audioMessage?'[Nota de voz: revisar en WhatsApp]':'[Adjunto]'));});
  if(!db.settings.enabled||db.inbox[jid]?.manual){if(!classified)diagnostic(db.inbox[jid]?.manual?'manual':'disabled');return true;}
  const media=m.message?.ephemeralMessage?.message||m.message||{};
  if(!classified&&autonomousLab)return autonomousHandle(m,sock,body,jid,media);
  if(!classified&&(commercialSpeech(body)!=='statement'||db.cancelChoices[jid]&&negativeConfirmation.test(natural))&&await cancellation(sock,jid,String(body||''),m))return true;
  if(!classified&&!testMode&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){diagnostic('disabled');await send(sock,jid,UNAVAILABLE);return true;}
  if(!classified&&!testMode&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function')return agentHandle(m,sock,body,jid,media);
  const router=createTurnRouter(intelligence,'pet',{scope:jid,stage:draft(jid)?.stage||'idle',media:mediaKind(media),test:testMode||classified});
  let appliedPlan=null;
  const aiPlan=async(raw=body,options={})=>{const plan=await router.ask(raw,options);if(plan&&!appliedPlan){sock=conversationSocket(sock,[jid],plan);appliedPlan=plan;}return plan;};
  try{
  if(!agentExecution&&await cancellation(sock,jid,String(body||''),m))return true;
  if(media.audioMessage){await handoff(sock,jid,'Nota de voz pendiente de revisar en WhatsApp');return true;}
  // Explicit conversation controls take priority over any data-entry state.
  // Closing a draft never cancels a confirmed appointment, and vice versa.
  const controlText=natural.replace(/[¿?¡!.,]/g,'').trim();
  const current=draft(jid);
  const restart=/^(?:quiero |quisiera |necesito |puedo )?(?:agendar|reservar|empezar|comenzar|reiniciar|volver a agendar|volver a empezar|volver a comenzar)(?: (?:una cita|la cita|la solicitud|una reserva|la reserva|nuevamente|de nuevo|desde cero|otra vez|todo|por favor|porfa)){1,6}$/.test(controlText)&&/\b(?:desde cero|de nuevo|nuevamente|otra vez|reiniciar)\b/.test(controlText)||/^(?:reiniciar|empezar de cero|nueva cita|nueva reserva)$/.test(controlText);
  const stop=/^(?:quiero |quisiera |necesito |deseo |por favor )?(?:cancelar|cancela|anular|anula|cerrar|abandonar)(?: (?:mi|la|esta|el|una|solicitud|reserva|cita|proceso|todo|por favor|porfa)){0,8}$/.test(controlText)||/^(?:salir|no quiero continuar|ya no quiero agendar|no deseo continuar|no quiero la cita)$/.test(controlText);
  const scheduled=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
  const closeDraft=()=>write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
  if(current&&restart){closeDraft();return handleInner(m,sock,'AGENDAR',true,'Listo, cerré la solicitud incompleta anterior. Tus citas registradas no cambian.\n',agentExecution);}
  if((current||db.rescheduleDrafts[jid])&&stop){
   const rows=scheduled();
   if(rows.length&&/\b(?:cita|reserva)\b/.test(controlText)&&!/\b(?:solicitud|proceso)\b/.test(controlText)){
    await send(sock,jid,'Tienes una solicitud en curso y citas registradas. Para cerrar solo la solicitud escribe SALIR. Para cancelar una cita registrada, indica su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'));return true;
   }
   closeDraft();await send(sock,jid,'Listo, cerré tu solicitud en curso. No se canceló ninguna cita registrada. Puedes escribir AGENDAR cuando quieras comenzar de nuevo.');return true;
  }
  if(!current&&!db.rescheduleDrafts[jid]&&stop&&controlText!=='salir'){
   const rows=scheduled();await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar? Escribe el código indicado:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'):'No tienes citas activas ni solicitudes pendientes. Puedes iniciar una nueva cuando quieras.');return true;
  }
  if(current&&/^(?:hola(?: buenas(?: tardes| noches)?| buenos dias)?|buenos dias|buen dia|buenas tardes|buenas noches|buenas|holi|que mas)$/.test(controlText)){
   await send(sock,jid,'¡Hola! 🐾 Tienes una solicitud de cita en curso. Puedes continuar, hacerme una pregunta, escribir SALIR para cerrarla o REINICIAR para comenzar desde cero.');return true;
  }
  if(current&&/^(?:gracias|muchas gracias|mil gracias|perfecto gracias)$/.test(controlText)){await send(sock,jid,'¡Con gusto! 🐾 Tu solicitud sigue abierta.');return true;}
  // Read-only questions must not overwrite an active appointment draft.
  const questionLike=typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|me puedes|me podrias)\b/.test(natural));
  const info=db.botInfo,priceQuestion=/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural);
  const priceService=db.settings.services.filter(x=>natural.includes(manage.norm(x.name))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(priceQuestion&&!/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural)&&(!draft(jid)||questionLike||!['intake','observations'].includes(draft(jid).stage))){
   const candidates=info.ranges.filter(x=>(!priceService||x.service===priceService.name)&&(' '+natural+' ').includes(' '+manage.norm(x.breed)+' '));
   const best=candidates.reduce((n,x)=>Math.max(n,manage.norm(x.breed).length),0),ranges=candidates.filter(x=>manage.norm(x.breed).length===best).slice(0,4);
   const money=n=>'$ '+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
   await send(sock,jid,'El valor depende del tamaño y la condición del pelo de tu mascota. '+(ranges.length?'Para '+ranges.map(x=>x.breed+' · '+x.service+': '+money(x.min)+' a '+money(x.max)+' COP').join('\n')+'. ':'')+'Te invitamos a AGENDAR una cita para conocer el valor real tras la valoración.');return true;
  }
  if(/\b(asesor|encargad[oa]|persona real|atencion personalizada|hablar con alguien)\b/.test(natural)){await handoff(sock,jid,'Cliente solicita atención humana');return true;}
  let answer=null;
  if(/\b(donde estan|donde quedan|donde quedan ubicados|donde se ubican|ubicacion|direccion|ubicados|ubicadas|donde queda)\b/.test(natural)&&(!['intake','observations'].includes(draft(jid)?.stage)||questionLike)){if(info.address&&info.maps)answer=info.address+'\n'+info.maps;else{await handoff(sock,jid,'Consulta de ubicación sin configurar');return true;}}
  else if(/\b(incluye|incluido|incluyen)\b/.test(natural)&&/\b(bano|banito)\b/.test(natural)){if(info.bath)answer=info.bath;else{await handoff(sock,jid,'Consulta sobre baño');return true;}}
  else if(/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural))answer='El servicio suele tardar entre 1 y 2 horas, según el comportamiento y las condiciones de la mascota. Te avisaremos en cuanto esté lista.';
  else if(/\b(productos|champu|shampoo)\b/.test(natural)&&/\b(utilizan|usan|utiliza|usan|aplican)\b/.test(natural)){if(info.products)answer=info.products;else{await handoff(sock,jid,'Consulta sobre productos utilizados');return true;}}
  else if(/\b(puedo comprar|ustedes venden|ustedes manejan|venden|comprar)\b/.test(natural)){
   const products=Object.values(db.products||{}).filter(p=>p.active!==false&&p.stock>0).slice(0,30);
   answer=products.length?'Nuestro catálogo disponible:\n'+products.map(p=>p.name+' · $ '+String(p.price).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' COP').join('\n')+'\nUn encargado puede ayudarte a comprar.':null;
   if(!answer){await handoff(sock,jid,'Consulta de compra sin catálogo disponible');return true;}
  }else if((!draft(jid)||questionLike)&&/\b(list[oa]|recoger|como esta|como va)\b/.test(natural)&&/\b(perr[oa]|gat[oa]|mascota|peludit[oa])\b/.test(natural)){
   const latest=Object.values(db.appointments).filter(a=>a.jid===jid).sort((a,b)=>(b.updated??0)-(a.updated??0));
   const byPet=new Map();for(const a of latest)if(!byPet.has(a.petUid||a.pet))byPet.set(a.petUid||a.pet,a);
   const relevant=[...byPet.values()].filter(a=>['in_service','completed','delivered','confirmed'].includes(a.status));
   if(relevant.length)answer=relevant.map(a=>a.pet+': '+(statusLabel[a.status]||a.status)+(a.status==='in_service'?'. Está siendo atendida con cuidado; te avisaremos cuando termine.':a.status==='completed'?'. Ya puedes recogerla.':'')).join('\n');
   else{await handoff(sock,jid,'Consulta de estado de mascota sin servicio identificable');return true;}
  }
  if(answer!==null){await send(sock,jid,answer);return true;}
  if(!draft(jid)&&/^(gracias|muchas gracias|mil gracias|perfecto|ok|vale|entendido)$/.test(natural)){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
  let reply='';
  const plain=(!classified||agentExecution==='BOOK')&&!db.rescheduleDrafts[jid]&&!Object.keys(media).some(k=>/^(image|audio|video|document|location|contact|sticker)/.test(k));
  let naturalBooking=plain?booking.parseBooking(body,today(now()),agentExecution==='BOOK'):null,attemptedProjection=false;
  if(plain&&!classified&&!naturalBooking&&!draft(jid)){
   const projected=booking.intentProjection(body,today(now()));
   if(projected){attemptedProjection=true;const intent=(await aiPlan(projected))?.intent;if(intent==='BOOK')naturalBooking=booking.parseBooking(body,today(now()),true);}
  }
  if(plain&&natural==='nueva solicitud'&&draft(jid)?.pendingPlan){
   naturalBooking=draft(jid).pendingPlan;write(()=>{delete db.drafts[jid];});
  }
  if(naturalBooking&&draft(jid)&&draft(jid).stage!=='count'&&naturalBooking.count&&(naturalBooking.date||naturalBooking.requests?.some(x=>x.date||x.hour))){
   write(()=>{draft(jid).pendingPlan=naturalBooking;draft(jid).updated=now();});
   await send(sock,jid,'Tienes una solicitud en curso. Para iniciar la nueva solicitud con esos horarios, escribe NUEVA SOLICITUD. Si prefieres conservar la anterior, continúa enviando los datos que te pedí.');return true;
  }
  if(naturalBooking&&(!draft(jid)||draft(jid).stage==='count')){
   if(naturalBooking.unsupported){await send(sock,jid,'Puedo gestionar hasta 6 mascotas por solicitud. Indica una cantidad del 1 al 6 o escribe ENCARGADO.');return true;}
   const p=naturalBooking;
   if(p.count){
    const pre=p.separate?p.requests:p.date&&p.hour?[{date:p.date,hour:p.hour}]:[];
    const hints=pre.map((x,i)=>x.date&&x.hour?'Mascota '+(p.separate?i+1:'(s)')+' · '+x.date+' '+x.hour+' · '+(available(x.date,p.separate?90:p.count*90).includes(x.hour)?'cupo preliminar':'horario no disponible; buscaremos otro'):'').filter(Boolean);
    write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
    const intro='Entiendo que deseas solicitar servicio para '+p.count+' mascota(s).'+(hints.length?'\n'+hints.join('\n'):'')+'\nAún no hay reserva; validaremos la duración y disponibilidad al terminar los datos.\n';
    return handleInner(m,sock,String(p.count),true,intro,agentExecution?'DATA':'');
   }
   write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
   await send(sock,jid,'Entiendo que deseas una cita'+(p.date?' para '+p.date:'')+(p.hour?' a las '+p.hour:'')+(agentExecution?' . ¿Para cuántas mascotas? Puedes contarme el nombre y la raza en el mismo mensaje.':'. ¿Para cuántas mascotas? Responde del 1 al 6.'));return true;
  }
  const proposalReply=upper.replace(/^CAMBIAR FECHA\b/,'CAMBIAR CAMBIO').match(/^(ACEPTAR|RECHAZAR|CAMBIAR)\s+CAMBIO(?:\s+([A-F0-9]{8}))?$/);
   if(proposalReply){
    const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.expiresAt>now()&&(!proposalReply[2]||a.rebookProposal.id===proposalReply[2]));
    if(candidates.length!==1){await send(sock,jid,candidates.length?'Indica el código de la propuesta que deseas responder.':'No hay una propuesta de cambio vigente. Escribe MIS CITAS o REAGENDAR.');return true;}
    const a=candidates[0],p=a.rebookProposal;
    if(proposalReply[1]==='ACEPTAR'){
     try{reschedule(a,p.date,p.hour,p.fromStart,false,p.reason,'staff-proposal');reply='¡Listo! Cita reagendada: '+a.pet+' · '+a.date+' '+clock(a.start)+'.';}
     catch{reply='El nuevo horario ya no está disponible. Tu cita original se conserva; escribe REAGENDAR para elegir otra fecha.';}
    }else{
     write(()=>{delete a.rebookProposal;a.updated=now();if(proposalReply[1]==='CAMBIAR')db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});
     reply=proposalReply[1]==='CAMBIAR'?'Elige otra fecha para '+a.pet+'. Tu cita original sigue vigente.\n'+dateOptions({service:{minutes:a.minutes}},a.id):'Entendido. Conservamos tu cita original: '+a.date+' '+clock(a.start)+'. Si prefieres otro día, escribe REAGENDAR.';
    }
    await send(sock,jid,reply);return true;
   }
   const rebook=upper.match(/^REAGENDAR(?:\s+(PET-[A-F0-9]{8}))?$/);
  const eligible=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.start>now()).sort((a,b)=>a.start-b.start);
  if(rebook){
   const rows=eligible(),a=rebook[1]?rows.find(x=>x.id===rebook[1]):rows.length===1?rows[0]:null;
   if(a?.groupId){await handoff(sock,jid,'Reagendar reserva de varias mascotas');return true;}
   if(a){write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});reply='Vamos a reagendar a '+a.pet+'. Tu cita anterior se mantiene hasta confirmar el nuevo horario.\n'+dateOptions({service:{minutes:a.minutes}},a.id);}
   else reply=rows.length?'¿Cuál cita deseas reagendar?\n'+rows.map(x=>x.pet+' · '+x.date+' '+clock(x.start)+'\nREAGENDAR '+x.id).join('\n'):'No tienes citas confirmadas futuras para reagendar.';
   await send(sock,jid,reply);return true;
  }
  const rd=db.rescheduleDrafts[jid];
  if(rd&&(now()-rd.at>=DAY||upper==='AGENDAR'))write(()=>{delete db.rescheduleDrafts[jid];});
  if(rd&&db.rescheduleDrafts[jid]&&!/^(AGENDAR|MIS CITAS|ACEPTAR|CANCELAR)(?:\s|$)/.test(upper)){
   const a=eligible().find(x=>x.id===rd.id&&x.start===rd.start);
   if(!a||upper==='SALIR'){write(()=>{delete db.rescheduleDrafts[jid];});reply='Reprogramación cerrada. No se cambió tu reserva desde este asistente.';}
   else if(agentExecution==='DATA'&&/\b(?:mejor|cambia|prefiero|corregir)\b/.test(natural)){
    const date=booking.dateAnswer(body,today(now()))||rd.date,hour=booking.hourAnswer(body);
    const slots=rebookSlots(a,date);
    write(()=>{delete rd.offerAt;delete rd.offerId;rd.date=date;rd.hour=slots.includes(hour)?hour:'';rd.stage=rd.hour?'confirm':slots.length?'hour':'date';rd.at=now();});
    reply=rd.hour?'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.':
     slots.length?'Horarios disponibles '+date+': '+slots.join(' · ')+'\n'+prompt.hour:'No hay horarios disponibles. Elige otra fecha.';
   }
   else if(rd.stage==='date'){const date=dates(text),slots=rebookSlots(a,date);if(!slots.length)reply='No hay horarios disponibles. Elige otra fecha.';else{write(()=>{rd.date=date;rd.stage='hour';rd.at=now();});reply='Horarios disponibles '+date+':\n'+slots.join(' · ')+'\n¿Cuál prefieres?';}}
   else if(rd.stage==='hour'){const hour=manage.hourInput(text);if(!rebookSlots(a,rd.date).includes(hour))reply='Horario no disponible. Elige otro o escribe SALIR.';else{write(()=>{rd.hour=hour;rd.stage='confirm';rd.at=now();delete rd.offerAt;delete rd.offerId;});reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+hour+'? Responde SI o NO.';}}
   else if(bookingConsent(body)&&(!rd.offerAt||!currentConfirmation(m,rd.offerAt,rd.offerId))){
    reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+rd.hour+'? Responde sí o no.';
   }
   else if(bookingConsent(body)){try{reschedule(a,rd.date,rd.hour,rd.start,false);write(()=>{delete db.rescheduleDrafts[jid];});reply='¡Listo! Cita reagendada para '+a.pet+' · '+a.date+' '+clock(a.start)+'. Código: '+appointmentCode(a)+'.';}catch{write(()=>{rd.stage='date';rd.at=now();});reply='El horario cambió. Tu reserva anterior sigue vigente; elige otra fecha.';}}
   else if(natural==='no'){write(()=>{rd.stage='date';rd.at=now();});reply='Elige otra fecha. Tu reserva anterior sigue vigente.';}else reply='Responde SI para confirmar, NO para elegir otro día o SALIR.';
   await send(sock,jid,reply);return true;
  }
  let command=upper.match(/^(ACEPTAR)\s+(PET-[A-F0-9]{8})$/);
  const numbered=natural.match(/^aceptar\s+(\d+)$/);
  if(!command&&numbered){const choice=db.acceptChoices[jid],id=choice?.ids[Number(numbered[1])-1];if(choice&&now()-choice.at<DAY&&id)command=['','ACEPTAR',id];else{await send(sock,jid,'Escribe ACEPTAR para ver tus propuestas disponibles.');return true;}}
  if(!command&&/^(aceptar|acepto|acepto la cotizacion|confirmo la cita|si acepto|dale confirmo|de una confirmo)$/.test(natural)){
   const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='quoted'&&a.start>now()).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   if(candidates.length===1)command=['','ACEPTAR',candidates[0].id];
   else if(candidates.length>1){write(()=>{db.acceptChoices[jid]={ids:candidates.map(a=>a.id),at:now()};});await send(sock,jid,'Tienes varias propuestas. ¿Cuál deseas aceptar?\n'+candidates.map((a,i)=>(i+1)+'. '+a.pet+' · '+a.date+' '+clock(a.start)+' · '+a.service+' · $'+a.price).join('\n')+'\nResponde ACEPTAR 1, ACEPTAR 2, etc.');return true;}
   else{await send(sock,jid,'No tienes propuestas pendientes de aceptar. Escribe MIS CITAS para consultar tus reservas.');return true;}
  }
  if(!command&&!draft(jid)){
   const intent=/^(quiero cancelar mi cita|cancela mi cita|necesito cancelar la cita|no puedo asistir cancela mi cita)$/.test(natural)?'CANCELAR':null;
   if(intent){const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&(intent==='ACEPTAR'?a.status==='quoted':['review','quoted','confirmed'].includes(a.status)));
    if(intent==='ACEPTAR'&&candidates.length===1)command=['',intent,candidates[0].id];
    else {reply=candidates.length?candidates.map(a=>a.pet+' · '+a.date+' '+clock(a.start)+' · '+intent+' '+a.id).join('\n'):'No tienes citas que coincidan.';
     await send(sock,jid,reply);return true;}
   }
  }
  if(command){
   const a=db.appointments[command[2]];
   if(!a||a.jid!==jid)reply='No encontré esa cita para tu cuenta.';
   else if(a.status==='confirmed')reply='Tu cita '+a.id+' ya está confirmada.';
   else if(a.status!=='quoted'||a.start<=now())reply='La cotización no está disponible. Contacta a la peluquería.';
   else if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))reply='El turno ya no está disponible. Contacta a la peluquería.';
   else {acceptQuote(a,jid);reply='¡Listo! Cita confirmada 🐾\n'+a.pet+' · '+a.date+' '+clock(a.start)+'\nCódigo: '+appointmentCode(a)+'\nValor estimado: $'+a.price+' COP, sujeto a valoración presencial. Te informaremos de cualquier cambio antes del servicio.\nPara otra cita escribe AGENDAR; para cambiarla, REAGENDAR; para consultar o cancelar, MIS CITAS.\n'+messages().closing;}
  }else if(upper==='MIS CITAS'||upper==='CANCELAR'||/^(mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|no puedo ir)$/.test(natural)){
   const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
   reply=rows.length?rows.map(a=>appointmentCode(a)+' · '+a.pet+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end)+' · '+statusLabel[a.status]+(a.status==='quoted'?'\n$'+a.price+' COP · ACEPTAR '+a.id:'')+'\nCANCELAR '+a.id).join('\n\n'):'No tienes citas activas.';
  }else if(upper==='SALIR'){
   write(()=>{delete db.drafts[jid];});reply='Solicitud cerrada. Escribe AGENDAR cuando quieras comenzar.\n'+messages().closing;
  }else if(!draft(jid)&&/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural)){
   const i=manage.serviceIndex(text,db.settings.services),svc=db.settings.services[i],entries=svc?db.priceCatalog.filter(x=>x.service===svc.name):[];
   reply=(svc?'Para '+svc.name.toLowerCase()+':\n':'')+(entries.length?entries.slice(0,12).map(x=>x.breed+' precio de referencia '+x.price+' COP').join('\n')+'\n':'')+'El precio final depende del tamaño, estado del pelo y valoración. Si quieres sacar una cita, dime AGENDAR o que necesitas un turno.';
  }else if((m.message?.ephemeralMessage?.message||m.message||{}).imageMessage&&draft(jid)?.stage!=='photo'){
   // Media re-delivery with a different WhatsApp message ID must not advance a later step.
   return true;
  }else if(upper==='AGENDAR'||!draft(jid)){
   if(upper==='AGENDAR'||/^(hola(?: buenas(?: tardes| noches)?| buenos dias)?|buen[oa]s|buenos dias|buen dia|que mas|holi|buenas tardes|buenas noches)$/.test(natural)||/^(?:puedo|podria|me puedes|me podrias|quiero|quisiera|necesito) (?:agendar|reservar|sacar|programar|solicitar)(?: una? (?:cita|turno))?(?: por favor)?$/.test(natural)||/^(?:tienen|hay) (?:citas|turnos|cupos)(?: disponibles)?$/.test(natural)||(!questionLike&&!/\b(no quiero|no necesito|no puedo|cancelar|reagendar|reprogramar|anular)\b/.test(natural)&&/\b(cita|agendar|turno|banar|banito|bano|peluquear|motilar)\b/.test(natural))){
    write(()=>{db.drafts[jid]={stage:'count',updated:now()};});reply=messages().welcome+'\n¿Para cuántas mascotas deseas solicitar servicio? Responde del 1 al 6. Escribe SALIR si quieres parar.\nDespués te indicaré cómo enviarnos los datos (Copia y pega el formato cuando aparezca).';
   }else {
    const plan=!classified?await aiPlan():null;
    const canonical={BOOK:'AGENDAR',LOCATION:'Dónde están ubicados',BATH:'Qué incluye el baño',DURATION:'Cuánto demora el servicio',PRODUCTS:'Qué productos utilizan',CATALOG:'Ustedes venden productos',STATUS:'Cómo está mi mascota'}[plan?.intent];
    if(canonical&&!db.inbox[jid]?.manual)return handleInner(m,sock,canonical,true);
    if(plan?.intent==='CANCEL'||plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
    if(plan?.intent==='RESTART')return handleInner(m,sock,'AGENDAR',true);
    if(plan?.intent==='THANKS'){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
    if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
    router.clarify();
    if(intelligence.enabled?.()&&!testMode){await send(sock,jid,'¿Quieres solicitar una cita, consultar nuestros servicios, conocer precios de referencia o revisar el estado de tu mascota? Si necesitas ayuda personalizada, escribe ENCARGADO. 🐾');return true;}
    await handoff(sock,jid,'Mensaje no reconocido');return true;}
   }else{
    // Do not save an unresolved question as customer data.
    const stage=draft(jid).stage;
    const expectedQuestion=(['date','splitDate'].includes(stage)&&!!dates(text))||(['hour','splitHour'].includes(stage)&&!!booking.hourAnswer(text))||(['service','returnService'].includes(stage)&&!!serviceAt(manage.serviceIndex(text,db.settings.services)));
    // The form is a local handler only when its input is actually a form.
    // Free-form messages, even without a question mark, need arbitration.
    const hasFormFields=/(?:^|\n)\s*\**\s*(?:nombre del cliente|nombre completo|cliente|tel[eé]fono|celular|nombre de la mascota|mascota|raza|especie(?: \(perro\/gato\))?|tama[nñ]o|servicio)\s*\**\s*:/i.test(String(body||''));
    const ordinaryForm=stage==='intake'&&hasFormFields;
    const strictService=['service','returnService'].includes(stage)&&(/^\d+$/.test(text)||db.settings.services.some(x=>manage.norm(x.name)===natural));
    const invalidInput=mediaKind(media)==='text'&&(
     stage==='intake'&&!ordinaryForm||
     stage==='count'&&!/^(?:[1-6]|un|una|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)&&!hasFormFields||
     ['returnPet','petChoice'].includes(stage)&&!/^\d+$/.test(text)||
     ['returnService','service'].includes(stage)&&!strictService&&!/^(?:nueva mascota|otra mascota|registrar otra mascota|bano|banito|banar|bano y corte|corte de unas)$/.test(natural)||
     stage==='photo'||
     ['date','splitDate'].includes(stage)&&!dates(text)||
     ['hour','splitHour'].includes(stage)&&!booking.hourAnswer(text)||
     ['owner','pet','breed','size','phone','observations'].includes(stage)&&/^(?:quiero|quisiera|necesito|puedo|podria|me puedes|me podrias|no quiero|no necesito|ayuda|consultar|saber|como|donde|cuando|que|cual|cuanto)\b/.test(natural)||
     stage==='confirm'&&!/^(?:si|si porfa|si por favor|dale|listo|de una|confirmo|hagale|esta bien|perfecto|no|no gracias|cambiar horario|otra hora)$/.test(natural)
    );
    if(!classified&&((questionLike&&!expectedQuestion)||invalidInput)){
     const plan=await aiPlan(body,{control:true});
     const queries={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?'};
     if(queries[plan?.intent])return handleInner(m,sock,queries[plan.intent],true);
     if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
     if(plan?.intent==='GREETING'||plan?.intent==='THANKS'){await send(sock,jid,'Tu solicitud sigue abierta. Puedes continuar, consultar algo o escribir SALIR para cerrarla.');return true;}
     if(plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
     if(plan?.intent==='CANCEL'){const rows=scheduled();await send(sock,jid,'Puedo ayudarte a cancelar. Para cerrar la solicitud incompleta escribe SALIR.'+(rows.length?' Para cancelar una cita registrada, elige su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'): ' No tienes citas registradas activas.'));return true;}
     if(plan?.intent==='RESTART'){await send(sock,jid,'¿Deseas descartar la solicitud actual y empezar otra? Escribe REINICIAR para confirmarlo. Las citas registradas no se modificarán.');return true;}
     if(plan?.intent==='BOOK'){await send(sock,jid,'Tienes una solicitud de cita en curso. ¿Quieres continuar con ella o comenzar otra desde cero? Escribe REINICIAR para comenzar de nuevo.');return true;}
     router.clarify();await send(sock,jid,'No quiero confundir tu mensaje con los datos de tu cita. ¿Qué necesitas hacer: continuar la solicitud, consultar algo, reiniciar o cancelarla? Escribe ENCARGADO si prefieres atención personalizada.');return true;
    }
    const d=structuredClone(draft(jid)),next=(stage)=>{delete d.offerAt;delete d.offerId;delete d.pendingPlan;d.stage=stage;d.updated=now();write(()=>{db.drafts[jid]=d;});};
   function startMember(){
    const owner=Object.values(db.owners).find(x=>x.jid===jid),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&!d.members.some(x=>x.petUid===p.uid)):[];
    const n=d.members.length+1;
    if(owner){d.owner=owner.name;d.phone=owner.phone;}
    if(!d.newPetSelected&&pets.length===1&&d.count===1){const pet=pets[0];d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');return 'Hola '+owner.name+' 🐾. ¿Qué servicio deseas para '+pet.name+'?\n'+services()+'\nSi deseas registrar otra mascota, escribe NUEVA MASCOTA.';}
    if(!d.newPetSelected&&pets.length){d.petChoices=pets.map(p=>p.uid);next('returnPet');return 'Mascota '+n+' de '+d.count+': selecciona una mascota registrada:\n'+pets.map((p,i)=>(i+1)+'. '+p.name+' · '+p.breed).join('\n')+'\n0. Registrar otra mascota';}
    if(agentExecution){d.agentAwait=nextIntake(d);next('intake');return 'Mascota '+n+' de '+d.count+'\n'+intakeQuestion(d.agentAwait);}
    next('intake');return 'Mascota '+n+' de '+d.count+'\n'+(d.owner&&d.phone?intakeForm().replace('Nombre del cliente:\nTeléfono:\n',''):intakeForm());
   }
   function finishMember(){
    d.members??=[];for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}const member={owner:d.owner,phone:d.phone,pet:d.pet,petUid:d.petUid,breed:d.breed,size:d.size,species:d.species,sex:d.sex,service:d.service,photo:d.photo,observations:d.observations};
    if(Number.isInteger(d.editMemberIndex)){d.members[d.editMemberIndex]=member;delete d.editMemberIndex;}else d.members.push(member);
    if(d.members.length<(d.count||1)){
     for(const k of ['pet','petUid','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','newPetSelected'])delete d[k];
     return startMember();
    }
    if(d.plan){
     d.separate=d.plan.separate===true&&d.members.length>1;
     if(d.separate){d.requests=Array.from({length:d.members.length},(_,i)=>({...d.plan.requests?.[i]}));d.scheduleIndex=0;return nextSplit();}
     d.date=d.plan.date;d.hour=d.plan.hour;
     if(d.date&&available(d.date,bookingMinutes(d)).length){
      const slots=available(d.date,bookingMinutes(d));
      if(!d.hour&&Array.isArray(d.plan.hourChoices)){
       const valid=d.plan.hourChoices.filter(h=>slots.includes(h));
       if(valid.length===1)d.hour=valid[0];
      }
      if(d.hour&&slots.includes(d.hour)){next('confirm');return bookingSummary(d);}
      next('hour');return 'Disponibilidad '+d.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;
     }
    }
    next('date');return dateOptions(d);
   }
   function nextSplit(){
    for(let i=d.scheduleIndex||0;i<d.members.length;i++){
     d.scheduleIndex=i;const p=d.requests[i],name=d.members[i].pet;
     if(!p.date||!splitSlots(d,i,p.date).length){p.hour='';next('splitDate');return '¿Qué fecha deseas para '+name+'? Indica hoy, mañana o una fecha AAAA-MM-DD.';}
     const slots=splitSlots(d,i,p.date);
     if(!slots.includes(p.hour)){p.hour='';next('splitHour');return 'Horarios disponibles para '+name+' · '+p.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;}
    }
    next('confirm');return bookingSummary(d);
   }
   function continueIntake(){
    const missing=nextIntake(d);
    if(missing){d.agentAwait=missing;next('intake');return intakeQuestion(missing);}
    delete d.agentAwait;
    if(!d.photo&&!d.petUid){next('photo');return prompt.photo;}
    if(!Object.hasOwn(d,'observations')){next('observations');return prompt.observations;}
    return finishMember();
   }
   if(agentExecution==='PATCH'||agentExecution==='DATA'&&d.stage==='correctionPet'){
    let extracted=extractIntake(body,db.settings.services,today(now()));
    // A singular pet profile describes one member, not a reduction of an existing group.
    if(d.count>1&&extracted.count===1&&extracted.patch.pet&&!extracted.correction)delete extracted.count;
    if(d.stage==='correctionPet'){
     extracted=d.pendingCorrection;
     const keepCount=extracted.count<d.members.length?extracted.count:1;
     const names=text.split(/\s+y\s+|[,;]+/i).map(manage.norm).filter(Boolean);
     const indices=names.map(name=>d.members.findIndex(x=>manage.norm(x.pet)===name));
     if(indices.length!==keepCount||new Set(indices).size!==keepCount||indices.some(index=>index<0)){
      await send(sock,jid,'Indica '+keepCount+' nombre(s) de la lista: '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     if(extracted.count<d.members.length){
      d.members=indices.map(index=>d.members[index]);
      delete d.plan?.requests;delete d.plan?.separate;delete d.requests;delete d.separate;
     }else d.editMemberIndex=indices[0];
     delete d.pendingCorrection;
    }
    const {patch,clear,schedule,replacement,count,invalidCount,separate,requests,ambiguousHour}=extracted;
    if(invalidCount){await send(sock,jid,'Puedo gestionar entre una y seis mascotas. ¿Cuántas deseas agendar?');return true;}
    d.members??=[];
    const previousCount=d.count||1;
    if(count&&count<d.members.length){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Qué '+count+' mascota(s) deseas conservar? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    const needsPetSelection=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    if(needsPetSelection&&d.members.length>1&&d.members.length>=previousCount&&!Number.isInteger(d.editMemberIndex)){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    d.count=count||previousCount;
    d.plan={...(d.plan||{}),date:d.date||d.plan?.date,hour:d.hour||d.plan?.hour,...schedule};
    if(ambiguousHour&&!schedule.hour){
     delete d.plan.hour;
     d.plan.hourChoices=ambiguousHour;
    }else if(schedule.hour)delete d.plan.hourChoices;
    if(separate){d.plan.separate=true;d.plan.requests=requests;}
    else if(d.separate&&d.requests)d.plan.requests=structuredClone(d.requests);
    delete d.date;delete d.hour;
    const petFields=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    const own=Object.values(db.owners).find(x=>x.jid===jid);
    if(!d.owner&&own)d.owner=own.name;
    if(!d.phone&&own)d.phone=own.phone;
    const complete=d.members.length>=d.count||d.members.length>=previousCount;
    if(complete&&petFields){
     if(d.members.length>1&&!Number.isInteger(d.editMemberIndex)){
      d.pendingCorrection=extracted;next('correctionPet');
      await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     d.editMemberIndex??=0;Object.assign(d,d.members[d.editMemberIndex]);
    }
    for(const k of ['owner','phone'])if(patch[k]||clear.includes(k)){
     for(const x of d.members)if(patch[k])x[k]=patch[k];else delete x[k];
    }
    if(replacement&&!patch.pet||patch.pet&&manage.norm(patch.pet)!==manage.norm(d.pet)){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','petChoices','agentAwait'])delete d[k];
     d.newPetSelected=true;
    }
    for(const k of clear)delete d[k];
    Object.assign(d,patch);
    if(d.pet&&!d.petUid&&own&&!d.newPetSelected){
     const known=Object.values(db.pets).filter(x=>x.ownerUid===own.uid&&manage.norm(x.name)===manage.norm(d.pet));
     if(known.length===1){
      const p=known[0];d.petUid=p.uid;
      for(const k of ['breed','species','sex','size'])d[k]||=p[k];
     }
    }
    if(complete&&!petFields&&d.count>previousCount){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','service','petChoices','newPetSelected'])delete d[k];
     await send(sock,jid,startMember());return true;
    }
    if(complete&&!petFields&&d.count<=previousCount){
     Object.assign(d,d.members.at(-1),patch);for(const k of clear)delete d[k];
     d.editMemberIndex=d.members.length-1;
    }
    await send(sock,jid,continueIntake());return true;
   }
   switch(d.stage){
    case 'count':{
     if(/^[1-6]$/.test(text)||/^(una?|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)){d.count=/^[1-6]$/.test(text)?Number(text):({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[natural];d.members=[];reply=startMember();break;}
     // Allow an existing client using the older complete text format to continue.
     if(!parseIntake(body).missing.length){d.count=1;d.members=[];Object.assign(d,parseIntake(body).data);next('photo');reply=prompt.photo;break;}
     if(!/^\d+$/.test(text))router.clarify();reply='¿Para cuántas mascotas? Responde del 1 al 6. Si necesitas más, escribe ENCARGADO.';break;
    }
    case 'returnPet':{
     if(text==='0'){next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const pet=db.pets[d.petChoices?.[Number(text)-1]];
     if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para otra mascota.';break;}
     d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');reply=services();break;
    }
    case 'returnService':{
     if(/^(nueva mascota|otra mascota|registrar otra mascota)$/.test(natural)){for(const k of ['petUid','pet','breed','size','species','sex','service','photo'])delete d[k];next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}
     d.service={...serviceAt(i)};d.observations='Cliente recurrente: confirmar condiciones actuales antes de valorar.';if(agentExecution&&!petSex(d.sex)){next('returnSex');reply=intakeQuestion('sex');break;}reply=finishMember();break;
    }
    case 'returnSex':{const sex=petSex(text);if(!sex){reply=intakeQuestion('sex');break;}d.sex=sex;reply=finishMember();break;}
    case 'intake':{if(agentExecution==='DATA'){
     const missing=collectIntake(d,body);if(missing){d.agentAwait=missing;next('intake');reply=intakeQuestion(missing);break;}
     reply=continueIntake();break;
    }const parsed=parseIntake((d.owner&&d.phone?'Nombre del cliente: '+d.owner+'\nTeléfono: '+d.phone+'\n':'')+body);if(parsed.missing.length){reply='Revisa estos datos: '+parsed.missing.join(', ')+'.\n'+intakeForm();break;}Object.assign(d,parsed.data);next('photo');reply=prompt.photo;break;}
    case 'owner':if(text.length<2){reply=prompt.owner;break;}d.owner=clean(text,100);next('phone');reply=prompt.phone;break;
    case 'phone':{const phone=manage.phone(text);if(!phoneRE.test(phone)){reply=prompt.phone;break;}d.phone=phone;const linked=Object.values(db.owners).find(x=>x.jid===jid);const matches=jid.endsWith('@s.whatsapp.net')&&phone===jid.split('@')[0]?Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===phone):[];const owner=linked||(matches.length===1?matches[0]:null);const pets=owner?Object.values(db.pets).filter(x=>x.ownerUid===owner.uid):[];if(pets.length){d.petChoices=pets.map(x=>x.uid);next('petChoice');reply='Selecciona tu mascota:\n'+pets.map((x,i)=>(i+1)+'. '+x.name+' · '+(x.breed||x.size)).join('\n')+'\n0. Registrar otra mascota';}else{next('pet');reply=prompt.pet;}break;}
    case 'petChoice':{if(text==='0'){next('pet');reply=prompt.pet;break;}const i=Number(text)-1,pet=db.pets[d.petChoices?.[i]];if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para registrar otra mascota.';break;}d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed||'';d.species=pet.species||'';next(d.breed?'size':'breed');reply=d.breed?prompt.size:prompt.breed;break;}
    case 'pet':if(text.length<1){reply=prompt.pet;break;}d.pet=clean(text,80);next('breed');reply=prompt.breed;break;
    case 'breed':if(text.length<2){reply=prompt.breed;break;}d.breed=clean(text,100);next('size');reply=prompt.size;break;
    case 'size':if(text.length<3){reply=prompt.size;break;}d.size=clean(text,200);next('photo');reply=prompt.photo;break;
    case 'photo':{
     const media=m.message?.ephemeralMessage?.message||m.message||{};
     if(!media.imageMessage||!downloadPhoto){reply=prompt.photo;break;}
     try{const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('format');
      const digest=crypto.createHash('sha256').update(b).digest('hex');
      if(d.photoDigest===digest&&d.photo)return true;
      d.photoDigest=digest;d.photo=crypto.randomUUID()+'.jpg';fs.writeFileSync(path.join(photos,d.photo),b,{flag:'wx',mode:0o600});
      if(agentExecution&&d.service){reply=continueIntake();}else if(d.service){next('observations');reply=prompt.observations;}else{next('service');reply=services();}
     }catch{reply='No pude guardar la foto. Envíala como imagen JPG de hasta 1 MB, no como documento.';}break;}
    case 'service':{const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}d.serviceIndex=i;d.service={...serviceAt(i)};next('observations');const price=db.priceCatalog.find(x=>x.breed.toLocaleLowerCase('es')===(d.breed||'').toLocaleLowerCase('es')&&x.service===d.service.name)?.price;reply=(price==null?'':'Precio de referencia: $'+price+' COP, sujeto a valoración.\n')+prompt.observations;break;}
    case 'observations':if(!text){reply=prompt.observations;break;}d.observations=clean(text,500);reply=finishMember();break;
    case 'splitDate':{
     const i=d.scheduleIndex,date=dates(text),slots=splitSlots(d,i,date);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. Indica otra fecha para '+d.members[i].pet+'.';break;}
     d.requests[i]={date,hour:''};next('splitHour');reply='Horarios para '+d.members[i].pet+' · '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;
    }
    case 'splitHour':{
     const i=d.scheduleIndex,p=d.requests[i],hour=booking.hourAnswer(text);
     if(!splitSlots(d,i,p.date).includes(hour)){reply='Ese horario no está disponible o es ambiguo. '+prompt.hour;break;}
     p.hour=hour;d.scheduleIndex=i+1;reply=nextSplit();break;
    }
    case 'date':{
     const date=dates(text),slots=available(date,bookingMinutes(d),'',false,jid);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. '+dateOptions(d);break;}
     d.date=date;next('hour');reply='Disponibilidad '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;}
    case 'hour':{
     const hour=booking.hourAnswer(text);if(!available(d.date,bookingMinutes(d),'',false,jid).includes(hour)){reply='Ese horario no está disponible o falta indicar a. m. / p. m. '+prompt.hour;break;}
     d.hour=hour;next('confirm');reply=bookingSummary(d);break;}
    case 'confirm':
     if(bookingConsent(body)&&(!d.offerAt||!currentConfirmation(m,d.offerAt,d.offerId))){reply=bookingSummary(d);break;}
     if(bookingConsent(body)){try{const rows=create(d,jid);reply='Solicitud '+rows.map(a=>appointmentCode(a)).join(', ')+' recibida. Reservamos provisionalmente el turno; la peluquería revisará tu foto y enviará una cotización. Aún no es una cita confirmada.';}catch{if(d.separate){d.scheduleIndex=0;reply='Algún horario cambió. '+nextSplit();}else{next('date');reply='Ese turno ya no está disponible. '+dateOptions(d);}}}
     else if(['no','no gracias','cambiar horario','otra hora'].includes(natural)){if(d.separate){d.scheduleIndex=0;d.requests=d.members.map(()=>({date:'',hour:''}));reply=nextSplit();}else{next('date');reply=dateOptions(d);}}else reply=prompt.confirm;break;
    default:write(()=>{delete db.drafts[jid];});reply='Escribe AGENDAR para volver a comenzar.';
   }
  }
  await send(sock,jid,prefix+reply);return true;
  }finally{router.finish();}
 }
 function handle(m,sock,body){const task=chain.then(()=>handleInner(m,sock,body));chain=task.catch(()=>{diagnostic('tool_error');diagnostic('unanswered');});return task;}
 async function tick(sock,getSocket=()=>sock){
  if(busyTick||!sock)return;busyTick=true;
  try{
   expire();const at=now(),day=today(at);
   for(const o of Object.values(db.staffOutbox)){if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}if(o.state!=='queued')continue;if(!getSocket())break;write(()=>{o.state='sending';});try{await send(sock,o.jid,o.text);write(()=>{o.state='sent';o.sentAt=now();});}catch{write(()=>{o.state='uncertain';});}break;}
   if(!db.settings.enabled)return;
   // Schedule at configured local time one calendar day before. Do not send after start/cancellation.
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.date===shift(day,1)&&at>=instant(day,db.settings.reminder)&&a.start>at&&!db.outbox[a.id+':reminder']){
    write(()=>queue(a,'reminder','🐾 Recordatorio TARS Pet: mañana '+a.date+' a las '+clock(a.start)+' tienes la cita '+a.id+' de '+a.pet+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.start>at&&a.start-at<=120*MIN&&!db.outbox[a.id+':reminder2h']){
    write(()=>queue(a,'reminder2h','🐾 Recordatorio TARS Pet: tu cita '+a.id+' de '+a.pet+' es hoy a las '+clock(a.start)+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const o of Object.values(db.outbox)){
    if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}
    if(o.state!=='queued')continue;
    const a=db.appointments[o.appointment];
    if(!a||(o.type.startsWith('rebook-proposal:')&&(a.status!=='confirmed'||!a.rebookProposal||o.type!=='rebook-proposal:'+a.rebookProposal.id||a.rebookProposal.expiresAt<=at))||(o.type.startsWith('reschedule:')&&(a.status!=='confirmed'||o.type!=='reschedule:'+a.reschedules?.length))||(o.type==='quote'&&(a.status!=='quoted'||a.start<=at))||(o.type==='reminder'&&(a.status!=='confirmed'||a.date!==shift(day,1)))||(o.type==='reminder2h'&&(a.status!=='confirmed'||a.start<=at))){write(()=>{o.state='skipped';});continue;}
    if(!jidRE.test(o.jid||'')){write(()=>{o.state='skipped';});continue;}
    if(!getSocket())break;
    write(()=>{o.state='sending';});
    try{await send(sock,o.jid,o.body);write(()=>{o.state='sent';o.sentAt=now();});}
    catch{write(()=>{o.state='uncertain';});}
    break;
   }
  }finally{busyTick=false;}
 }
 return {handle,tick,admin,list,available,settings:()=>structuredClone(db.settings)};
}
module.exports={createPet,today,shift,instant,defaults,petReceipt};
+a.price+' COP':'')).join('\n\n'):'No tienes citas que coincidan con la consulta.'};
   }
   if(tool==='review_quote'){
    const a=db.appointments[args.id];
    if(!a||a.jid!==jid||a.status!=='quoted'||a.start<=now()||!Number.isSafeInteger(a.price))return reject('No hay cotización vigente para esta cita');
    return propose('quote',{id:a.id,start:a.start,price:a.price,minutes:a.minutes,updated:a.updated},'Cotización: '+appointmentDetails(a)+' · 
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    if(!Array.isArray(args.ids)||!args.ids.length||args.ids.length>6||new Set(args.ids).size!==args.ids.length)return reject('Identifica las citas');
    const rows=args.ids.map(id=>db.appointments[id]);
    if(rows.some(a=>!a||a.jid!==jid||!['review','quoted','confirmed'].includes(a.status)||a.start<=now()))return reject('Cita no cancelable o no autorizada');
    return propose('cancel',{rows:rows.map(a=>({id:a.id,start:a.start,status:a.status}))},'¿Confirmas cancelar estas citas?\n'+rows.map(appointmentDetails).join('\n'));
   }
   if(tool==='review_rebook'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    const a=db.appointments[args.id];if(!a||a.jid!==jid||a.status!=='confirmed'||a.start<=now()||!rebookSlots(a,args.date).includes(args.hour))return reject('Cita o horario no disponible');
    return propose('rebook',{id:a.id,start:a.start,date:args.date,hour:args.hour},'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+args.date+' a las '+args.hour+'?');
   }
   if(tool==='confirm'){
    const pending=session().pending;
    if(!exactConsent||!pending?.offerId||now()-pending.at>10*MIN||!currentConfirmation(m,pending.at,pending.offerId))return reject('Se necesita confirmación explícita de la propuesta vigente');
    if(pending.kind==='booking'){
     const d=structuredClone(db.drafts[jid]);if(!d||JSON.stringify(d)!==pending.data.snapshot)return reject('La solicitud cambió; vuelve a revisarla');
     for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}
     const rows=create(d,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Solicitud recibida: '+rows.map(appointmentCode).join(', ')+'. Pendiente de valoración y cotización; aún no es una cita confirmada.'};
    }
    if(pending.kind==='cancel'){
     const rows=pending.data.rows.map(x=>({expected:x,a:db.appointments[x.id]}));
     if(rows.some(({a,expected})=>!a||a.jid!==jid||a.start!==expected.start||a.status!==expected.status||a.start<=now()))return reject('La cita cambió; revisa de nuevo');
     write(()=>{for(const {a} of rows)cancel(a);delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Citas canceladas: '+rows.map(({a})=>appointmentDetails(a)).join('\n')};
    }
    if(pending.kind==='rebook'){
     const p=pending.data,a=db.appointments[p.id];if(!a||a.jid!==jid)return reject('Cita no autorizada');
     reschedule(a,p.date,p.hour,p.start,false);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita reagendada: '+appointmentDetails(a)};
    }
    return reject('Operación no autorizada');
   }
   if(tool==='discard_draft'){
    if(!/^(?:quiero |deseo |necesito )?(?:cancelar|cancela|cerrar|descartar|salir|abandonar)(?: (?:la|mi|esta|solicitud|proceso|borrador))*$/i.test(manage.norm(text)))return reject('Confirma si quieres cerrar únicamente la solicitud');
    write(()=>{delete db.drafts[jid];const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
    return {ok:true,terminal:true,verifiedText:'Solicitud incompleta cerrada. Tus citas registradas no cambian.'};
   }
   if(tool==='handoff'){write(()=>{const x=db.inbox[jid];if(x){x.manual=true;x.needsAttention=true;x.attentionReason='Solicitud de atención humana';}});return {ok:true,terminal:true,verifiedText:'Un encargado te atenderá personalmente.'};}
   return reject('Herramienta no autorizada');
  };
  if(/^(?:no|no gracias|no confirmo|no quiero confirmar)$/i.test(manage.norm(text)))write(()=>{const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const offeredTools=exactConsent&&session().pending?.offerId?{confirm:tools.confirm}:tools;
  const result=await runAgent({intelligence,kind:'pet',scope:jid,message:media.imageMessage?'[El cliente adjuntó una foto en este mensaje] '+text:text,history:session().history||[],state,tools:offeredTools,execute});
  // Synthetic laboratory: expose tool outcomes, not provider credentials.
  console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error,missing})=>({tool,ok,error,missing}))}));
  const sent=await send(sock,jid,result.text);
  write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.history=[...(s.history||[]),{role:'user',text:text||'[imagen]'}, {role:'assistant',text:result.text}].slice(-24);if(s.pending&&!s.pending.offerId&&result.results.some(r=>r.ok&&r.verifiedText&&r.terminal))s.pending.offerId=sent?.key?.id||null;});
  return true;
 }

 async function handleInner(m,sock,body,classified=false,prefix='',agentExecution=''){
  const jid=m.key?.remoteJid;if(m.key?.fromMe||!jidRE.test(jid||''))return false;
  const received=Number(m.messageTimestamp);
  if(!classified&&received>0&&(now()/1000-received>600||received-now()/1000>120))return true;
  expire();
  const text=clean(body,500),upper=text.toUpperCase(),natural=manage.norm(text),mid=m.key.id?jid+'|'+m.key.id:'';
  if(!classified&&mid&&db.seen[mid])return true;
  // Mark before sending: duplicate delivery cannot create duplicate appointments.
  if(!classified)write(()=>{if(mid){db.seen[mid]=now();const keys=Object.keys(db.seen);for(const k of keys.slice(0,Math.max(0,keys.length-2000)))delete db.seen[k];}logMessage(jid,'in',text||((m.message?.ephemeralMessage?.message||m.message||{}).audioMessage?'[Nota de voz: revisar en WhatsApp]':'[Adjunto]'));});
  if(!db.settings.enabled||db.inbox[jid]?.manual){if(!classified)diagnostic(db.inbox[jid]?.manual?'manual':'disabled');return true;}
  const media=m.message?.ephemeralMessage?.message||m.message||{};
  if(!classified&&autonomousLab)return autonomousHandle(m,sock,body,jid,media);
  if(!classified&&(commercialSpeech(body)!=='statement'||db.cancelChoices[jid]&&negativeConfirmation.test(natural))&&await cancellation(sock,jid,String(body||''),m))return true;
  if(!classified&&!testMode&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){diagnostic('disabled');await send(sock,jid,UNAVAILABLE);return true;}
  if(!classified&&!testMode&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function')return agentHandle(m,sock,body,jid,media);
  const router=createTurnRouter(intelligence,'pet',{scope:jid,stage:draft(jid)?.stage||'idle',media:mediaKind(media),test:testMode||classified});
  let appliedPlan=null;
  const aiPlan=async(raw=body,options={})=>{const plan=await router.ask(raw,options);if(plan&&!appliedPlan){sock=conversationSocket(sock,[jid],plan);appliedPlan=plan;}return plan;};
  try{
  if(!agentExecution&&await cancellation(sock,jid,String(body||''),m))return true;
  if(media.audioMessage){await handoff(sock,jid,'Nota de voz pendiente de revisar en WhatsApp');return true;}
  // Explicit conversation controls take priority over any data-entry state.
  // Closing a draft never cancels a confirmed appointment, and vice versa.
  const controlText=natural.replace(/[¿?¡!.,]/g,'').trim();
  const current=draft(jid);
  const restart=/^(?:quiero |quisiera |necesito |puedo )?(?:agendar|reservar|empezar|comenzar|reiniciar|volver a agendar|volver a empezar|volver a comenzar)(?: (?:una cita|la cita|la solicitud|una reserva|la reserva|nuevamente|de nuevo|desde cero|otra vez|todo|por favor|porfa)){1,6}$/.test(controlText)&&/\b(?:desde cero|de nuevo|nuevamente|otra vez|reiniciar)\b/.test(controlText)||/^(?:reiniciar|empezar de cero|nueva cita|nueva reserva)$/.test(controlText);
  const stop=/^(?:quiero |quisiera |necesito |deseo |por favor )?(?:cancelar|cancela|anular|anula|cerrar|abandonar)(?: (?:mi|la|esta|el|una|solicitud|reserva|cita|proceso|todo|por favor|porfa)){0,8}$/.test(controlText)||/^(?:salir|no quiero continuar|ya no quiero agendar|no deseo continuar|no quiero la cita)$/.test(controlText);
  const scheduled=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
  const closeDraft=()=>write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
  if(current&&restart){closeDraft();return handleInner(m,sock,'AGENDAR',true,'Listo, cerré la solicitud incompleta anterior. Tus citas registradas no cambian.\n',agentExecution);}
  if((current||db.rescheduleDrafts[jid])&&stop){
   const rows=scheduled();
   if(rows.length&&/\b(?:cita|reserva)\b/.test(controlText)&&!/\b(?:solicitud|proceso)\b/.test(controlText)){
    await send(sock,jid,'Tienes una solicitud en curso y citas registradas. Para cerrar solo la solicitud escribe SALIR. Para cancelar una cita registrada, indica su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'));return true;
   }
   closeDraft();await send(sock,jid,'Listo, cerré tu solicitud en curso. No se canceló ninguna cita registrada. Puedes escribir AGENDAR cuando quieras comenzar de nuevo.');return true;
  }
  if(!current&&!db.rescheduleDrafts[jid]&&stop&&controlText!=='salir'){
   const rows=scheduled();await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar? Escribe el código indicado:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'):'No tienes citas activas ni solicitudes pendientes. Puedes iniciar una nueva cuando quieras.');return true;
  }
  if(current&&/^(?:hola(?: buenas(?: tardes| noches)?| buenos dias)?|buenos dias|buen dia|buenas tardes|buenas noches|buenas|holi|que mas)$/.test(controlText)){
   await send(sock,jid,'¡Hola! 🐾 Tienes una solicitud de cita en curso. Puedes continuar, hacerme una pregunta, escribir SALIR para cerrarla o REINICIAR para comenzar desde cero.');return true;
  }
  if(current&&/^(?:gracias|muchas gracias|mil gracias|perfecto gracias)$/.test(controlText)){await send(sock,jid,'¡Con gusto! 🐾 Tu solicitud sigue abierta.');return true;}
  // Read-only questions must not overwrite an active appointment draft.
  const questionLike=typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|me puedes|me podrias)\b/.test(natural));
  const info=db.botInfo,priceQuestion=/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural);
  const priceService=db.settings.services.filter(x=>natural.includes(manage.norm(x.name))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(priceQuestion&&!/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural)&&(!draft(jid)||questionLike||!['intake','observations'].includes(draft(jid).stage))){
   const candidates=info.ranges.filter(x=>(!priceService||x.service===priceService.name)&&(' '+natural+' ').includes(' '+manage.norm(x.breed)+' '));
   const best=candidates.reduce((n,x)=>Math.max(n,manage.norm(x.breed).length),0),ranges=candidates.filter(x=>manage.norm(x.breed).length===best).slice(0,4);
   const money=n=>'$ '+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
   await send(sock,jid,'El valor depende del tamaño y la condición del pelo de tu mascota. '+(ranges.length?'Para '+ranges.map(x=>x.breed+' · '+x.service+': '+money(x.min)+' a '+money(x.max)+' COP').join('\n')+'. ':'')+'Te invitamos a AGENDAR una cita para conocer el valor real tras la valoración.');return true;
  }
  if(/\b(asesor|encargad[oa]|persona real|atencion personalizada|hablar con alguien)\b/.test(natural)){await handoff(sock,jid,'Cliente solicita atención humana');return true;}
  let answer=null;
  if(/\b(donde estan|donde quedan|donde quedan ubicados|donde se ubican|ubicacion|direccion|ubicados|ubicadas|donde queda)\b/.test(natural)&&(!['intake','observations'].includes(draft(jid)?.stage)||questionLike)){if(info.address&&info.maps)answer=info.address+'\n'+info.maps;else{await handoff(sock,jid,'Consulta de ubicación sin configurar');return true;}}
  else if(/\b(incluye|incluido|incluyen)\b/.test(natural)&&/\b(bano|banito)\b/.test(natural)){if(info.bath)answer=info.bath;else{await handoff(sock,jid,'Consulta sobre baño');return true;}}
  else if(/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural))answer='El servicio suele tardar entre 1 y 2 horas, según el comportamiento y las condiciones de la mascota. Te avisaremos en cuanto esté lista.';
  else if(/\b(productos|champu|shampoo)\b/.test(natural)&&/\b(utilizan|usan|utiliza|usan|aplican)\b/.test(natural)){if(info.products)answer=info.products;else{await handoff(sock,jid,'Consulta sobre productos utilizados');return true;}}
  else if(/\b(puedo comprar|ustedes venden|ustedes manejan|venden|comprar)\b/.test(natural)){
   const products=Object.values(db.products||{}).filter(p=>p.active!==false&&p.stock>0).slice(0,30);
   answer=products.length?'Nuestro catálogo disponible:\n'+products.map(p=>p.name+' · $ '+String(p.price).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' COP').join('\n')+'\nUn encargado puede ayudarte a comprar.':null;
   if(!answer){await handoff(sock,jid,'Consulta de compra sin catálogo disponible');return true;}
  }else if((!draft(jid)||questionLike)&&/\b(list[oa]|recoger|como esta|como va)\b/.test(natural)&&/\b(perr[oa]|gat[oa]|mascota|peludit[oa])\b/.test(natural)){
   const latest=Object.values(db.appointments).filter(a=>a.jid===jid).sort((a,b)=>(b.updated??0)-(a.updated??0));
   const byPet=new Map();for(const a of latest)if(!byPet.has(a.petUid||a.pet))byPet.set(a.petUid||a.pet,a);
   const relevant=[...byPet.values()].filter(a=>['in_service','completed','delivered','confirmed'].includes(a.status));
   if(relevant.length)answer=relevant.map(a=>a.pet+': '+(statusLabel[a.status]||a.status)+(a.status==='in_service'?'. Está siendo atendida con cuidado; te avisaremos cuando termine.':a.status==='completed'?'. Ya puedes recogerla.':'')).join('\n');
   else{await handoff(sock,jid,'Consulta de estado de mascota sin servicio identificable');return true;}
  }
  if(answer!==null){await send(sock,jid,answer);return true;}
  if(!draft(jid)&&/^(gracias|muchas gracias|mil gracias|perfecto|ok|vale|entendido)$/.test(natural)){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
  let reply='';
  const plain=(!classified||agentExecution==='BOOK')&&!db.rescheduleDrafts[jid]&&!Object.keys(media).some(k=>/^(image|audio|video|document|location|contact|sticker)/.test(k));
  let naturalBooking=plain?booking.parseBooking(body,today(now()),agentExecution==='BOOK'):null,attemptedProjection=false;
  if(plain&&!classified&&!naturalBooking&&!draft(jid)){
   const projected=booking.intentProjection(body,today(now()));
   if(projected){attemptedProjection=true;const intent=(await aiPlan(projected))?.intent;if(intent==='BOOK')naturalBooking=booking.parseBooking(body,today(now()),true);}
  }
  if(plain&&natural==='nueva solicitud'&&draft(jid)?.pendingPlan){
   naturalBooking=draft(jid).pendingPlan;write(()=>{delete db.drafts[jid];});
  }
  if(naturalBooking&&draft(jid)&&draft(jid).stage!=='count'&&naturalBooking.count&&(naturalBooking.date||naturalBooking.requests?.some(x=>x.date||x.hour))){
   write(()=>{draft(jid).pendingPlan=naturalBooking;draft(jid).updated=now();});
   await send(sock,jid,'Tienes una solicitud en curso. Para iniciar la nueva solicitud con esos horarios, escribe NUEVA SOLICITUD. Si prefieres conservar la anterior, continúa enviando los datos que te pedí.');return true;
  }
  if(naturalBooking&&(!draft(jid)||draft(jid).stage==='count')){
   if(naturalBooking.unsupported){await send(sock,jid,'Puedo gestionar hasta 6 mascotas por solicitud. Indica una cantidad del 1 al 6 o escribe ENCARGADO.');return true;}
   const p=naturalBooking;
   if(p.count){
    const pre=p.separate?p.requests:p.date&&p.hour?[{date:p.date,hour:p.hour}]:[];
    const hints=pre.map((x,i)=>x.date&&x.hour?'Mascota '+(p.separate?i+1:'(s)')+' · '+x.date+' '+x.hour+' · '+(available(x.date,p.separate?90:p.count*90).includes(x.hour)?'cupo preliminar':'horario no disponible; buscaremos otro'):'').filter(Boolean);
    write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
    const intro='Entiendo que deseas solicitar servicio para '+p.count+' mascota(s).'+(hints.length?'\n'+hints.join('\n'):'')+'\nAún no hay reserva; validaremos la duración y disponibilidad al terminar los datos.\n';
    return handleInner(m,sock,String(p.count),true,intro,agentExecution?'DATA':'');
   }
   write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
   await send(sock,jid,'Entiendo que deseas una cita'+(p.date?' para '+p.date:'')+(p.hour?' a las '+p.hour:'')+(agentExecution?' . ¿Para cuántas mascotas? Puedes contarme el nombre y la raza en el mismo mensaje.':'. ¿Para cuántas mascotas? Responde del 1 al 6.'));return true;
  }
  const proposalReply=upper.replace(/^CAMBIAR FECHA\b/,'CAMBIAR CAMBIO').match(/^(ACEPTAR|RECHAZAR|CAMBIAR)\s+CAMBIO(?:\s+([A-F0-9]{8}))?$/);
   if(proposalReply){
    const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.expiresAt>now()&&(!proposalReply[2]||a.rebookProposal.id===proposalReply[2]));
    if(candidates.length!==1){await send(sock,jid,candidates.length?'Indica el código de la propuesta que deseas responder.':'No hay una propuesta de cambio vigente. Escribe MIS CITAS o REAGENDAR.');return true;}
    const a=candidates[0],p=a.rebookProposal;
    if(proposalReply[1]==='ACEPTAR'){
     try{reschedule(a,p.date,p.hour,p.fromStart,false,p.reason,'staff-proposal');reply='¡Listo! Cita reagendada: '+a.pet+' · '+a.date+' '+clock(a.start)+'.';}
     catch{reply='El nuevo horario ya no está disponible. Tu cita original se conserva; escribe REAGENDAR para elegir otra fecha.';}
    }else{
     write(()=>{delete a.rebookProposal;a.updated=now();if(proposalReply[1]==='CAMBIAR')db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});
     reply=proposalReply[1]==='CAMBIAR'?'Elige otra fecha para '+a.pet+'. Tu cita original sigue vigente.\n'+dateOptions({service:{minutes:a.minutes}},a.id):'Entendido. Conservamos tu cita original: '+a.date+' '+clock(a.start)+'. Si prefieres otro día, escribe REAGENDAR.';
    }
    await send(sock,jid,reply);return true;
   }
   const rebook=upper.match(/^REAGENDAR(?:\s+(PET-[A-F0-9]{8}))?$/);
  const eligible=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.start>now()).sort((a,b)=>a.start-b.start);
  if(rebook){
   const rows=eligible(),a=rebook[1]?rows.find(x=>x.id===rebook[1]):rows.length===1?rows[0]:null;
   if(a?.groupId){await handoff(sock,jid,'Reagendar reserva de varias mascotas');return true;}
   if(a){write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});reply='Vamos a reagendar a '+a.pet+'. Tu cita anterior se mantiene hasta confirmar el nuevo horario.\n'+dateOptions({service:{minutes:a.minutes}},a.id);}
   else reply=rows.length?'¿Cuál cita deseas reagendar?\n'+rows.map(x=>x.pet+' · '+x.date+' '+clock(x.start)+'\nREAGENDAR '+x.id).join('\n'):'No tienes citas confirmadas futuras para reagendar.';
   await send(sock,jid,reply);return true;
  }
  const rd=db.rescheduleDrafts[jid];
  if(rd&&(now()-rd.at>=DAY||upper==='AGENDAR'))write(()=>{delete db.rescheduleDrafts[jid];});
  if(rd&&db.rescheduleDrafts[jid]&&!/^(AGENDAR|MIS CITAS|ACEPTAR|CANCELAR)(?:\s|$)/.test(upper)){
   const a=eligible().find(x=>x.id===rd.id&&x.start===rd.start);
   if(!a||upper==='SALIR'){write(()=>{delete db.rescheduleDrafts[jid];});reply='Reprogramación cerrada. No se cambió tu reserva desde este asistente.';}
   else if(agentExecution==='DATA'&&/\b(?:mejor|cambia|prefiero|corregir)\b/.test(natural)){
    const date=booking.dateAnswer(body,today(now()))||rd.date,hour=booking.hourAnswer(body);
    const slots=rebookSlots(a,date);
    write(()=>{delete rd.offerAt;delete rd.offerId;rd.date=date;rd.hour=slots.includes(hour)?hour:'';rd.stage=rd.hour?'confirm':slots.length?'hour':'date';rd.at=now();});
    reply=rd.hour?'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.':
     slots.length?'Horarios disponibles '+date+': '+slots.join(' · ')+'\n'+prompt.hour:'No hay horarios disponibles. Elige otra fecha.';
   }
   else if(rd.stage==='date'){const date=dates(text),slots=rebookSlots(a,date);if(!slots.length)reply='No hay horarios disponibles. Elige otra fecha.';else{write(()=>{rd.date=date;rd.stage='hour';rd.at=now();});reply='Horarios disponibles '+date+':\n'+slots.join(' · ')+'\n¿Cuál prefieres?';}}
   else if(rd.stage==='hour'){const hour=manage.hourInput(text);if(!rebookSlots(a,rd.date).includes(hour))reply='Horario no disponible. Elige otro o escribe SALIR.';else{write(()=>{rd.hour=hour;rd.stage='confirm';rd.at=now();delete rd.offerAt;delete rd.offerId;});reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+hour+'? Responde SI o NO.';}}
   else if(bookingConsent(body)&&(!rd.offerAt||!currentConfirmation(m,rd.offerAt,rd.offerId))){
    reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+rd.hour+'? Responde sí o no.';
   }
   else if(bookingConsent(body)){try{reschedule(a,rd.date,rd.hour,rd.start,false);write(()=>{delete db.rescheduleDrafts[jid];});reply='¡Listo! Cita reagendada para '+a.pet+' · '+a.date+' '+clock(a.start)+'. Código: '+appointmentCode(a)+'.';}catch{write(()=>{rd.stage='date';rd.at=now();});reply='El horario cambió. Tu reserva anterior sigue vigente; elige otra fecha.';}}
   else if(natural==='no'){write(()=>{rd.stage='date';rd.at=now();});reply='Elige otra fecha. Tu reserva anterior sigue vigente.';}else reply='Responde SI para confirmar, NO para elegir otro día o SALIR.';
   await send(sock,jid,reply);return true;
  }
  let command=upper.match(/^(ACEPTAR)\s+(PET-[A-F0-9]{8})$/);
  const numbered=natural.match(/^aceptar\s+(\d+)$/);
  if(!command&&numbered){const choice=db.acceptChoices[jid],id=choice?.ids[Number(numbered[1])-1];if(choice&&now()-choice.at<DAY&&id)command=['','ACEPTAR',id];else{await send(sock,jid,'Escribe ACEPTAR para ver tus propuestas disponibles.');return true;}}
  if(!command&&/^(aceptar|acepto|acepto la cotizacion|confirmo la cita|si acepto|dale confirmo|de una confirmo)$/.test(natural)){
   const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='quoted'&&a.start>now()).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   if(candidates.length===1)command=['','ACEPTAR',candidates[0].id];
   else if(candidates.length>1){write(()=>{db.acceptChoices[jid]={ids:candidates.map(a=>a.id),at:now()};});await send(sock,jid,'Tienes varias propuestas. ¿Cuál deseas aceptar?\n'+candidates.map((a,i)=>(i+1)+'. '+a.pet+' · '+a.date+' '+clock(a.start)+' · '+a.service+' · $'+a.price).join('\n')+'\nResponde ACEPTAR 1, ACEPTAR 2, etc.');return true;}
   else{await send(sock,jid,'No tienes propuestas pendientes de aceptar. Escribe MIS CITAS para consultar tus reservas.');return true;}
  }
  if(!command&&!draft(jid)){
   const intent=/^(quiero cancelar mi cita|cancela mi cita|necesito cancelar la cita|no puedo asistir cancela mi cita)$/.test(natural)?'CANCELAR':null;
   if(intent){const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&(intent==='ACEPTAR'?a.status==='quoted':['review','quoted','confirmed'].includes(a.status)));
    if(intent==='ACEPTAR'&&candidates.length===1)command=['',intent,candidates[0].id];
    else {reply=candidates.length?candidates.map(a=>a.pet+' · '+a.date+' '+clock(a.start)+' · '+intent+' '+a.id).join('\n'):'No tienes citas que coincidan.';
     await send(sock,jid,reply);return true;}
   }
  }
  if(command){
   const a=db.appointments[command[2]];
   if(!a||a.jid!==jid)reply='No encontré esa cita para tu cuenta.';
   else if(a.status==='confirmed')reply='Tu cita '+a.id+' ya está confirmada.';
   else if(a.status!=='quoted'||a.start<=now())reply='La cotización no está disponible. Contacta a la peluquería.';
   else if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))reply='El turno ya no está disponible. Contacta a la peluquería.';
   else {acceptQuote(a,jid);reply='¡Listo! Cita confirmada 🐾\n'+a.pet+' · '+a.date+' '+clock(a.start)+'\nCódigo: '+appointmentCode(a)+'\nValor estimado: $'+a.price+' COP, sujeto a valoración presencial. Te informaremos de cualquier cambio antes del servicio.\nPara otra cita escribe AGENDAR; para cambiarla, REAGENDAR; para consultar o cancelar, MIS CITAS.\n'+messages().closing;}
  }else if(upper==='MIS CITAS'||upper==='CANCELAR'||/^(mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|no puedo ir)$/.test(natural)){
   const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
   reply=rows.length?rows.map(a=>appointmentCode(a)+' · '+a.pet+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end)+' · '+statusLabel[a.status]+(a.status==='quoted'?'\n$'+a.price+' COP · ACEPTAR '+a.id:'')+'\nCANCELAR '+a.id).join('\n\n'):'No tienes citas activas.';
  }else if(upper==='SALIR'){
   write(()=>{delete db.drafts[jid];});reply='Solicitud cerrada. Escribe AGENDAR cuando quieras comenzar.\n'+messages().closing;
  }else if(!draft(jid)&&/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural)){
   const i=manage.serviceIndex(text,db.settings.services),svc=db.settings.services[i],entries=svc?db.priceCatalog.filter(x=>x.service===svc.name):[];
   reply=(svc?'Para '+svc.name.toLowerCase()+':\n':'')+(entries.length?entries.slice(0,12).map(x=>x.breed+' precio de referencia '+x.price+' COP').join('\n')+'\n':'')+'El precio final depende del tamaño, estado del pelo y valoración. Si quieres sacar una cita, dime AGENDAR o que necesitas un turno.';
  }else if((m.message?.ephemeralMessage?.message||m.message||{}).imageMessage&&draft(jid)?.stage!=='photo'){
   // Media re-delivery with a different WhatsApp message ID must not advance a later step.
   return true;
  }else if(upper==='AGENDAR'||!draft(jid)){
   if(upper==='AGENDAR'||/^(hola(?: buenas(?: tardes| noches)?| buenos dias)?|buen[oa]s|buenos dias|buen dia|que mas|holi|buenas tardes|buenas noches)$/.test(natural)||/^(?:puedo|podria|me puedes|me podrias|quiero|quisiera|necesito) (?:agendar|reservar|sacar|programar|solicitar)(?: una? (?:cita|turno))?(?: por favor)?$/.test(natural)||/^(?:tienen|hay) (?:citas|turnos|cupos)(?: disponibles)?$/.test(natural)||(!questionLike&&!/\b(no quiero|no necesito|no puedo|cancelar|reagendar|reprogramar|anular)\b/.test(natural)&&/\b(cita|agendar|turno|banar|banito|bano|peluquear|motilar)\b/.test(natural))){
    write(()=>{db.drafts[jid]={stage:'count',updated:now()};});reply=messages().welcome+'\n¿Para cuántas mascotas deseas solicitar servicio? Responde del 1 al 6. Escribe SALIR si quieres parar.\nDespués te indicaré cómo enviarnos los datos (Copia y pega el formato cuando aparezca).';
   }else {
    const plan=!classified?await aiPlan():null;
    const canonical={BOOK:'AGENDAR',LOCATION:'Dónde están ubicados',BATH:'Qué incluye el baño',DURATION:'Cuánto demora el servicio',PRODUCTS:'Qué productos utilizan',CATALOG:'Ustedes venden productos',STATUS:'Cómo está mi mascota'}[plan?.intent];
    if(canonical&&!db.inbox[jid]?.manual)return handleInner(m,sock,canonical,true);
    if(plan?.intent==='CANCEL'||plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
    if(plan?.intent==='RESTART')return handleInner(m,sock,'AGENDAR',true);
    if(plan?.intent==='THANKS'){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
    if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
    router.clarify();
    if(intelligence.enabled?.()&&!testMode){await send(sock,jid,'¿Quieres solicitar una cita, consultar nuestros servicios, conocer precios de referencia o revisar el estado de tu mascota? Si necesitas ayuda personalizada, escribe ENCARGADO. 🐾');return true;}
    await handoff(sock,jid,'Mensaje no reconocido');return true;}
   }else{
    // Do not save an unresolved question as customer data.
    const stage=draft(jid).stage;
    const expectedQuestion=(['date','splitDate'].includes(stage)&&!!dates(text))||(['hour','splitHour'].includes(stage)&&!!booking.hourAnswer(text))||(['service','returnService'].includes(stage)&&!!serviceAt(manage.serviceIndex(text,db.settings.services)));
    // The form is a local handler only when its input is actually a form.
    // Free-form messages, even without a question mark, need arbitration.
    const hasFormFields=/(?:^|\n)\s*\**\s*(?:nombre del cliente|nombre completo|cliente|tel[eé]fono|celular|nombre de la mascota|mascota|raza|especie(?: \(perro\/gato\))?|tama[nñ]o|servicio)\s*\**\s*:/i.test(String(body||''));
    const ordinaryForm=stage==='intake'&&hasFormFields;
    const strictService=['service','returnService'].includes(stage)&&(/^\d+$/.test(text)||db.settings.services.some(x=>manage.norm(x.name)===natural));
    const invalidInput=mediaKind(media)==='text'&&(
     stage==='intake'&&!ordinaryForm||
     stage==='count'&&!/^(?:[1-6]|un|una|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)&&!hasFormFields||
     ['returnPet','petChoice'].includes(stage)&&!/^\d+$/.test(text)||
     ['returnService','service'].includes(stage)&&!strictService&&!/^(?:nueva mascota|otra mascota|registrar otra mascota|bano|banito|banar|bano y corte|corte de unas)$/.test(natural)||
     stage==='photo'||
     ['date','splitDate'].includes(stage)&&!dates(text)||
     ['hour','splitHour'].includes(stage)&&!booking.hourAnswer(text)||
     ['owner','pet','breed','size','phone','observations'].includes(stage)&&/^(?:quiero|quisiera|necesito|puedo|podria|me puedes|me podrias|no quiero|no necesito|ayuda|consultar|saber|como|donde|cuando|que|cual|cuanto)\b/.test(natural)||
     stage==='confirm'&&!/^(?:si|si porfa|si por favor|dale|listo|de una|confirmo|hagale|esta bien|perfecto|no|no gracias|cambiar horario|otra hora)$/.test(natural)
    );
    if(!classified&&((questionLike&&!expectedQuestion)||invalidInput)){
     const plan=await aiPlan(body,{control:true});
     const queries={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?'};
     if(queries[plan?.intent])return handleInner(m,sock,queries[plan.intent],true);
     if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
     if(plan?.intent==='GREETING'||plan?.intent==='THANKS'){await send(sock,jid,'Tu solicitud sigue abierta. Puedes continuar, consultar algo o escribir SALIR para cerrarla.');return true;}
     if(plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
     if(plan?.intent==='CANCEL'){const rows=scheduled();await send(sock,jid,'Puedo ayudarte a cancelar. Para cerrar la solicitud incompleta escribe SALIR.'+(rows.length?' Para cancelar una cita registrada, elige su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'): ' No tienes citas registradas activas.'));return true;}
     if(plan?.intent==='RESTART'){await send(sock,jid,'¿Deseas descartar la solicitud actual y empezar otra? Escribe REINICIAR para confirmarlo. Las citas registradas no se modificarán.');return true;}
     if(plan?.intent==='BOOK'){await send(sock,jid,'Tienes una solicitud de cita en curso. ¿Quieres continuar con ella o comenzar otra desde cero? Escribe REINICIAR para comenzar de nuevo.');return true;}
     router.clarify();await send(sock,jid,'No quiero confundir tu mensaje con los datos de tu cita. ¿Qué necesitas hacer: continuar la solicitud, consultar algo, reiniciar o cancelarla? Escribe ENCARGADO si prefieres atención personalizada.');return true;
    }
    const d=structuredClone(draft(jid)),next=(stage)=>{delete d.offerAt;delete d.offerId;delete d.pendingPlan;d.stage=stage;d.updated=now();write(()=>{db.drafts[jid]=d;});};
   function startMember(){
    const owner=Object.values(db.owners).find(x=>x.jid===jid),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&!d.members.some(x=>x.petUid===p.uid)):[];
    const n=d.members.length+1;
    if(owner){d.owner=owner.name;d.phone=owner.phone;}
    if(!d.newPetSelected&&pets.length===1&&d.count===1){const pet=pets[0];d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');return 'Hola '+owner.name+' 🐾. ¿Qué servicio deseas para '+pet.name+'?\n'+services()+'\nSi deseas registrar otra mascota, escribe NUEVA MASCOTA.';}
    if(!d.newPetSelected&&pets.length){d.petChoices=pets.map(p=>p.uid);next('returnPet');return 'Mascota '+n+' de '+d.count+': selecciona una mascota registrada:\n'+pets.map((p,i)=>(i+1)+'. '+p.name+' · '+p.breed).join('\n')+'\n0. Registrar otra mascota';}
    if(agentExecution){d.agentAwait=nextIntake(d);next('intake');return 'Mascota '+n+' de '+d.count+'\n'+intakeQuestion(d.agentAwait);}
    next('intake');return 'Mascota '+n+' de '+d.count+'\n'+(d.owner&&d.phone?intakeForm().replace('Nombre del cliente:\nTeléfono:\n',''):intakeForm());
   }
   function finishMember(){
    d.members??=[];for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}const member={owner:d.owner,phone:d.phone,pet:d.pet,petUid:d.petUid,breed:d.breed,size:d.size,species:d.species,sex:d.sex,service:d.service,photo:d.photo,observations:d.observations};
    if(Number.isInteger(d.editMemberIndex)){d.members[d.editMemberIndex]=member;delete d.editMemberIndex;}else d.members.push(member);
    if(d.members.length<(d.count||1)){
     for(const k of ['pet','petUid','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','newPetSelected'])delete d[k];
     return startMember();
    }
    if(d.plan){
     d.separate=d.plan.separate===true&&d.members.length>1;
     if(d.separate){d.requests=Array.from({length:d.members.length},(_,i)=>({...d.plan.requests?.[i]}));d.scheduleIndex=0;return nextSplit();}
     d.date=d.plan.date;d.hour=d.plan.hour;
     if(d.date&&available(d.date,bookingMinutes(d)).length){
      const slots=available(d.date,bookingMinutes(d));
      if(!d.hour&&Array.isArray(d.plan.hourChoices)){
       const valid=d.plan.hourChoices.filter(h=>slots.includes(h));
       if(valid.length===1)d.hour=valid[0];
      }
      if(d.hour&&slots.includes(d.hour)){next('confirm');return bookingSummary(d);}
      next('hour');return 'Disponibilidad '+d.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;
     }
    }
    next('date');return dateOptions(d);
   }
   function nextSplit(){
    for(let i=d.scheduleIndex||0;i<d.members.length;i++){
     d.scheduleIndex=i;const p=d.requests[i],name=d.members[i].pet;
     if(!p.date||!splitSlots(d,i,p.date).length){p.hour='';next('splitDate');return '¿Qué fecha deseas para '+name+'? Indica hoy, mañana o una fecha AAAA-MM-DD.';}
     const slots=splitSlots(d,i,p.date);
     if(!slots.includes(p.hour)){p.hour='';next('splitHour');return 'Horarios disponibles para '+name+' · '+p.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;}
    }
    next('confirm');return bookingSummary(d);
   }
   function continueIntake(){
    const missing=nextIntake(d);
    if(missing){d.agentAwait=missing;next('intake');return intakeQuestion(missing);}
    delete d.agentAwait;
    if(!d.photo&&!d.petUid){next('photo');return prompt.photo;}
    if(!Object.hasOwn(d,'observations')){next('observations');return prompt.observations;}
    return finishMember();
   }
   if(agentExecution==='PATCH'||agentExecution==='DATA'&&d.stage==='correctionPet'){
    let extracted=extractIntake(body,db.settings.services,today(now()));
    // A singular pet profile describes one member, not a reduction of an existing group.
    if(d.count>1&&extracted.count===1&&extracted.patch.pet&&!extracted.correction)delete extracted.count;
    if(d.stage==='correctionPet'){
     extracted=d.pendingCorrection;
     const keepCount=extracted.count<d.members.length?extracted.count:1;
     const names=text.split(/\s+y\s+|[,;]+/i).map(manage.norm).filter(Boolean);
     const indices=names.map(name=>d.members.findIndex(x=>manage.norm(x.pet)===name));
     if(indices.length!==keepCount||new Set(indices).size!==keepCount||indices.some(index=>index<0)){
      await send(sock,jid,'Indica '+keepCount+' nombre(s) de la lista: '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     if(extracted.count<d.members.length){
      d.members=indices.map(index=>d.members[index]);
      delete d.plan?.requests;delete d.plan?.separate;delete d.requests;delete d.separate;
     }else d.editMemberIndex=indices[0];
     delete d.pendingCorrection;
    }
    const {patch,clear,schedule,replacement,count,invalidCount,separate,requests,ambiguousHour}=extracted;
    if(invalidCount){await send(sock,jid,'Puedo gestionar entre una y seis mascotas. ¿Cuántas deseas agendar?');return true;}
    d.members??=[];
    const previousCount=d.count||1;
    if(count&&count<d.members.length){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Qué '+count+' mascota(s) deseas conservar? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    const needsPetSelection=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    if(needsPetSelection&&d.members.length>1&&d.members.length>=previousCount&&!Number.isInteger(d.editMemberIndex)){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    d.count=count||previousCount;
    d.plan={...(d.plan||{}),date:d.date||d.plan?.date,hour:d.hour||d.plan?.hour,...schedule};
    if(ambiguousHour&&!schedule.hour){
     delete d.plan.hour;
     d.plan.hourChoices=ambiguousHour;
    }else if(schedule.hour)delete d.plan.hourChoices;
    if(separate){d.plan.separate=true;d.plan.requests=requests;}
    else if(d.separate&&d.requests)d.plan.requests=structuredClone(d.requests);
    delete d.date;delete d.hour;
    const petFields=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    const own=Object.values(db.owners).find(x=>x.jid===jid);
    if(!d.owner&&own)d.owner=own.name;
    if(!d.phone&&own)d.phone=own.phone;
    const complete=d.members.length>=d.count||d.members.length>=previousCount;
    if(complete&&petFields){
     if(d.members.length>1&&!Number.isInteger(d.editMemberIndex)){
      d.pendingCorrection=extracted;next('correctionPet');
      await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     d.editMemberIndex??=0;Object.assign(d,d.members[d.editMemberIndex]);
    }
    for(const k of ['owner','phone'])if(patch[k]||clear.includes(k)){
     for(const x of d.members)if(patch[k])x[k]=patch[k];else delete x[k];
    }
    if(replacement&&!patch.pet||patch.pet&&manage.norm(patch.pet)!==manage.norm(d.pet)){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','petChoices','agentAwait'])delete d[k];
     d.newPetSelected=true;
    }
    for(const k of clear)delete d[k];
    Object.assign(d,patch);
    if(d.pet&&!d.petUid&&own&&!d.newPetSelected){
     const known=Object.values(db.pets).filter(x=>x.ownerUid===own.uid&&manage.norm(x.name)===manage.norm(d.pet));
     if(known.length===1){
      const p=known[0];d.petUid=p.uid;
      for(const k of ['breed','species','sex','size'])d[k]||=p[k];
     }
    }
    if(complete&&!petFields&&d.count>previousCount){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','service','petChoices','newPetSelected'])delete d[k];
     await send(sock,jid,startMember());return true;
    }
    if(complete&&!petFields&&d.count<=previousCount){
     Object.assign(d,d.members.at(-1),patch);for(const k of clear)delete d[k];
     d.editMemberIndex=d.members.length-1;
    }
    await send(sock,jid,continueIntake());return true;
   }
   switch(d.stage){
    case 'count':{
     if(/^[1-6]$/.test(text)||/^(una?|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)){d.count=/^[1-6]$/.test(text)?Number(text):({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[natural];d.members=[];reply=startMember();break;}
     // Allow an existing client using the older complete text format to continue.
     if(!parseIntake(body).missing.length){d.count=1;d.members=[];Object.assign(d,parseIntake(body).data);next('photo');reply=prompt.photo;break;}
     if(!/^\d+$/.test(text))router.clarify();reply='¿Para cuántas mascotas? Responde del 1 al 6. Si necesitas más, escribe ENCARGADO.';break;
    }
    case 'returnPet':{
     if(text==='0'){next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const pet=db.pets[d.petChoices?.[Number(text)-1]];
     if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para otra mascota.';break;}
     d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');reply=services();break;
    }
    case 'returnService':{
     if(/^(nueva mascota|otra mascota|registrar otra mascota)$/.test(natural)){for(const k of ['petUid','pet','breed','size','species','sex','service','photo'])delete d[k];next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}
     d.service={...serviceAt(i)};d.observations='Cliente recurrente: confirmar condiciones actuales antes de valorar.';if(agentExecution&&!petSex(d.sex)){next('returnSex');reply=intakeQuestion('sex');break;}reply=finishMember();break;
    }
    case 'returnSex':{const sex=petSex(text);if(!sex){reply=intakeQuestion('sex');break;}d.sex=sex;reply=finishMember();break;}
    case 'intake':{if(agentExecution==='DATA'){
     const missing=collectIntake(d,body);if(missing){d.agentAwait=missing;next('intake');reply=intakeQuestion(missing);break;}
     reply=continueIntake();break;
    }const parsed=parseIntake((d.owner&&d.phone?'Nombre del cliente: '+d.owner+'\nTeléfono: '+d.phone+'\n':'')+body);if(parsed.missing.length){reply='Revisa estos datos: '+parsed.missing.join(', ')+'.\n'+intakeForm();break;}Object.assign(d,parsed.data);next('photo');reply=prompt.photo;break;}
    case 'owner':if(text.length<2){reply=prompt.owner;break;}d.owner=clean(text,100);next('phone');reply=prompt.phone;break;
    case 'phone':{const phone=manage.phone(text);if(!phoneRE.test(phone)){reply=prompt.phone;break;}d.phone=phone;const linked=Object.values(db.owners).find(x=>x.jid===jid);const matches=jid.endsWith('@s.whatsapp.net')&&phone===jid.split('@')[0]?Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===phone):[];const owner=linked||(matches.length===1?matches[0]:null);const pets=owner?Object.values(db.pets).filter(x=>x.ownerUid===owner.uid):[];if(pets.length){d.petChoices=pets.map(x=>x.uid);next('petChoice');reply='Selecciona tu mascota:\n'+pets.map((x,i)=>(i+1)+'. '+x.name+' · '+(x.breed||x.size)).join('\n')+'\n0. Registrar otra mascota';}else{next('pet');reply=prompt.pet;}break;}
    case 'petChoice':{if(text==='0'){next('pet');reply=prompt.pet;break;}const i=Number(text)-1,pet=db.pets[d.petChoices?.[i]];if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para registrar otra mascota.';break;}d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed||'';d.species=pet.species||'';next(d.breed?'size':'breed');reply=d.breed?prompt.size:prompt.breed;break;}
    case 'pet':if(text.length<1){reply=prompt.pet;break;}d.pet=clean(text,80);next('breed');reply=prompt.breed;break;
    case 'breed':if(text.length<2){reply=prompt.breed;break;}d.breed=clean(text,100);next('size');reply=prompt.size;break;
    case 'size':if(text.length<3){reply=prompt.size;break;}d.size=clean(text,200);next('photo');reply=prompt.photo;break;
    case 'photo':{
     const media=m.message?.ephemeralMessage?.message||m.message||{};
     if(!media.imageMessage||!downloadPhoto){reply=prompt.photo;break;}
     try{const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('format');
      const digest=crypto.createHash('sha256').update(b).digest('hex');
      if(d.photoDigest===digest&&d.photo)return true;
      d.photoDigest=digest;d.photo=crypto.randomUUID()+'.jpg';fs.writeFileSync(path.join(photos,d.photo),b,{flag:'wx',mode:0o600});
      if(agentExecution&&d.service){reply=continueIntake();}else if(d.service){next('observations');reply=prompt.observations;}else{next('service');reply=services();}
     }catch{reply='No pude guardar la foto. Envíala como imagen JPG de hasta 1 MB, no como documento.';}break;}
    case 'service':{const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}d.serviceIndex=i;d.service={...serviceAt(i)};next('observations');const price=db.priceCatalog.find(x=>x.breed.toLocaleLowerCase('es')===(d.breed||'').toLocaleLowerCase('es')&&x.service===d.service.name)?.price;reply=(price==null?'':'Precio de referencia: $'+price+' COP, sujeto a valoración.\n')+prompt.observations;break;}
    case 'observations':if(!text){reply=prompt.observations;break;}d.observations=clean(text,500);reply=finishMember();break;
    case 'splitDate':{
     const i=d.scheduleIndex,date=dates(text),slots=splitSlots(d,i,date);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. Indica otra fecha para '+d.members[i].pet+'.';break;}
     d.requests[i]={date,hour:''};next('splitHour');reply='Horarios para '+d.members[i].pet+' · '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;
    }
    case 'splitHour':{
     const i=d.scheduleIndex,p=d.requests[i],hour=booking.hourAnswer(text);
     if(!splitSlots(d,i,p.date).includes(hour)){reply='Ese horario no está disponible o es ambiguo. '+prompt.hour;break;}
     p.hour=hour;d.scheduleIndex=i+1;reply=nextSplit();break;
    }
    case 'date':{
     const date=dates(text),slots=available(date,bookingMinutes(d),'',false,jid);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. '+dateOptions(d);break;}
     d.date=date;next('hour');reply='Disponibilidad '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;}
    case 'hour':{
     const hour=booking.hourAnswer(text);if(!available(d.date,bookingMinutes(d),'',false,jid).includes(hour)){reply='Ese horario no está disponible o falta indicar a. m. / p. m. '+prompt.hour;break;}
     d.hour=hour;next('confirm');reply=bookingSummary(d);break;}
    case 'confirm':
     if(bookingConsent(body)&&(!d.offerAt||!currentConfirmation(m,d.offerAt,d.offerId))){reply=bookingSummary(d);break;}
     if(bookingConsent(body)){try{const rows=create(d,jid);reply='Solicitud '+rows.map(a=>appointmentCode(a)).join(', ')+' recibida. Reservamos provisionalmente el turno; la peluquería revisará tu foto y enviará una cotización. Aún no es una cita confirmada.';}catch{if(d.separate){d.scheduleIndex=0;reply='Algún horario cambió. '+nextSplit();}else{next('date');reply='Ese turno ya no está disponible. '+dateOptions(d);}}}
     else if(['no','no gracias','cambiar horario','otra hora'].includes(natural)){if(d.separate){d.scheduleIndex=0;d.requests=d.members.map(()=>({date:'',hour:''}));reply=nextSplit();}else{next('date');reply=dateOptions(d);}}else reply=prompt.confirm;break;
    default:write(()=>{delete db.drafts[jid];});reply='Escribe AGENDAR para volver a comenzar.';
   }
  }
  await send(sock,jid,prefix+reply);return true;
  }finally{router.finish();}
 }
 function handle(m,sock,body){const task=chain.then(()=>handleInner(m,sock,body));chain=task.catch(()=>{diagnostic('tool_error');diagnostic('unanswered');});return task;}
 async function tick(sock,getSocket=()=>sock){
  if(busyTick||!sock)return;busyTick=true;
  try{
   expire();const at=now(),day=today(at);
   for(const o of Object.values(db.staffOutbox)){if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}if(o.state!=='queued')continue;if(!getSocket())break;write(()=>{o.state='sending';});try{await send(sock,o.jid,o.text);write(()=>{o.state='sent';o.sentAt=now();});}catch{write(()=>{o.state='uncertain';});}break;}
   if(!db.settings.enabled)return;
   // Schedule at configured local time one calendar day before. Do not send after start/cancellation.
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.date===shift(day,1)&&at>=instant(day,db.settings.reminder)&&a.start>at&&!db.outbox[a.id+':reminder']){
    write(()=>queue(a,'reminder','🐾 Recordatorio TARS Pet: mañana '+a.date+' a las '+clock(a.start)+' tienes la cita '+a.id+' de '+a.pet+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.start>at&&a.start-at<=120*MIN&&!db.outbox[a.id+':reminder2h']){
    write(()=>queue(a,'reminder2h','🐾 Recordatorio TARS Pet: tu cita '+a.id+' de '+a.pet+' es hoy a las '+clock(a.start)+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const o of Object.values(db.outbox)){
    if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}
    if(o.state!=='queued')continue;
    const a=db.appointments[o.appointment];
    if(!a||(o.type.startsWith('rebook-proposal:')&&(a.status!=='confirmed'||!a.rebookProposal||o.type!=='rebook-proposal:'+a.rebookProposal.id||a.rebookProposal.expiresAt<=at))||(o.type.startsWith('reschedule:')&&(a.status!=='confirmed'||o.type!=='reschedule:'+a.reschedules?.length))||(o.type==='quote'&&(a.status!=='quoted'||a.start<=at))||(o.type==='reminder'&&(a.status!=='confirmed'||a.date!==shift(day,1)))||(o.type==='reminder2h'&&(a.status!=='confirmed'||a.start<=at))){write(()=>{o.state='skipped';});continue;}
    if(!jidRE.test(o.jid||'')){write(()=>{o.state='skipped';});continue;}
    if(!getSocket())break;
    write(()=>{o.state='sending';});
    try{await send(sock,o.jid,o.body);write(()=>{o.state='sent';o.sentAt=now();});}
    catch{write(()=>{o.state='uncertain';});}
    break;
   }
  }finally{busyTick=false;}
 }
 return {handle,tick,admin,list,available,settings:()=>structuredClone(db.settings)};
}
module.exports={createPet,today,shift,instant,defaults,petReceipt};
+a.price+' COP. Valor estimado, sujeto a valoración presencial. ¿Confirmas aceptar esta cotización?');
   }
   if(tool==='review_cancel'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    if(!Array.isArray(args.ids)||!args.ids.length||args.ids.length>6||new Set(args.ids).size!==args.ids.length)return reject('Identifica las citas');
    const rows=args.ids.map(id=>db.appointments[id]);
    if(rows.some(a=>!a||a.jid!==jid||!['review','quoted','confirmed'].includes(a.status)||a.start<=now()))return reject('Cita no cancelable o no autorizada');
    return propose('cancel',{rows:rows.map(a=>({id:a.id,start:a.start,status:a.status}))},'¿Confirmas cancelar estas citas?\n'+rows.map(appointmentDetails).join('\n'));
   }
   if(tool==='review_rebook'){
    if(exactConsent&&session().pending?.offerId)return reject('La propuesta ya fue revisada y el cliente confirmó. Usa confirm.');
    const a=db.appointments[args.id];if(!a||a.jid!==jid||a.status!=='confirmed'||a.start<=now()||!rebookSlots(a,args.date).includes(args.hour))return reject('Cita o horario no disponible');
    return propose('rebook',{id:a.id,start:a.start,date:args.date,hour:args.hour},'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+args.date+' a las '+args.hour+'?');
   }
   if(tool==='confirm'){
    const pending=session().pending;
    if(!exactConsent||!pending?.offerId||now()-pending.at>10*MIN||!currentConfirmation(m,pending.at,pending.offerId))return reject('Se necesita confirmación explícita de la propuesta vigente');
    if(pending.kind==='booking'){
     const d=structuredClone(db.drafts[jid]);if(!d||JSON.stringify(d)!==pending.data.snapshot)return reject('La solicitud cambió; vuelve a revisarla');
     for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}
     const rows=create(d,jid);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Solicitud recibida: '+rows.map(appointmentCode).join(', ')+'. Pendiente de valoración y cotización; aún no es una cita confirmada.'};
    }
    if(pending.kind==='cancel'){
     const rows=pending.data.rows.map(x=>({expected:x,a:db.appointments[x.id]}));
     if(rows.some(({a,expected})=>!a||a.jid!==jid||a.start!==expected.start||a.status!==expected.status||a.start<=now()))return reject('La cita cambió; revisa de nuevo');
     write(()=>{for(const {a} of rows)cancel(a);delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Citas canceladas: '+rows.map(({a})=>appointmentDetails(a)).join('\n')};
    }
    if(pending.kind==='rebook'){
     const p=pending.data,a=db.appointments[p.id];if(!a||a.jid!==jid)return reject('Cita no autorizada');
     reschedule(a,p.date,p.hour,p.start,false);write(()=>{delete db.autonomousSessions[jid].pending;});
     return {ok:true,terminal:true,verifiedText:'Cita reagendada: '+appointmentDetails(a)};
    }
    return reject('Operación no autorizada');
   }
   if(tool==='discard_draft'){
    if(!/^(?:quiero |deseo |necesito )?(?:cancelar|cancela|cerrar|descartar|salir|abandonar)(?: (?:la|mi|esta|solicitud|proceso|borrador))*$/i.test(manage.norm(text)))return reject('Confirma si quieres cerrar únicamente la solicitud');
    write(()=>{delete db.drafts[jid];const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
    return {ok:true,terminal:true,verifiedText:'Solicitud incompleta cerrada. Tus citas registradas no cambian.'};
   }
   if(tool==='handoff'){write(()=>{const x=db.inbox[jid];if(x){x.manual=true;x.needsAttention=true;x.attentionReason='Solicitud de atención humana';}});return {ok:true,terminal:true,verifiedText:'Un encargado te atenderá personalmente.'};}
   return reject('Herramienta no autorizada');
  };
  if(/^(?:no|no gracias|no confirmo|no quiero confirmar)$/i.test(manage.norm(text)))write(()=>{const s=db.autonomousSessions[jid]??={history:[]};delete s.pending;});
  const offeredTools=exactConsent&&session().pending?.offerId?{confirm:tools.confirm}:tools;
  const result=await runAgent({intelligence,kind:'pet',scope:jid,message:media.imageMessage?'[El cliente adjuntó una foto en este mensaje] '+text:text,history:session().history||[],state,tools:offeredTools,execute});
  // Synthetic laboratory: expose tool outcomes, not provider credentials.
  console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error,missing})=>({tool,ok,error,missing}))}));
  const sent=await send(sock,jid,result.text);
  write(()=>{const s=db.autonomousSessions[jid]??={history:[]};s.history=[...(s.history||[]),{role:'user',text:text||'[imagen]'}, {role:'assistant',text:result.text}].slice(-24);if(s.pending&&!s.pending.offerId&&result.results.some(r=>r.ok&&r.verifiedText&&r.terminal))s.pending.offerId=sent?.key?.id||null;});
  return true;
 }

 async function handleInner(m,sock,body,classified=false,prefix='',agentExecution=''){
  const jid=m.key?.remoteJid;if(m.key?.fromMe||!jidRE.test(jid||''))return false;
  const received=Number(m.messageTimestamp);
  if(!classified&&received>0&&(now()/1000-received>600||received-now()/1000>120))return true;
  expire();
  const text=clean(body,500),upper=text.toUpperCase(),natural=manage.norm(text),mid=m.key.id?jid+'|'+m.key.id:'';
  if(!classified&&mid&&db.seen[mid])return true;
  // Mark before sending: duplicate delivery cannot create duplicate appointments.
  if(!classified)write(()=>{if(mid){db.seen[mid]=now();const keys=Object.keys(db.seen);for(const k of keys.slice(0,Math.max(0,keys.length-2000)))delete db.seen[k];}logMessage(jid,'in',text||((m.message?.ephemeralMessage?.message||m.message||{}).audioMessage?'[Nota de voz: revisar en WhatsApp]':'[Adjunto]'));});
  if(!db.settings.enabled||db.inbox[jid]?.manual){if(!classified)diagnostic(db.inbox[jid]?.manual?'manual':'disabled');return true;}
  const media=m.message?.ephemeralMessage?.message||m.message||{};
  if(!classified&&autonomousLab)return autonomousHandle(m,sock,body,jid,media);
  if(!classified&&(commercialSpeech(body)!=='statement'||db.cancelChoices[jid]&&negativeConfirmation.test(natural))&&await cancellation(sock,jid,String(body||''),m))return true;
  if(!classified&&!testMode&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){diagnostic('disabled');await send(sock,jid,UNAVAILABLE);return true;}
  if(!classified&&!testMode&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function')return agentHandle(m,sock,body,jid,media);
  const router=createTurnRouter(intelligence,'pet',{scope:jid,stage:draft(jid)?.stage||'idle',media:mediaKind(media),test:testMode||classified});
  let appliedPlan=null;
  const aiPlan=async(raw=body,options={})=>{const plan=await router.ask(raw,options);if(plan&&!appliedPlan){sock=conversationSocket(sock,[jid],plan);appliedPlan=plan;}return plan;};
  try{
  if(!agentExecution&&await cancellation(sock,jid,String(body||''),m))return true;
  if(media.audioMessage){await handoff(sock,jid,'Nota de voz pendiente de revisar en WhatsApp');return true;}
  // Explicit conversation controls take priority over any data-entry state.
  // Closing a draft never cancels a confirmed appointment, and vice versa.
  const controlText=natural.replace(/[¿?¡!.,]/g,'').trim();
  const current=draft(jid);
  const restart=/^(?:quiero |quisiera |necesito |puedo )?(?:agendar|reservar|empezar|comenzar|reiniciar|volver a agendar|volver a empezar|volver a comenzar)(?: (?:una cita|la cita|la solicitud|una reserva|la reserva|nuevamente|de nuevo|desde cero|otra vez|todo|por favor|porfa)){1,6}$/.test(controlText)&&/\b(?:desde cero|de nuevo|nuevamente|otra vez|reiniciar)\b/.test(controlText)||/^(?:reiniciar|empezar de cero|nueva cita|nueva reserva)$/.test(controlText);
  const stop=/^(?:quiero |quisiera |necesito |deseo |por favor )?(?:cancelar|cancela|anular|anula|cerrar|abandonar)(?: (?:mi|la|esta|el|una|solicitud|reserva|cita|proceso|todo|por favor|porfa)){0,8}$/.test(controlText)||/^(?:salir|no quiero continuar|ya no quiero agendar|no deseo continuar|no quiero la cita)$/.test(controlText);
  const scheduled=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
  const closeDraft=()=>write(()=>{delete db.drafts[jid];delete db.rescheduleDrafts[jid];});
  if(current&&restart){closeDraft();return handleInner(m,sock,'AGENDAR',true,'Listo, cerré la solicitud incompleta anterior. Tus citas registradas no cambian.\n',agentExecution);}
  if((current||db.rescheduleDrafts[jid])&&stop){
   const rows=scheduled();
   if(rows.length&&/\b(?:cita|reserva)\b/.test(controlText)&&!/\b(?:solicitud|proceso)\b/.test(controlText)){
    await send(sock,jid,'Tienes una solicitud en curso y citas registradas. Para cerrar solo la solicitud escribe SALIR. Para cancelar una cita registrada, indica su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'));return true;
   }
   closeDraft();await send(sock,jid,'Listo, cerré tu solicitud en curso. No se canceló ninguna cita registrada. Puedes escribir AGENDAR cuando quieras comenzar de nuevo.');return true;
  }
  if(!current&&!db.rescheduleDrafts[jid]&&stop&&controlText!=='salir'){
   const rows=scheduled();await send(sock,jid,rows.length?'¿Cuál cita deseas cancelar? Escribe el código indicado:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'):'No tienes citas activas ni solicitudes pendientes. Puedes iniciar una nueva cuando quieras.');return true;
  }
  if(current&&/^(?:hola(?: buenas(?: tardes| noches)?| buenos dias)?|buenos dias|buen dia|buenas tardes|buenas noches|buenas|holi|que mas)$/.test(controlText)){
   await send(sock,jid,'¡Hola! 🐾 Tienes una solicitud de cita en curso. Puedes continuar, hacerme una pregunta, escribir SALIR para cerrarla o REINICIAR para comenzar desde cero.');return true;
  }
  if(current&&/^(?:gracias|muchas gracias|mil gracias|perfecto gracias)$/.test(controlText)){await send(sock,jid,'¡Con gusto! 🐾 Tu solicitud sigue abierta.');return true;}
  // Read-only questions must not overwrite an active appointment draft.
  const questionLike=typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|me puedes|me podrias)\b/.test(natural));
  const info=db.botInfo,priceQuestion=/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural);
  const priceService=db.settings.services.filter(x=>natural.includes(manage.norm(x.name))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(priceQuestion&&!/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural)&&(!draft(jid)||questionLike||!['intake','observations'].includes(draft(jid).stage))){
   const candidates=info.ranges.filter(x=>(!priceService||x.service===priceService.name)&&(' '+natural+' ').includes(' '+manage.norm(x.breed)+' '));
   const best=candidates.reduce((n,x)=>Math.max(n,manage.norm(x.breed).length),0),ranges=candidates.filter(x=>manage.norm(x.breed).length===best).slice(0,4);
   const money=n=>'$ '+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
   await send(sock,jid,'El valor depende del tamaño y la condición del pelo de tu mascota. '+(ranges.length?'Para '+ranges.map(x=>x.breed+' · '+x.service+': '+money(x.min)+' a '+money(x.max)+' COP').join('\n')+'. ':'')+'Te invitamos a AGENDAR una cita para conocer el valor real tras la valoración.');return true;
  }
  if(/\b(asesor|encargad[oa]|persona real|atencion personalizada|hablar con alguien)\b/.test(natural)){await handoff(sock,jid,'Cliente solicita atención humana');return true;}
  let answer=null;
  if(/\b(donde estan|donde quedan|donde quedan ubicados|donde se ubican|ubicacion|direccion|ubicados|ubicadas|donde queda)\b/.test(natural)&&(!['intake','observations'].includes(draft(jid)?.stage)||questionLike)){if(info.address&&info.maps)answer=info.address+'\n'+info.maps;else{await handoff(sock,jid,'Consulta de ubicación sin configurar');return true;}}
  else if(/\b(incluye|incluido|incluyen)\b/.test(natural)&&/\b(bano|banito)\b/.test(natural)){if(info.bath)answer=info.bath;else{await handoff(sock,jid,'Consulta sobre baño');return true;}}
  else if(/\b(demora|demoran|tarda|tardan|duracion|cuanto tiempo)\b/.test(natural))answer='El servicio suele tardar entre 1 y 2 horas, según el comportamiento y las condiciones de la mascota. Te avisaremos en cuanto esté lista.';
  else if(/\b(productos|champu|shampoo)\b/.test(natural)&&/\b(utilizan|usan|utiliza|usan|aplican)\b/.test(natural)){if(info.products)answer=info.products;else{await handoff(sock,jid,'Consulta sobre productos utilizados');return true;}}
  else if(/\b(puedo comprar|ustedes venden|ustedes manejan|venden|comprar)\b/.test(natural)){
   const products=Object.values(db.products||{}).filter(p=>p.active!==false&&p.stock>0).slice(0,30);
   answer=products.length?'Nuestro catálogo disponible:\n'+products.map(p=>p.name+' · $ '+String(p.price).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' COP').join('\n')+'\nUn encargado puede ayudarte a comprar.':null;
   if(!answer){await handoff(sock,jid,'Consulta de compra sin catálogo disponible');return true;}
  }else if((!draft(jid)||questionLike)&&/\b(list[oa]|recoger|como esta|como va)\b/.test(natural)&&/\b(perr[oa]|gat[oa]|mascota|peludit[oa])\b/.test(natural)){
   const latest=Object.values(db.appointments).filter(a=>a.jid===jid).sort((a,b)=>(b.updated??0)-(a.updated??0));
   const byPet=new Map();for(const a of latest)if(!byPet.has(a.petUid||a.pet))byPet.set(a.petUid||a.pet,a);
   const relevant=[...byPet.values()].filter(a=>['in_service','completed','delivered','confirmed'].includes(a.status));
   if(relevant.length)answer=relevant.map(a=>a.pet+': '+(statusLabel[a.status]||a.status)+(a.status==='in_service'?'. Está siendo atendida con cuidado; te avisaremos cuando termine.':a.status==='completed'?'. Ya puedes recogerla.':'')).join('\n');
   else{await handoff(sock,jid,'Consulta de estado de mascota sin servicio identificable');return true;}
  }
  if(answer!==null){await send(sock,jid,answer);return true;}
  if(!draft(jid)&&/^(gracias|muchas gracias|mil gracias|perfecto|ok|vale|entendido)$/.test(natural)){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
  let reply='';
  const plain=(!classified||agentExecution==='BOOK')&&!db.rescheduleDrafts[jid]&&!Object.keys(media).some(k=>/^(image|audio|video|document|location|contact|sticker)/.test(k));
  let naturalBooking=plain?booking.parseBooking(body,today(now()),agentExecution==='BOOK'):null,attemptedProjection=false;
  if(plain&&!classified&&!naturalBooking&&!draft(jid)){
   const projected=booking.intentProjection(body,today(now()));
   if(projected){attemptedProjection=true;const intent=(await aiPlan(projected))?.intent;if(intent==='BOOK')naturalBooking=booking.parseBooking(body,today(now()),true);}
  }
  if(plain&&natural==='nueva solicitud'&&draft(jid)?.pendingPlan){
   naturalBooking=draft(jid).pendingPlan;write(()=>{delete db.drafts[jid];});
  }
  if(naturalBooking&&draft(jid)&&draft(jid).stage!=='count'&&naturalBooking.count&&(naturalBooking.date||naturalBooking.requests?.some(x=>x.date||x.hour))){
   write(()=>{draft(jid).pendingPlan=naturalBooking;draft(jid).updated=now();});
   await send(sock,jid,'Tienes una solicitud en curso. Para iniciar la nueva solicitud con esos horarios, escribe NUEVA SOLICITUD. Si prefieres conservar la anterior, continúa enviando los datos que te pedí.');return true;
  }
  if(naturalBooking&&(!draft(jid)||draft(jid).stage==='count')){
   if(naturalBooking.unsupported){await send(sock,jid,'Puedo gestionar hasta 6 mascotas por solicitud. Indica una cantidad del 1 al 6 o escribe ENCARGADO.');return true;}
   const p=naturalBooking;
   if(p.count){
    const pre=p.separate?p.requests:p.date&&p.hour?[{date:p.date,hour:p.hour}]:[];
    const hints=pre.map((x,i)=>x.date&&x.hour?'Mascota '+(p.separate?i+1:'(s)')+' · '+x.date+' '+x.hour+' · '+(available(x.date,p.separate?90:p.count*90).includes(x.hour)?'cupo preliminar':'horario no disponible; buscaremos otro'):'').filter(Boolean);
    write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
    const intro='Entiendo que deseas solicitar servicio para '+p.count+' mascota(s).'+(hints.length?'\n'+hints.join('\n'):'')+'\nAún no hay reserva; validaremos la duración y disponibilidad al terminar los datos.\n';
    return handleInner(m,sock,String(p.count),true,intro,agentExecution?'DATA':'');
   }
   write(()=>{db.drafts[jid]={stage:'count',updated:now(),plan:p};});
   await send(sock,jid,'Entiendo que deseas una cita'+(p.date?' para '+p.date:'')+(p.hour?' a las '+p.hour:'')+(agentExecution?' . ¿Para cuántas mascotas? Puedes contarme el nombre y la raza en el mismo mensaje.':'. ¿Para cuántas mascotas? Responde del 1 al 6.'));return true;
  }
  const proposalReply=upper.replace(/^CAMBIAR FECHA\b/,'CAMBIAR CAMBIO').match(/^(ACEPTAR|RECHAZAR|CAMBIAR)\s+CAMBIO(?:\s+([A-F0-9]{8}))?$/);
   if(proposalReply){
    const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.rebookProposal&&a.rebookProposal.expiresAt>now()&&(!proposalReply[2]||a.rebookProposal.id===proposalReply[2]));
    if(candidates.length!==1){await send(sock,jid,candidates.length?'Indica el código de la propuesta que deseas responder.':'No hay una propuesta de cambio vigente. Escribe MIS CITAS o REAGENDAR.');return true;}
    const a=candidates[0],p=a.rebookProposal;
    if(proposalReply[1]==='ACEPTAR'){
     try{reschedule(a,p.date,p.hour,p.fromStart,false,p.reason,'staff-proposal');reply='¡Listo! Cita reagendada: '+a.pet+' · '+a.date+' '+clock(a.start)+'.';}
     catch{reply='El nuevo horario ya no está disponible. Tu cita original se conserva; escribe REAGENDAR para elegir otra fecha.';}
    }else{
     write(()=>{delete a.rebookProposal;a.updated=now();if(proposalReply[1]==='CAMBIAR')db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});
     reply=proposalReply[1]==='CAMBIAR'?'Elige otra fecha para '+a.pet+'. Tu cita original sigue vigente.\n'+dateOptions({service:{minutes:a.minutes}},a.id):'Entendido. Conservamos tu cita original: '+a.date+' '+clock(a.start)+'. Si prefieres otro día, escribe REAGENDAR.';
    }
    await send(sock,jid,reply);return true;
   }
   const rebook=upper.match(/^REAGENDAR(?:\s+(PET-[A-F0-9]{8}))?$/);
  const eligible=()=>Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='confirmed'&&a.start>now()).sort((a,b)=>a.start-b.start);
  if(rebook){
   const rows=eligible(),a=rebook[1]?rows.find(x=>x.id===rebook[1]):rows.length===1?rows[0]:null;
   if(a?.groupId){await handoff(sock,jid,'Reagendar reserva de varias mascotas');return true;}
   if(a){write(()=>{db.rescheduleDrafts[jid]={id:a.id,start:a.start,stage:'date',at:now()};});reply='Vamos a reagendar a '+a.pet+'. Tu cita anterior se mantiene hasta confirmar el nuevo horario.\n'+dateOptions({service:{minutes:a.minutes}},a.id);}
   else reply=rows.length?'¿Cuál cita deseas reagendar?\n'+rows.map(x=>x.pet+' · '+x.date+' '+clock(x.start)+'\nREAGENDAR '+x.id).join('\n'):'No tienes citas confirmadas futuras para reagendar.';
   await send(sock,jid,reply);return true;
  }
  const rd=db.rescheduleDrafts[jid];
  if(rd&&(now()-rd.at>=DAY||upper==='AGENDAR'))write(()=>{delete db.rescheduleDrafts[jid];});
  if(rd&&db.rescheduleDrafts[jid]&&!/^(AGENDAR|MIS CITAS|ACEPTAR|CANCELAR)(?:\s|$)/.test(upper)){
   const a=eligible().find(x=>x.id===rd.id&&x.start===rd.start);
   if(!a||upper==='SALIR'){write(()=>{delete db.rescheduleDrafts[jid];});reply='Reprogramación cerrada. No se cambió tu reserva desde este asistente.';}
   else if(agentExecution==='DATA'&&/\b(?:mejor|cambia|prefiero|corregir)\b/.test(natural)){
    const date=booking.dateAnswer(body,today(now()))||rd.date,hour=booking.hourAnswer(body);
    const slots=rebookSlots(a,date);
    write(()=>{delete rd.offerAt;delete rd.offerId;rd.date=date;rd.hour=slots.includes(hour)?hour:'';rd.stage=rd.hour?'confirm':slots.length?'hour':'date';rd.at=now();});
    reply=rd.hour?'Cita actual: '+appointmentDetails(a)+'\n¿Confirmas el cambio al '+date+' a las '+hour+'? Responde sí o no.':
     slots.length?'Horarios disponibles '+date+': '+slots.join(' · ')+'\n'+prompt.hour:'No hay horarios disponibles. Elige otra fecha.';
   }
   else if(rd.stage==='date'){const date=dates(text),slots=rebookSlots(a,date);if(!slots.length)reply='No hay horarios disponibles. Elige otra fecha.';else{write(()=>{rd.date=date;rd.stage='hour';rd.at=now();});reply='Horarios disponibles '+date+':\n'+slots.join(' · ')+'\n¿Cuál prefieres?';}}
   else if(rd.stage==='hour'){const hour=manage.hourInput(text);if(!rebookSlots(a,rd.date).includes(hour))reply='Horario no disponible. Elige otro o escribe SALIR.';else{write(()=>{rd.hour=hour;rd.stage='confirm';rd.at=now();delete rd.offerAt;delete rd.offerId;});reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+hour+'? Responde SI o NO.';}}
   else if(bookingConsent(body)&&(!rd.offerAt||!currentConfirmation(m,rd.offerAt,rd.offerId))){
    reply='¿Confirmas el cambio de '+a.pet+' al '+rd.date+' a las '+rd.hour+'? Responde sí o no.';
   }
   else if(bookingConsent(body)){try{reschedule(a,rd.date,rd.hour,rd.start,false);write(()=>{delete db.rescheduleDrafts[jid];});reply='¡Listo! Cita reagendada para '+a.pet+' · '+a.date+' '+clock(a.start)+'. Código: '+appointmentCode(a)+'.';}catch{write(()=>{rd.stage='date';rd.at=now();});reply='El horario cambió. Tu reserva anterior sigue vigente; elige otra fecha.';}}
   else if(natural==='no'){write(()=>{rd.stage='date';rd.at=now();});reply='Elige otra fecha. Tu reserva anterior sigue vigente.';}else reply='Responde SI para confirmar, NO para elegir otro día o SALIR.';
   await send(sock,jid,reply);return true;
  }
  let command=upper.match(/^(ACEPTAR)\s+(PET-[A-F0-9]{8})$/);
  const numbered=natural.match(/^aceptar\s+(\d+)$/);
  if(!command&&numbered){const choice=db.acceptChoices[jid],id=choice?.ids[Number(numbered[1])-1];if(choice&&now()-choice.at<DAY&&id)command=['','ACEPTAR',id];else{await send(sock,jid,'Escribe ACEPTAR para ver tus propuestas disponibles.');return true;}}
  if(!command&&/^(aceptar|acepto|acepto la cotizacion|confirmo la cita|si acepto|dale confirmo|de una confirmo)$/.test(natural)){
   const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.status==='quoted'&&a.start>now()).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   if(candidates.length===1)command=['','ACEPTAR',candidates[0].id];
   else if(candidates.length>1){write(()=>{db.acceptChoices[jid]={ids:candidates.map(a=>a.id),at:now()};});await send(sock,jid,'Tienes varias propuestas. ¿Cuál deseas aceptar?\n'+candidates.map((a,i)=>(i+1)+'. '+a.pet+' · '+a.date+' '+clock(a.start)+' · '+a.service+' · $'+a.price).join('\n')+'\nResponde ACEPTAR 1, ACEPTAR 2, etc.');return true;}
   else{await send(sock,jid,'No tienes propuestas pendientes de aceptar. Escribe MIS CITAS para consultar tus reservas.');return true;}
  }
  if(!command&&!draft(jid)){
   const intent=/^(quiero cancelar mi cita|cancela mi cita|necesito cancelar la cita|no puedo asistir cancela mi cita)$/.test(natural)?'CANCELAR':null;
   if(intent){const candidates=Object.values(db.appointments).filter(a=>a.jid===jid&&a.start>now()&&(intent==='ACEPTAR'?a.status==='quoted':['review','quoted','confirmed'].includes(a.status)));
    if(intent==='ACEPTAR'&&candidates.length===1)command=['',intent,candidates[0].id];
    else {reply=candidates.length?candidates.map(a=>a.pet+' · '+a.date+' '+clock(a.start)+' · '+intent+' '+a.id).join('\n'):'No tienes citas que coincidan.';
     await send(sock,jid,reply);return true;}
   }
  }
  if(command){
   const a=db.appointments[command[2]];
   if(!a||a.jid!==jid)reply='No encontré esa cita para tu cuenta.';
   else if(a.status==='confirmed')reply='Tu cita '+a.id+' ya está confirmada.';
   else if(a.status!=='quoted'||a.start<=now())reply='La cotización no está disponible. Contacta a la peluquería.';
   else if(!a.groupId&&!available(a.date,a.minutes,a.id,true).includes(clock(a.start)))reply='El turno ya no está disponible. Contacta a la peluquería.';
   else {acceptQuote(a,jid);reply='¡Listo! Cita confirmada 🐾\n'+a.pet+' · '+a.date+' '+clock(a.start)+'\nCódigo: '+appointmentCode(a)+'\nValor estimado: $'+a.price+' COP, sujeto a valoración presencial. Te informaremos de cualquier cambio antes del servicio.\nPara otra cita escribe AGENDAR; para cambiarla, REAGENDAR; para consultar o cancelar, MIS CITAS.\n'+messages().closing;}
  }else if(upper==='MIS CITAS'||upper==='CANCELAR'||/^(mis citas|cuando es mi cita|a que hora es mi cita|tengo cita|ver mi cita|no puedo ir)$/.test(natural)){
   const rows=Object.values(db.appointments).filter(a=>a.jid===jid&&active(a)).sort((a,b)=>a.start-b.start);
   reply=rows.length?rows.map(a=>appointmentCode(a)+' · '+a.pet+' · '+a.date+' '+clock(a.start)+'–'+clock(a.end)+' · '+statusLabel[a.status]+(a.status==='quoted'?'\n$'+a.price+' COP · ACEPTAR '+a.id:'')+'\nCANCELAR '+a.id).join('\n\n'):'No tienes citas activas.';
  }else if(upper==='SALIR'){
   write(()=>{delete db.drafts[jid];});reply='Solicitud cerrada. Escribe AGENDAR cuando quieras comenzar.\n'+messages().closing;
  }else if(!draft(jid)&&/\b(cuanto|precio|precios|valor|vale|cuesta|costaria)\b/.test(natural)){
   const i=manage.serviceIndex(text,db.settings.services),svc=db.settings.services[i],entries=svc?db.priceCatalog.filter(x=>x.service===svc.name):[];
   reply=(svc?'Para '+svc.name.toLowerCase()+':\n':'')+(entries.length?entries.slice(0,12).map(x=>x.breed+' precio de referencia '+x.price+' COP').join('\n')+'\n':'')+'El precio final depende del tamaño, estado del pelo y valoración. Si quieres sacar una cita, dime AGENDAR o que necesitas un turno.';
  }else if((m.message?.ephemeralMessage?.message||m.message||{}).imageMessage&&draft(jid)?.stage!=='photo'){
   // Media re-delivery with a different WhatsApp message ID must not advance a later step.
   return true;
  }else if(upper==='AGENDAR'||!draft(jid)){
   if(upper==='AGENDAR'||/^(hola(?: buenas(?: tardes| noches)?| buenos dias)?|buen[oa]s|buenos dias|buen dia|que mas|holi|buenas tardes|buenas noches)$/.test(natural)||/^(?:puedo|podria|me puedes|me podrias|quiero|quisiera|necesito) (?:agendar|reservar|sacar|programar|solicitar)(?: una? (?:cita|turno))?(?: por favor)?$/.test(natural)||/^(?:tienen|hay) (?:citas|turnos|cupos)(?: disponibles)?$/.test(natural)||(!questionLike&&!/\b(no quiero|no necesito|no puedo|cancelar|reagendar|reprogramar|anular)\b/.test(natural)&&/\b(cita|agendar|turno|banar|banito|bano|peluquear|motilar)\b/.test(natural))){
    write(()=>{db.drafts[jid]={stage:'count',updated:now()};});reply=messages().welcome+'\n¿Para cuántas mascotas deseas solicitar servicio? Responde del 1 al 6. Escribe SALIR si quieres parar.\nDespués te indicaré cómo enviarnos los datos (Copia y pega el formato cuando aparezca).';
   }else {
    const plan=!classified?await aiPlan():null;
    const canonical={BOOK:'AGENDAR',LOCATION:'Dónde están ubicados',BATH:'Qué incluye el baño',DURATION:'Cuánto demora el servicio',PRODUCTS:'Qué productos utilizan',CATALOG:'Ustedes venden productos',STATUS:'Cómo está mi mascota'}[plan?.intent];
    if(canonical&&!db.inbox[jid]?.manual)return handleInner(m,sock,canonical,true);
    if(plan?.intent==='CANCEL'||plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
    if(plan?.intent==='RESTART')return handleInner(m,sock,'AGENDAR',true);
    if(plan?.intent==='THANKS'){await send(sock,jid,'¡Con mucho gusto! 🐾');return true;}
    if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
    router.clarify();
    if(intelligence.enabled?.()&&!testMode){await send(sock,jid,'¿Quieres solicitar una cita, consultar nuestros servicios, conocer precios de referencia o revisar el estado de tu mascota? Si necesitas ayuda personalizada, escribe ENCARGADO. 🐾');return true;}
    await handoff(sock,jid,'Mensaje no reconocido');return true;}
   }else{
    // Do not save an unresolved question as customer data.
    const stage=draft(jid).stage;
    const expectedQuestion=(['date','splitDate'].includes(stage)&&!!dates(text))||(['hour','splitHour'].includes(stage)&&!!booking.hourAnswer(text))||(['service','returnService'].includes(stage)&&!!serviceAt(manage.serviceIndex(text,db.settings.services)));
    // The form is a local handler only when its input is actually a form.
    // Free-form messages, even without a question mark, need arbitration.
    const hasFormFields=/(?:^|\n)\s*\**\s*(?:nombre del cliente|nombre completo|cliente|tel[eé]fono|celular|nombre de la mascota|mascota|raza|especie(?: \(perro\/gato\))?|tama[nñ]o|servicio)\s*\**\s*:/i.test(String(body||''));
    const ordinaryForm=stage==='intake'&&hasFormFields;
    const strictService=['service','returnService'].includes(stage)&&(/^\d+$/.test(text)||db.settings.services.some(x=>manage.norm(x.name)===natural));
    const invalidInput=mediaKind(media)==='text'&&(
     stage==='intake'&&!ordinaryForm||
     stage==='count'&&!/^(?:[1-6]|un|una|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)&&!hasFormFields||
     ['returnPet','petChoice'].includes(stage)&&!/^\d+$/.test(text)||
     ['returnService','service'].includes(stage)&&!strictService&&!/^(?:nueva mascota|otra mascota|registrar otra mascota|bano|banito|banar|bano y corte|corte de unas)$/.test(natural)||
     stage==='photo'||
     ['date','splitDate'].includes(stage)&&!dates(text)||
     ['hour','splitHour'].includes(stage)&&!booking.hourAnswer(text)||
     ['owner','pet','breed','size','phone','observations'].includes(stage)&&/^(?:quiero|quisiera|necesito|puedo|podria|me puedes|me podrias|no quiero|no necesito|ayuda|consultar|saber|como|donde|cuando|que|cual|cuanto)\b/.test(natural)||
     stage==='confirm'&&!/^(?:si|si porfa|si por favor|dale|listo|de una|confirmo|hagale|esta bien|perfecto|no|no gracias|cambiar horario|otra hora)$/.test(natural)
    );
    if(!classified&&((questionLike&&!expectedQuestion)||invalidInput)){
     const plan=await aiPlan(body,{control:true});
     const queries={LOCATION:'¿Dónde están ubicados?',BATH:'¿Qué incluye el baño?',DURATION:'¿Cuánto demora el servicio?',PRODUCTS:'¿Qué productos utilizan?',CATALOG:'¿Ustedes venden productos?',STATUS:'¿Cómo está mi mascota?'};
     if(queries[plan?.intent])return handleInner(m,sock,queries[plan.intent],true);
     if(plan?.intent==='HUMAN'){await handoff(sock,jid,'Solicitud de atención humana');return true;}
     if(plan?.intent==='GREETING'||plan?.intent==='THANKS'){await send(sock,jid,'Tu solicitud sigue abierta. Puedes continuar, consultar algo o escribir SALIR para cerrarla.');return true;}
     if(plan?.intent==='APPOINTMENTS')return handleInner(m,sock,'MIS CITAS',true);
     if(plan?.intent==='CANCEL'){const rows=scheduled();await send(sock,jid,'Puedo ayudarte a cancelar. Para cerrar la solicitud incompleta escribe SALIR.'+(rows.length?' Para cancelar una cita registrada, elige su código:\n'+rows.map(a=>a.pet+' · '+a.date+' · CANCELAR '+a.id).join('\n'): ' No tienes citas registradas activas.'));return true;}
     if(plan?.intent==='RESTART'){await send(sock,jid,'¿Deseas descartar la solicitud actual y empezar otra? Escribe REINICIAR para confirmarlo. Las citas registradas no se modificarán.');return true;}
     if(plan?.intent==='BOOK'){await send(sock,jid,'Tienes una solicitud de cita en curso. ¿Quieres continuar con ella o comenzar otra desde cero? Escribe REINICIAR para comenzar de nuevo.');return true;}
     router.clarify();await send(sock,jid,'No quiero confundir tu mensaje con los datos de tu cita. ¿Qué necesitas hacer: continuar la solicitud, consultar algo, reiniciar o cancelarla? Escribe ENCARGADO si prefieres atención personalizada.');return true;
    }
    const d=structuredClone(draft(jid)),next=(stage)=>{delete d.offerAt;delete d.offerId;delete d.pendingPlan;d.stage=stage;d.updated=now();write(()=>{db.drafts[jid]=d;});};
   function startMember(){
    const owner=Object.values(db.owners).find(x=>x.jid===jid),pets=owner?Object.values(db.pets).filter(p=>p.ownerUid===owner.uid&&!d.members.some(x=>x.petUid===p.uid)):[];
    const n=d.members.length+1;
    if(owner){d.owner=owner.name;d.phone=owner.phone;}
    if(!d.newPetSelected&&pets.length===1&&d.count===1){const pet=pets[0];d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');return 'Hola '+owner.name+' 🐾. ¿Qué servicio deseas para '+pet.name+'?\n'+services()+'\nSi deseas registrar otra mascota, escribe NUEVA MASCOTA.';}
    if(!d.newPetSelected&&pets.length){d.petChoices=pets.map(p=>p.uid);next('returnPet');return 'Mascota '+n+' de '+d.count+': selecciona una mascota registrada:\n'+pets.map((p,i)=>(i+1)+'. '+p.name+' · '+p.breed).join('\n')+'\n0. Registrar otra mascota';}
    if(agentExecution){d.agentAwait=nextIntake(d);next('intake');return 'Mascota '+n+' de '+d.count+'\n'+intakeQuestion(d.agentAwait);}
    next('intake');return 'Mascota '+n+' de '+d.count+'\n'+(d.owner&&d.phone?intakeForm().replace('Nombre del cliente:\nTeléfono:\n',''):intakeForm());
   }
   function finishMember(){
    d.members??=[];for(const x of d.members){x.owner=d.owner;x.phone=d.phone;}const member={owner:d.owner,phone:d.phone,pet:d.pet,petUid:d.petUid,breed:d.breed,size:d.size,species:d.species,sex:d.sex,service:d.service,photo:d.photo,observations:d.observations};
    if(Number.isInteger(d.editMemberIndex)){d.members[d.editMemberIndex]=member;delete d.editMemberIndex;}else d.members.push(member);
    if(d.members.length<(d.count||1)){
     for(const k of ['pet','petUid','breed','size','species','sex','service','serviceIndex','photo','photoDigest','observations','petChoices','newPetSelected'])delete d[k];
     return startMember();
    }
    if(d.plan){
     d.separate=d.plan.separate===true&&d.members.length>1;
     if(d.separate){d.requests=Array.from({length:d.members.length},(_,i)=>({...d.plan.requests?.[i]}));d.scheduleIndex=0;return nextSplit();}
     d.date=d.plan.date;d.hour=d.plan.hour;
     if(d.date&&available(d.date,bookingMinutes(d)).length){
      const slots=available(d.date,bookingMinutes(d));
      if(!d.hour&&Array.isArray(d.plan.hourChoices)){
       const valid=d.plan.hourChoices.filter(h=>slots.includes(h));
       if(valid.length===1)d.hour=valid[0];
      }
      if(d.hour&&slots.includes(d.hour)){next('confirm');return bookingSummary(d);}
      next('hour');return 'Disponibilidad '+d.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;
     }
    }
    next('date');return dateOptions(d);
   }
   function nextSplit(){
    for(let i=d.scheduleIndex||0;i<d.members.length;i++){
     d.scheduleIndex=i;const p=d.requests[i],name=d.members[i].pet;
     if(!p.date||!splitSlots(d,i,p.date).length){p.hour='';next('splitDate');return '¿Qué fecha deseas para '+name+'? Indica hoy, mañana o una fecha AAAA-MM-DD.';}
     const slots=splitSlots(d,i,p.date);
     if(!slots.includes(p.hour)){p.hour='';next('splitHour');return 'Horarios disponibles para '+name+' · '+p.date+':\n'+slots.join(' · ')+'\n'+prompt.hour;}
    }
    next('confirm');return bookingSummary(d);
   }
   function continueIntake(){
    const missing=nextIntake(d);
    if(missing){d.agentAwait=missing;next('intake');return intakeQuestion(missing);}
    delete d.agentAwait;
    if(!d.photo&&!d.petUid){next('photo');return prompt.photo;}
    if(!Object.hasOwn(d,'observations')){next('observations');return prompt.observations;}
    return finishMember();
   }
   if(agentExecution==='PATCH'||agentExecution==='DATA'&&d.stage==='correctionPet'){
    let extracted=extractIntake(body,db.settings.services,today(now()));
    // A singular pet profile describes one member, not a reduction of an existing group.
    if(d.count>1&&extracted.count===1&&extracted.patch.pet&&!extracted.correction)delete extracted.count;
    if(d.stage==='correctionPet'){
     extracted=d.pendingCorrection;
     const keepCount=extracted.count<d.members.length?extracted.count:1;
     const names=text.split(/\s+y\s+|[,;]+/i).map(manage.norm).filter(Boolean);
     const indices=names.map(name=>d.members.findIndex(x=>manage.norm(x.pet)===name));
     if(indices.length!==keepCount||new Set(indices).size!==keepCount||indices.some(index=>index<0)){
      await send(sock,jid,'Indica '+keepCount+' nombre(s) de la lista: '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     if(extracted.count<d.members.length){
      d.members=indices.map(index=>d.members[index]);
      delete d.plan?.requests;delete d.plan?.separate;delete d.requests;delete d.separate;
     }else d.editMemberIndex=indices[0];
     delete d.pendingCorrection;
    }
    const {patch,clear,schedule,replacement,count,invalidCount,separate,requests,ambiguousHour}=extracted;
    if(invalidCount){await send(sock,jid,'Puedo gestionar entre una y seis mascotas. ¿Cuántas deseas agendar?');return true;}
    d.members??=[];
    const previousCount=d.count||1;
    if(count&&count<d.members.length){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Qué '+count+' mascota(s) deseas conservar? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    const needsPetSelection=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    if(needsPetSelection&&d.members.length>1&&d.members.length>=previousCount&&!Number.isInteger(d.editMemberIndex)){
     d.pendingCorrection=extracted;next('correctionPet');
     await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
    }
    d.count=count||previousCount;
    d.plan={...(d.plan||{}),date:d.date||d.plan?.date,hour:d.hour||d.plan?.hour,...schedule};
    if(ambiguousHour&&!schedule.hour){
     delete d.plan.hour;
     d.plan.hourChoices=ambiguousHour;
    }else if(schedule.hour)delete d.plan.hourChoices;
    if(separate){d.plan.separate=true;d.plan.requests=requests;}
    else if(d.separate&&d.requests)d.plan.requests=structuredClone(d.requests);
    delete d.date;delete d.hour;
    const petFields=Object.keys(patch).some(k=>!['owner','phone'].includes(k))||clear.includes('observations')||replacement;
    const own=Object.values(db.owners).find(x=>x.jid===jid);
    if(!d.owner&&own)d.owner=own.name;
    if(!d.phone&&own)d.phone=own.phone;
    const complete=d.members.length>=d.count||d.members.length>=previousCount;
    if(complete&&petFields){
     if(d.members.length>1&&!Number.isInteger(d.editMemberIndex)){
      d.pendingCorrection=extracted;next('correctionPet');
      await send(sock,jid,'¿Para cuál mascota deseas corregir esos datos? '+d.members.map(x=>x.pet).join(' · '));return true;
     }
     d.editMemberIndex??=0;Object.assign(d,d.members[d.editMemberIndex]);
    }
    for(const k of ['owner','phone'])if(patch[k]||clear.includes(k)){
     for(const x of d.members)if(patch[k])x[k]=patch[k];else delete x[k];
    }
    if(replacement&&!patch.pet||patch.pet&&manage.norm(patch.pet)!==manage.norm(d.pet)){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','petChoices','agentAwait'])delete d[k];
     d.newPetSelected=true;
    }
    for(const k of clear)delete d[k];
    Object.assign(d,patch);
    if(d.pet&&!d.petUid&&own&&!d.newPetSelected){
     const known=Object.values(db.pets).filter(x=>x.ownerUid===own.uid&&manage.norm(x.name)===manage.norm(d.pet));
     if(known.length===1){
      const p=known[0];d.petUid=p.uid;
      for(const k of ['breed','species','sex','size'])d[k]||=p[k];
     }
    }
    if(complete&&!petFields&&d.count>previousCount){
     for(const k of ['petUid','pet','breed','size','species','sex','photo','photoDigest','observations','service','petChoices','newPetSelected'])delete d[k];
     await send(sock,jid,startMember());return true;
    }
    if(complete&&!petFields&&d.count<=previousCount){
     Object.assign(d,d.members.at(-1),patch);for(const k of clear)delete d[k];
     d.editMemberIndex=d.members.length-1;
    }
    await send(sock,jid,continueIntake());return true;
   }
   switch(d.stage){
    case 'count':{
     if(/^[1-6]$/.test(text)||/^(una?|uno|dos|tres|cuatro|cinco|seis)$/.test(natural)){d.count=/^[1-6]$/.test(text)?Number(text):({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[natural];d.members=[];reply=startMember();break;}
     // Allow an existing client using the older complete text format to continue.
     if(!parseIntake(body).missing.length){d.count=1;d.members=[];Object.assign(d,parseIntake(body).data);next('photo');reply=prompt.photo;break;}
     if(!/^\d+$/.test(text))router.clarify();reply='¿Para cuántas mascotas? Responde del 1 al 6. Si necesitas más, escribe ENCARGADO.';break;
    }
    case 'returnPet':{
     if(text==='0'){next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const pet=db.pets[d.petChoices?.[Number(text)-1]];
     if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para otra mascota.';break;}
     d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed;d.size=pet.size;d.species=pet.species;d.sex=pet.sex;next('returnService');reply=services();break;
    }
    case 'returnService':{
     if(/^(nueva mascota|otra mascota|registrar otra mascota)$/.test(natural)){for(const k of ['petUid','pet','breed','size','species','sex','service','photo'])delete d[k];next('intake');reply=intakeForm().replace('Nombre del cliente:\nTeléfono:\n','');break;}
     const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}
     d.service={...serviceAt(i)};d.observations='Cliente recurrente: confirmar condiciones actuales antes de valorar.';if(agentExecution&&!petSex(d.sex)){next('returnSex');reply=intakeQuestion('sex');break;}reply=finishMember();break;
    }
    case 'returnSex':{const sex=petSex(text);if(!sex){reply=intakeQuestion('sex');break;}d.sex=sex;reply=finishMember();break;}
    case 'intake':{if(agentExecution==='DATA'){
     const missing=collectIntake(d,body);if(missing){d.agentAwait=missing;next('intake');reply=intakeQuestion(missing);break;}
     reply=continueIntake();break;
    }const parsed=parseIntake((d.owner&&d.phone?'Nombre del cliente: '+d.owner+'\nTeléfono: '+d.phone+'\n':'')+body);if(parsed.missing.length){reply='Revisa estos datos: '+parsed.missing.join(', ')+'.\n'+intakeForm();break;}Object.assign(d,parsed.data);next('photo');reply=prompt.photo;break;}
    case 'owner':if(text.length<2){reply=prompt.owner;break;}d.owner=clean(text,100);next('phone');reply=prompt.phone;break;
    case 'phone':{const phone=manage.phone(text);if(!phoneRE.test(phone)){reply=prompt.phone;break;}d.phone=phone;const linked=Object.values(db.owners).find(x=>x.jid===jid);const matches=jid.endsWith('@s.whatsapp.net')&&phone===jid.split('@')[0]?Object.values(db.owners).filter(x=>!x.jid&&manage.phone(x.phone)===phone):[];const owner=linked||(matches.length===1?matches[0]:null);const pets=owner?Object.values(db.pets).filter(x=>x.ownerUid===owner.uid):[];if(pets.length){d.petChoices=pets.map(x=>x.uid);next('petChoice');reply='Selecciona tu mascota:\n'+pets.map((x,i)=>(i+1)+'. '+x.name+' · '+(x.breed||x.size)).join('\n')+'\n0. Registrar otra mascota';}else{next('pet');reply=prompt.pet;}break;}
    case 'petChoice':{if(text==='0'){next('pet');reply=prompt.pet;break;}const i=Number(text)-1,pet=db.pets[d.petChoices?.[i]];if(!/^\d+$/.test(text)||!pet){reply='Selecciona un número de la lista o 0 para registrar otra mascota.';break;}d.petUid=pet.uid;d.pet=pet.name;d.breed=pet.breed||'';d.species=pet.species||'';next(d.breed?'size':'breed');reply=d.breed?prompt.size:prompt.breed;break;}
    case 'pet':if(text.length<1){reply=prompt.pet;break;}d.pet=clean(text,80);next('breed');reply=prompt.breed;break;
    case 'breed':if(text.length<2){reply=prompt.breed;break;}d.breed=clean(text,100);next('size');reply=prompt.size;break;
    case 'size':if(text.length<3){reply=prompt.size;break;}d.size=clean(text,200);next('photo');reply=prompt.photo;break;
    case 'photo':{
     const media=m.message?.ephemeralMessage?.message||m.message||{};
     if(!media.imageMessage||!downloadPhoto){reply=prompt.photo;break;}
     try{const b=await downloadPhoto(m,sock,1000000);if(!Buffer.isBuffer(b)||b.length<4||b.length>1000000||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('format');
      const digest=crypto.createHash('sha256').update(b).digest('hex');
      if(d.photoDigest===digest&&d.photo)return true;
      d.photoDigest=digest;d.photo=crypto.randomUUID()+'.jpg';fs.writeFileSync(path.join(photos,d.photo),b,{flag:'wx',mode:0o600});
      if(agentExecution&&d.service){reply=continueIntake();}else if(d.service){next('observations');reply=prompt.observations;}else{next('service');reply=services();}
     }catch{reply='No pude guardar la foto. Envíala como imagen JPG de hasta 1 MB, no como documento.';}break;}
    case 'service':{const i=manage.serviceIndex(text,db.settings.services);if(!Number.isInteger(i)||!serviceAt(i)){reply=services();break;}d.serviceIndex=i;d.service={...serviceAt(i)};next('observations');const price=db.priceCatalog.find(x=>x.breed.toLocaleLowerCase('es')===(d.breed||'').toLocaleLowerCase('es')&&x.service===d.service.name)?.price;reply=(price==null?'':'Precio de referencia: $'+price+' COP, sujeto a valoración.\n')+prompt.observations;break;}
    case 'observations':if(!text){reply=prompt.observations;break;}d.observations=clean(text,500);reply=finishMember();break;
    case 'splitDate':{
     const i=d.scheduleIndex,date=dates(text),slots=splitSlots(d,i,date);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. Indica otra fecha para '+d.members[i].pet+'.';break;}
     d.requests[i]={date,hour:''};next('splitHour');reply='Horarios para '+d.members[i].pet+' · '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;
    }
    case 'splitHour':{
     const i=d.scheduleIndex,p=d.requests[i],hour=booking.hourAnswer(text);
     if(!splitSlots(d,i,p.date).includes(hour)){reply='Ese horario no está disponible o es ambiguo. '+prompt.hour;break;}
     p.hour=hour;d.scheduleIndex=i+1;reply=nextSplit();break;
    }
    case 'date':{
     const date=dates(text),slots=available(date,bookingMinutes(d),'',false,jid);
     if(!slots.length){reply='No hay horarios disponibles para esa fecha. '+dateOptions(d);break;}
     d.date=date;next('hour');reply='Disponibilidad '+date+':\n'+slots.join(' · ')+'\n'+prompt.hour;break;}
    case 'hour':{
     const hour=booking.hourAnswer(text);if(!available(d.date,bookingMinutes(d),'',false,jid).includes(hour)){reply='Ese horario no está disponible o falta indicar a. m. / p. m. '+prompt.hour;break;}
     d.hour=hour;next('confirm');reply=bookingSummary(d);break;}
    case 'confirm':
     if(bookingConsent(body)&&(!d.offerAt||!currentConfirmation(m,d.offerAt,d.offerId))){reply=bookingSummary(d);break;}
     if(bookingConsent(body)){try{const rows=create(d,jid);reply='Solicitud '+rows.map(a=>appointmentCode(a)).join(', ')+' recibida. Reservamos provisionalmente el turno; la peluquería revisará tu foto y enviará una cotización. Aún no es una cita confirmada.';}catch{if(d.separate){d.scheduleIndex=0;reply='Algún horario cambió. '+nextSplit();}else{next('date');reply='Ese turno ya no está disponible. '+dateOptions(d);}}}
     else if(['no','no gracias','cambiar horario','otra hora'].includes(natural)){if(d.separate){d.scheduleIndex=0;d.requests=d.members.map(()=>({date:'',hour:''}));reply=nextSplit();}else{next('date');reply=dateOptions(d);}}else reply=prompt.confirm;break;
    default:write(()=>{delete db.drafts[jid];});reply='Escribe AGENDAR para volver a comenzar.';
   }
  }
  await send(sock,jid,prefix+reply);return true;
  }finally{router.finish();}
 }
 function handle(m,sock,body){const task=chain.then(()=>handleInner(m,sock,body));chain=task.catch(()=>{diagnostic('tool_error');diagnostic('unanswered');});return task;}
 async function tick(sock,getSocket=()=>sock){
  if(busyTick||!sock)return;busyTick=true;
  try{
   expire();const at=now(),day=today(at);
   for(const o of Object.values(db.staffOutbox)){if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}if(o.state!=='queued')continue;if(!getSocket())break;write(()=>{o.state='sending';});try{await send(sock,o.jid,o.text);write(()=>{o.state='sent';o.sentAt=now();});}catch{write(()=>{o.state='uncertain';});}break;}
   if(!db.settings.enabled)return;
   // Schedule at configured local time one calendar day before. Do not send after start/cancellation.
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.date===shift(day,1)&&at>=instant(day,db.settings.reminder)&&a.start>at&&!db.outbox[a.id+':reminder']){
    write(()=>queue(a,'reminder','🐾 Recordatorio TARS Pet: mañana '+a.date+' a las '+clock(a.start)+' tienes la cita '+a.id+' de '+a.pet+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const a of Object.values(db.appointments))if(a.status==='confirmed'&&a.start>at&&a.start-at<=120*MIN&&!db.outbox[a.id+':reminder2h']){
    write(()=>queue(a,'reminder2h','🐾 Recordatorio TARS Pet: tu cita '+a.id+' de '+a.pet+' es hoy a las '+clock(a.start)+'. Si necesitas otro horario, responde REAGENDAR '+a.id+'. Para cancelar: CANCELAR '+a.id+'.'));
   }
   for(const o of Object.values(db.outbox)){
    if(o.state==='sending'){write(()=>{o.state='uncertain';});continue;}
    if(o.state!=='queued')continue;
    const a=db.appointments[o.appointment];
    if(!a||(o.type.startsWith('rebook-proposal:')&&(a.status!=='confirmed'||!a.rebookProposal||o.type!=='rebook-proposal:'+a.rebookProposal.id||a.rebookProposal.expiresAt<=at))||(o.type.startsWith('reschedule:')&&(a.status!=='confirmed'||o.type!=='reschedule:'+a.reschedules?.length))||(o.type==='quote'&&(a.status!=='quoted'||a.start<=at))||(o.type==='reminder'&&(a.status!=='confirmed'||a.date!==shift(day,1)))||(o.type==='reminder2h'&&(a.status!=='confirmed'||a.start<=at))){write(()=>{o.state='skipped';});continue;}
    if(!jidRE.test(o.jid||'')){write(()=>{o.state='skipped';});continue;}
    if(!getSocket())break;
    write(()=>{o.state='sending';});
    try{await send(sock,o.jid,o.body);write(()=>{o.state='sent';o.sentAt=now();});}
    catch{write(()=>{o.state='uncertain';});}
    break;
   }
  }finally{busyTick=false;}
 }
 return {handle,tick,admin,list,available,settings:()=>structuredClone(db.settings)};
}
module.exports={createPet,today,shift,instant,defaults,petReceipt};
