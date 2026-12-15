'use strict';
const crypto=require('node:crypto');
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[¿?¡!.,]/g,' ').replace(/\s+/g,' ').trim();
const clean=(v,n)=>typeof v==='string'?v.trim().replace(/[\x00-\x1f\x7f]/g,' ').slice(0,n):'';
const money=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000;
function amount(v){if(!money(v))throw Error('Valor COP inválido');return v;}
function phone(v){let p=String(v??'').replace(/[\s()+-]/g,'');if(/^3\d{9}$/.test(p))p='57'+p;return /^[1-9]\d{7,14}$/.test(p)?p:'';}
const actions=new Set(['management','saveOwner','savePet','petHistory','recordService','openCash','checkout','closeCash']);
function management(db,write,now,today,shift,publicRow,body){
 const cash=db.cash;
 function summary(sh){
  if(!sh)return null;
  const sales=Object.values(cash.sales).filter(s=>s.shiftId===sh.id).sort((a,b)=>b.at-a.at);
  const cashTotal=sales.reduce((v,s)=>v+s.cash,0),transfer=sales.reduce((v,s)=>v+s.transfer,0);
  return {...sh,cash:cashTotal,transfer,total:cashTotal+transfer,count:sales.length,expectedCash:sh.opening+cashTotal,sales:sales.slice(0,100)};
 }
 switch(body.action){
 case 'management':{
  const q=norm(body.query);
  const owners=Object.values(db.owners).map(({jid,...o})=>({...o,pets:Object.values(db.pets).filter(p=>p.ownerUid===o.uid)})).filter(o=>!q||norm([o.name,o.phone,...o.pets.map(p=>p.name+' '+(p.breed||''))].join(' ')).includes(q));
  const due=Object.values(db.appointments).filter(a=>a.status==='completed'&&money(a.price)&&!cash.sales[a.id]).sort((a,b)=>b.start-a.start);
  return {owners:owners.slice(0,100),ownerCount:owners.length,due:due.slice(0,100).map(publicRow),dueCount:due.length,current:summary(cash.shifts[cash.current]),shifts:Object.values(cash.shifts).sort((a,b)=>b.opened-a.opened).slice(0,10).map(summary),services:db.settings.services};
 }
 case 'saveOwner':{
  const name=clean(body.name,100),p=phone(body.phone);if(name.length<2||!p)throw Error('Nombre y teléfono válidos requeridos');
  const old=body.ownerUid?db.owners[body.ownerUid]:null;if(body.ownerUid&&!old)throw Error('Cliente no encontrado');
  if(Object.values(db.owners).some(o=>o.uid!==old?.uid&&phone(o.phone)===p))throw Error('Ya existe un cliente con ese teléfono');
  const uid=old?.uid||'CLI-'+crypto.randomUUID();
  write(()=>{db.owners[uid]={...old,uid,name,phone:p,notes:clean(body.notes,2000),created:old?.created??now(),updated:now()};});return {message:'Cliente guardado',ownerUid:uid};
 }
 case 'savePet':{
  const o=db.owners[body.ownerUid],name=clean(body.name,80),size=clean(body.size,200);
  if(!o||!name||!size)throw Error('Cliente, nombre de mascota y tamaño requeridos');
  const old=body.petUid?db.pets[body.petUid]:null;if(body.petUid&&(!old||old.ownerUid!==o.uid))throw Error('Mascota no encontrada para ese cliente');
  const uid=old?.uid||'PET-'+crypto.randomUUID(),temperament=body.temperament??old?.temperament??'unclassified',days=body.intervalDays??old?.intervalDays??30;
  if(!['unclassified','calm','nervous','aggressive'].includes(temperament)||!Number.isInteger(days)||days<7||days>365)throw Error('Revisa temperamento y frecuencia (7–365 días)');
  write(()=>{db.pets[uid]={...old,uid,ownerUid:o.uid,name,size,breed:clean(body.breed,100),temperament,notes:clean(body.notes,2000),allergies:clean(body.allergies,500),intervalDays:days,lastVisit:old?.lastVisit??null,created:old?.created??now(),updated:now()};});return {message:'Mascota guardada',petUid:uid};
 }
 case 'petHistory':{
  const p=db.pets[body.petUid];if(!p)throw Error('Mascota no encontrada');
  const history=Object.values(db.appointments).filter(a=>a.petUid===p.uid&&a.status==='completed').sort((a,b)=>(b.completedAt??b.updated??b.start)-(a.completedAt??a.updated??a.start));
  const last=p.lastVisit??history[0]?.completedAt??history[0]?.updated??null;
  return {pet:{...p,lastVisit:last,nextSuggested:last?shift(today(last),p.intervalDays??30):null},history:history.slice(0,100).map(publicRow)};
 }
 case 'recordService':{
  const p=db.pets[body.petUid],o=p&&db.owners[p.ownerUid],svc=db.settings.services.find(s=>s.name===body.service),price=amount(body.price);
  if(!p||!o||!svc)throw Error('Selecciona mascota y servicio');
  if(!/^[A-Za-z0-9-]{16,80}$/.test(body.requestId||''))throw Error('Identificador de operación requerido');
  const prior=Object.values(db.appointments).find(a=>a.manualRequest===body.requestId);
  if(prior){if(prior.petUid!==p.uid||prior.service!==svc.name||prior.price!==price)throw Error('Identificador ya utilizado');return {message:'Servicio ya registrado',id:prior.id};}
  const at=now(),id='PET-'+crypto.randomBytes(4).toString('hex').toUpperCase();
  write(()=>{db.appointments[id]={id,manualRequest:body.requestId,ownerUid:o.uid,petUid:p.uid,owner:o.name,phone:o.phone,pet:p.name,breed:p.breed,size:p.size,service:svc.name,observations:clean(body.observations,500),date:today(at),start:at,end:at,minutes:svc.minutes,status:'completed',price,created:at,updated:at,completedAt:at,source:'counter'};p.lastVisit=at;});
  return {message:'Servicio registrado; pendiente de cobro',id};
 }
 case 'openCash':{
  if(cash.current)throw Error('Ya hay una caja abierta');
  const opening=amount(body.opening),id='CAJA-'+crypto.randomUUID();
  write(()=>{cash.shifts[id]={id,opened:now(),opening};cash.current=id;});return {message:'Caja abierta',current:summary(cash.shifts[id])};
 }
 case 'checkout':{
  const a=db.appointments[body.id];if(!a||a.status!=='completed'||!money(a.price))throw Error('Servicio finalizado con precio requerido');
  const c=amount(body.cash),t=amount(body.transfer);if(c+t!==a.price)throw Error('Efectivo y transferencia deben sumar el precio');
  if(t>0&&body.transferConfirmed!==true)throw Error('Confirma la recepción de la transferencia');
  const old=cash.sales[a.id];if(old){if(old.cash!==c||old.transfer!==t)throw Error('Servicio ya cobrado con otros importes');return {message:'Servicio ya cobrado',sale:old};}
  if(!cash.current)throw Error('Abre la caja antes de cobrar');
  const sale={id:'VENTA-'+crypto.randomUUID(),appointmentId:a.id,shiftId:cash.current,at:now(),total:a.price,cash:c,transfer:t,method:c&&t?'mixed':t?'transfer':'cash',owner:a.owner,pet:a.pet,service:a.service};
  write(()=>{cash.sales[a.id]=sale;});return {message:'Cobro registrado',sale};
 }
 case 'closeCash':{
  const sh=cash.shifts[cash.current];if(!sh||sh.id!==body.shiftId)throw Error('La caja cambió o ya está cerrada');
  const counted=amount(body.counted),expected=summary(sh).expectedCash;
  write(()=>{sh.closed=now();sh.counted=counted;sh.difference=counted-expected;cash.current=null;});return {message:'Caja cerrada',shift:summary(sh)};
 }
 default:throw Error('Acción no disponible');
 }
}
function dateInput(text,today,shift){const v=norm(text);if(/^(para )?hoy( mismo)?$/.test(v))return today;if(/^(para )?manana$/.test(v))return shift(today,1);if(/^(para )?pasado manana$/.test(v))return shift(today,2);return text;}
function hourInput(text){const v=norm(text).replace(/^a las? /,'').replace(/\bde la (manana|tarde|noche)\b/g,(_,p)=>p==='manana'?'am':'pm').replace(/\b([ap])\s*m\b/g,'$1m');const m=v.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);if(!m)return text;let h=Number(m[1]),min=Number(m[2]||0);if(m[3]){if(h<1||h>12)return text;h=h%12+(m[3]==='pm'?12:0);}else if(!m[2])return text;if(h>23||min>59)return text;return String(h).padStart(2,'0')+':'+String(min).padStart(2,'0');}
function serviceIndex(text,services){const n=norm(text);if(/^\d+$/.test(n))return Number(n)-1;const direct=services.findIndex(s=>norm(s.name)===n);if(direct>=0)return direct;const target=/ban[oa]|banar|banito/.test(n)?(/corte|peluque|motilar/.test(n)?'bano y corte':'bano'):/unas/.test(n)?'corte de unas':null;return target?services.findIndex(s=>norm(s.name)===target):-1;}
module.exports={management,actions,norm,phone,dateInput,hourInput,serviceIndex};
