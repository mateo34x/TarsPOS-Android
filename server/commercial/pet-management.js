'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[¿?¡!.,]/g,' ').replace(/\s+/g,' ').trim();
const clean=(v,n)=>typeof v==='string'?v.trim().replace(/[\x00-\x1f\x7f]/g,' ').slice(0,n):'';
const money=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000;
function profileSex(value,fallback){const result=value??fallback??'unknown';if(!['M','F','unknown'].includes(result))throw Error('Sexo de mascota inválido');return result;}
function amount(v){if(!money(v))throw Error('Valor COP inválido');return v;}
function phone(v){let p=String(v??'').replace(/[\s()+-]/g,'');if(/^3\d{9}$/.test(p))p='57'+p;return /^[1-9]\d{7,14}$/.test(p)?p:'';}
const actions=new Set(['management','saveOwner','savePet','petHistory','recordService','openCash','checkout','closeCash','saveProduct','productSale','saleProof','petFinalPhoto','finishDelivery']);
// PET runs with a single writer under the runtime flock. Android SELinux may
// reject hard links even inside Termux private storage. Publish using same-dir rename.
function storePrivatePhoto(dir,digest,bytes){
 const file=path.join(dir,digest+'.jpg');
 const verify=()=>{if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==digest)throw Error('Archivo de foto existente no coincide; conserva tus datos y contacta soporte');};
 try{verify();return;}catch(e){if(e.code!=='ENOENT')throw e;}
 const tmp=path.join(dir,'.tmp-'+crypto.randomUUID());let fd;
 try{
  fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  fs.renameSync(tmp,file);verify();
 }finally{if(fd!==undefined)try{fs.closeSync(fd);}catch{}try{fs.unlinkSync(tmp);}catch{}}
}
function management(db,write,now,today,shift,publicRow,body,proofs,newAppointmentId){
 const cash=db.cash;db.products??={};
 const finalDir=proofs&&path.join(path.dirname(proofs),'delivery-photos');
 function finalPhoto(value){
  if(!finalDir||typeof value!=='string'||value.length>240000||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('Toma la foto final de la mascota');
  const bytes=Buffer.from(value,'base64');
  if(bytes.length<4||bytes.length>180000||bytes.toString('base64')!==value||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Foto final JPEG inválida');
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  fs.mkdirSync(finalDir,{recursive:true,mode:0o700});storePrivatePhoto(finalDir,digest,bytes);
  return digest;
 }
 function deliver(a,digest){
  a.status='delivered';a.deliveredAt=now();a.updated=now();a.finalPhotoDigest=digest;
  const p=db.pets[a.petUid];if(p){const visit=a.completedAt??now();if(!p.finalPhotoAt||visit>=p.finalPhotoAt){p.finalPhotoDigest=digest;p.finalPhotoAt=visit;}p.lastVisit=Math.max(p.lastVisit??0,visit);p.updated=now();}
 }
 function daily(){
  const date=today(now()),sales=Object.values(cash.sales).filter(s=>today(s.at)===date);
  const sum=key=>sales.reduce((n,s)=>n+(s[key]||0),0);
  const total=sum('total'),cashTotal=sum('cash'),transfer=sum('transfer'),services=sales.reduce((n,s)=>n+(Number.isSafeInteger(s.serviceTotal)?s.serviceTotal:s.appointmentId?s.total-(s.items||[]).reduce((x,i)=>x+(i.total||0),0):0),0);
  return {date,total,cash:cashTotal,transfer,services,products:total-services,count:sales.length};
 }
 function summary(sh){
  if(!sh)return null;
  const sales=Object.values(cash.sales).filter(s=>s.shiftId===sh.id).sort((a,b)=>b.at-a.at);
  const cashTotal=sales.reduce((v,s)=>v+s.cash,0),transfer=sales.reduce((v,s)=>v+s.transfer,0);
  return {...sh,cash:cashTotal,transfer,total:cashTotal+transfer,count:sales.length,expectedCash:sh.opening+cashTotal,sales:sales.slice(0,100)};
 }
 switch(body.action){
 case 'petFinalPhoto':{
  const p=db.pets[body.petUid],digest=p?.finalPhotoDigest;
  if(!finalDir||!digest||! /^[a-f0-9]{64}$/.test(digest))throw Error('Foto final no disponible');
  const bytes=fs.readFileSync(path.join(finalDir,digest+'.jpg'));if(bytes.length>480000||crypto.createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Foto no verificada');
  return {image:bytes.toString('base64')};
 }
 case 'finishDelivery':{
  const a=db.appointments[body.id];
  if(!a||!cash.sales[a.id]||!['completed','delivered'].includes(a.status))throw Error('Registra primero el cobro de la mascota');
  const digest=finalPhoto(body.deliveryPhoto);
  if(a.status==='delivered'){if(a.finalPhotoDigest!==digest)throw Error('Entrega ya registrada');return {message:'Entrega ya registrada',appointment:publicRow(a)};}
  write(()=>deliver(a,digest));return {message:'Entrega registrada sin cobro duplicado',appointment:publicRow(a)};
 }
 case 'saleProof':{
  const sale=Object.values(cash.sales).find(s=>s.id===body.saleId);
  if(!sale||!sale.proofDigest||!/^[a-f0-9]{64}$/.test(sale.proofDigest)||!proofs)throw Error('Comprobante no disponible');
  const bytes=fs.readFileSync(path.join(proofs,sale.proofDigest+'.jpg'));if(bytes.length>480000||crypto.createHash('sha256').update(bytes).digest('hex')!==sale.proofDigest)throw Error('Comprobante no verificado');
  return {image:bytes.toString('base64')};
 }
 case 'management':{
  const q=norm(body.query),limit=Number.isInteger(body.limit)?Math.max(1,Math.min(100,body.limit)):100;
  const owners=Object.values(db.owners).map(({jid,...o})=>({...o,pets:Object.values(db.pets).filter(p=>p.ownerUid===o.uid).map(p=>({...p,sex:p.sex||'unknown'}))})).filter(o=>!q||norm([o.name,o.phone,...o.pets.map(p=>p.name+' '+(p.breed||''))].join(' ')).includes(q)).sort((a,b)=>(b.created??0)-(a.created??0)||a.uid.localeCompare(b.uid));
  const offset=Math.min(Math.max(0,Number.isInteger(body.offset)?body.offset:0),Math.max(0,Math.floor((owners.length-1)/limit)*limit));
  const due=Object.values(db.appointments).filter(a=>a.status==='completed'&&money(a.price)&&!cash.sales[a.id]).sort((a,b)=>b.start-a.start);
  return {owners:owners.slice(offset,offset+limit),ownerCount:owners.length,offset,limit,hasMore:offset+limit<owners.length,due:due.slice(0,100).map(publicRow),dueCount:due.length,paidDue:Object.values(db.appointments).filter(a=>a.status==='completed'&&cash.sales[a.id]).slice(0,100).map(publicRow),daily:daily(),current:summary(cash.shifts[cash.current]),shifts:Object.values(cash.shifts).sort((a,b)=>b.opened-a.opened).slice(0,10).map(summary),services:db.settings.services,capabilities:{paymentProof:true,rescheduleProposal:true,deliveryPhoto:true},products:Object.values(db.products).sort((a,b)=>a.name.localeCompare(b.name,'es'))};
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
  const sex=profileSex(body.sex,old?.sex);
  write(()=>{db.pets[uid]={...old,uid,ownerUid:o.uid,name,size,breed:clean(body.breed,100),species:body.species==='cat'?'cat':body.species==='dog'?'dog':old?.species??'unknown',sex,temperament,notes:clean(body.notes,2000),allergies:clean(body.allergies,500),intervalDays:days,lastVisit:old?.lastVisit??null,created:old?.created??now(),updated:now()};});return {message:'Mascota guardada',petUid:uid};
 }
 case 'petHistory':{
  const p=db.pets[body.petUid];if(!p)throw Error('Mascota no encontrada');
  const history=Object.values(db.appointments).filter(a=>a.petUid===p.uid&&['completed','delivered'].includes(a.status)).sort((a,b)=>(b.completedAt??b.updated??b.start)-(a.completedAt??a.updated??a.start));
  const last=p.lastVisit??history[0]?.completedAt??history[0]?.updated??null;
  return {pet:{...p,sex:p.sex||'unknown',lastVisit:last,nextSuggested:last?shift(today(last),p.intervalDays??30):null},history:history.slice(0,100).map(publicRow)};
 }
 case 'recordService':{
  const p=db.pets[body.petUid],o=p&&db.owners[p.ownerUid],svc=db.settings.services.find(s=>s.name===body.service),price=amount(body.price);
  if(!p||!o||!svc)throw Error('Selecciona mascota y servicio');
  if(!/^[A-Za-z0-9-]{16,80}$/.test(body.requestId||''))throw Error('Identificador de operación requerido');
  const prior=Object.values(db.appointments).find(a=>a.manualRequest===body.requestId);
  if(prior){if(prior.petUid!==p.uid||prior.service!==svc.name||prior.price!==price)throw Error('Identificador ya utilizado');return {message:'Servicio ya registrado',id:prior.id};}
  const at=now(),id=newAppointmentId(),sex=profileSex(body.sex,p.sex);
  write(()=>{db.appointments[id]={id,manualRequest:body.requestId,ownerUid:o.uid,petUid:p.uid,owner:o.name,phone:o.phone,pet:p.name,breed:p.breed,size:p.size,sex,service:svc.name,observations:clean(body.observations,500),date:today(at),start:at,end:at,minutes:svc.minutes,status:'completed',price,created:at,updated:at,completedAt:at,source:'counter'};p.lastVisit=at;p.sex=sex;});
  return {message:'Servicio registrado; pendiente de cobro',id};
 }
 case 'saveProduct':{
  const name=clean(body.name,100),price=amount(body.price),stock=body.stock;
  if(!name||!Number.isInteger(stock)||stock<0||stock>1000000||price===0)throw Error('Nombre, precio positivo y stock válido requeridos');
  const old=body.productId?db.products[body.productId]:null;if(body.productId&&!old)throw Error('Producto no encontrado');
  if(old&&body.revision!==old.revision)throw Error('El producto cambió. Actualiza el catálogo antes de editar.');
  if(Object.values(db.products).some(x=>x.id!==old?.id&&norm(x.name)===norm(name)))throw Error('Ya existe un producto con ese nombre');
  const id=old?.id||'PROD-'+crypto.randomUUID();write(()=>{db.products[id]={id,name,price,stock,active:body.active!==false,revision:(old?.revision??0)+1,updated:now()};});return {message:'Producto guardado',productId:id};
 }
 case 'openCash':{
  if(cash.current)throw Error('Ya hay una caja abierta');
  const opening=amount(body.opening),id='CAJA-'+crypto.randomUUID();
  write(()=>{cash.shifts[id]={id,opened:now(),opening};cash.current=id;});return {message:'Caja abierta',current:summary(cash.shifts[id])};
 }
 case 'checkout':
 case 'productSale':{
  const a=body.action==='checkout'?db.appointments[body.id]:null;
  if(body.action==='checkout'&&(!a||!['completed','delivered'].includes(a.status)||!money(a.price)))throw Error('Servicio finalizado con precio requerido');
  if(!a&&!/^[A-Za-z0-9-]{16,80}$/.test(body.requestId||''))throw Error('Identificador de venta requerido');
  const input=body.items??[];if(!Array.isArray(input)||input.length>100)throw Error('Carrito inválido');
  const qty={};for(const row of input){if(!row||typeof row.id!=='string'||!/^PROD-[a-f0-9-]{36}$/.test(row.id)||!Number.isInteger(row.quantity)||row.quantity<1||row.quantity>1000||Object.hasOwn(qty,row.id))throw Error('Producto o cantidad inválida');qty[row.id]=row.quantity;}
  const ids=Object.keys(qty).sort();if(!a&&!ids.length)throw Error('Agrega productos a la venta');
  const c=amount(body.cash),t=amount(body.transfer);if(t>0&&body.transferConfirmed!==true)throw Error('Confirma la recepción de la transferencia');
  const key=a?a.id:'PRODUCT-'+body.requestId,old=cash.sales[key];
  // A WhatsApp purchase is an unpaid staff request. Only the existing authorized
  // cashier may settle it; the request ID is the stable sale idempotency key.
  const linked=body.purchaseChat!==undefined||(!a&&String(body.requestId).startsWith('PETBUY-'));
  let purchase=null;
  if(linked){
   if(a||typeof body.purchaseChat!=='string'||!/^[0-9]{5,24}@(s\.whatsapp\.net|lid)$/.test(body.purchaseChat)||!/^PETBUY-[a-f0-9-]{36}$/.test(body.requestId))throw Error('Solicitud de compra inválida');
   if(old){if(old.purchaseId!==body.requestId||old.purchaseChat!==body.purchaseChat)throw Error('La venta pertenece a otra solicitud');}
   else{
    purchase=db.inbox?.[body.purchaseChat]?.productPurchase;
    if(!purchase||purchase.id!==body.requestId||purchase.status!=='staff_review')throw Error('Solicitud de compra no disponible');
    if(ids.length!==1||ids[0]!==purchase.productId||qty[ids[0]]!==purchase.quantity||input[0].price!==purchase.price)throw Error('El carrito no coincide con la solicitud confirmada');
    const p=db.products[purchase.productId];if(!p||p.price!==purchase.price||!p.active||p.stock<purchase.quantity)throw Error('Precio o inventario cambió; solicita una nueva cotización');
   }
  }else if(old?.purchaseId)throw Error('Identifica la solicitud original');
  const delivery=body.deliver===true;if(delivery&&!a)throw Error('Selecciona una mascota');
  const finalDigest=delivery?finalPhoto(body.deliveryPhoto):null;
  let bytes=null,proofDigest=null;
  if(body.proof!==undefined&&body.proof!==''){
   if(t<=0||typeof body.proof!=='string'||body.proof.length>640000||!proofs||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.proof))throw Error('Comprobante inválido');
   bytes=Buffer.from(body.proof,'base64');if(bytes.length<4||bytes.length>480000||bytes.toString('base64')!==body.proof||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('Adjunta un comprobante JPEG válido');
   proofDigest=crypto.createHash('sha256').update(bytes).digest('hex');
  }
  if(body.proofRequired===true&&t>0&&!proofDigest)throw Error('Adjunta el comprobante de transferencia');
  const signature=JSON.stringify(ids.map(id=>[id,qty[id]]));
  if(old){if(delivery&&a.status==='delivered'&&a.finalPhotoDigest!==finalDigest)throw Error('Entrega ya registrada con otra foto');if(delivery&&a.status!=='delivered')throw Error('Servicio ya pagado: registra solo la entrega');if((old.proofDigest??null)!==proofDigest||old.cash!==c||old.transfer!==t||JSON.stringify((old.items||[]).map(x=>[x.id,x.quantity]).sort((a,b)=>a[0].localeCompare(b[0])))!==signature)throw Error('La venta ya fue registrada con otros datos');return {message:'Venta ya registrada',sale:old};}
  if(a&&a.status!=='completed')throw Error('Servicio ya entregado');
  if(!cash.current)throw Error('Abre la caja antes de cobrar');
  if(ids.length&&body.shiftId!==cash.current)throw Error('El turno de caja cambió. Revisa la venta.');
  const items=ids.map(id=>{const p=db.products[id],q=qty[id],row=input.find(x=>x.id===id);if(!p||!p.active||p.stock<q)throw Error('Producto no disponible o stock insuficiente');if(row.price!==p.price)throw Error('El precio cambió. Actualiza el carrito.');return {id,name:p.name,price:p.price,quantity:q,total:p.price*q};});
  const total=amount((a?.price??0)+items.reduce((n,x)=>n+x.total,0));if(c+t!==total)throw Error('Efectivo y transferencia deben sumar el total');
  const sale={id:'VENTA-'+crypto.randomUUID(),...(purchase?{purchaseId:purchase.id,purchaseChat:body.purchaseChat}:{}),appointmentId:a?.id??null,shiftId:cash.current,at:now(),total,cash:c,transfer:t,method:c&&t?'mixed':t?'transfer':'cash',owner:a?.owner??'',pet:a?.pet??'',service:a?.service??'Productos',serviceTotal:a?.price??0,items,proofDigest};
  if(bytes)storePrivatePhoto(proofs,proofDigest,bytes);
  write(()=>{for(const item of items){const p=db.products[item.id];p.stock-=item.quantity;p.revision++;p.updated=now();}cash.sales[key]=sale;if(purchase){purchase.status='paid';purchase.saleId=sale.id;purchase.paidAt=now();const inbox=db.inbox[body.purchaseChat];if(inbox?.productPurchase?.id===purchase.id){inbox.needsAttention=false;inbox.attentionReason='Compra cobrada en caja';}}if(delivery)deliver(a,finalDigest);});return {message:delivery?'Cobro y entrega registrados':'Venta registrada',sale};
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
module.exports={profileSex,management,actions,norm,phone,dateInput,hourInput,serviceIndex};
