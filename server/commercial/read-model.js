'use strict';
const {hasTransfer,split}=require('./payment');
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
function dayKey(now){const p=dayFormat.formatToParts(now);return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');}
function range(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Fecha inválida');const start=Date.parse(day+'T00:00:00-05:00');if(!Number.isFinite(start)||dayKey(start)!==day||day<'2000-01-01'||day>dayKey(Date.now()))throw Error('Fecha inválida');return [start,start+86400000];}
function build(db,{test,online,view='dashboard',day=dayKey(Date.now()),offset=0,limit=100,filter='all'},f){
 if(!['all','none','pending','kitchen','dispatched','reprint','assign','deliveries','quote','active','finished','requests'].includes(filter))throw Error('Filtro inválido');
 if(!['dashboard','day','history'].includes(view)||!Number.isSafeInteger(offset)||offset<0||offset>1000000||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Paginación inválida');
 const [start,end]=range(day),[todayStart,todayEnd]=range(dayKey(Date.now()));const inRange=(t,a=start,b=end)=>Number.isFinite(t)&&t>=a&&t<b;
 const counts=()=>({sales:0,salesCount:0,posSales:0,whatsappSales:0,cashSales:0,transferSales:0,mixedCashPending:0,cancelled:0,cancelledUnknown:0,units:Array(db.catalog?f.products.length:3).fill(0),otherUnits:0});const report=counts(),today=counts(),eligible=[],queued=[],recent=[],stateCounts={pending:0,preparing:0,dispatched:0};
 function add(r,o,value){r.sales+=value;r.salesCount++;r[o.source==='pos'?'posSales':'whatsappSales']+=value;const p=split(o,value);r.cashSales+=p.cashAmount;r.transferSales+=p.transferAmount;if(o.payment==='mixed'&&o.source!=='pos'&&!o.cashCollectedAt)r.mixedCashPending+=p.cashAmount;for(const i of o.items||[]){if(i.i>=0&&i.i<r.units.length)r.units[i.i]+=i.q;else r.otherUnits+=i.q;}}
 for(const o of Object.values(db.orders)){
  if(!!o.test!==test)continue;
  const paid=o.stage==='confirmed'&&(!hasTransfer(o)||o.verified),state=o.fulfillment||'preparing';
  let cancelAt=0;if(o.stage==='cancelled'){for(const h of o.appHistory||[])if(h.to==='cancelled'&&Number.isFinite(h.at))cancelAt=Math.max(cancelAt,h.at);if(inRange(cancelAt))report.cancelled++;else if(!cancelAt&&inRange(o.createdAt))report.cancelledUnknown++;}
  if(paid&&(inRange(o.confirmedAt)||inRange(o.confirmedAt,todayStart,todayEnd))){const value=f.total(o);if(inRange(o.confirmedAt))add(report,o,value);if(inRange(o.confirmedAt,todayStart,todayEnd))add(today,o,value);}
  const active=o.stage!=='cancelled'&&!(o.stage==='confirmed'&&state==='delivered');const matchesDay=inRange(o.createdAt)||inRange(o.confirmedAt)||inRange(cancelAt);
  const pending=o.stage!=='confirmed'&&o.stage!=='cancelled';const key=o.stage==='confirmed'?state:o.stage;
  if(filter==='none'&&(o.stage==='verify_transfer'||o.stage==='confirmed'&&['pending','preparing'].includes(state))){
   recent.push(o);recent.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)||Number(b.id)-Number(a.id));if(recent.length>3)recent.pop();
  }
  if(pending||key==='pending')stateCounts.pending++;if(key==='preparing')stateCounts.preparing++;if(key==='dispatched')stateCounts.dispatched++;
  const include=({all:true,none:false,pending:pending||key==='pending',kitchen:paid&&['pending','preparing'].includes(state),dispatched:key==='dispatched',reprint:o.stage==='confirmed',assign:o.stage==='confirmed'&&active&&o.delivery==='delivery',deliveries:o.stage==='confirmed'&&active&&!!o.courier,quote:key==='quote',active,finished:key==='cancelled'||key==='delivered'})[filter];
  if(include&&(view==='history'||matchesDay||(view==='dashboard'&&active)))eligible.push(o);
  if(paid&&['pending','preparing'].includes(state))queued.push(o);
 }
 if(filter==='requests'&&!test){
  for(const o of Object.values(db.whatsappDrafts||{}))if(db.active[o.chat]===o.id&&!o.test&&o.stage!=='cancelled'&&o.stage!=='confirmed'&&(o.items.length||o.delivery||o.recipientName||o.recipientPhone||o.address||o.payment))eligible.push(o);
 }
 eligible.sort(filter==='kitchen'?(a,b)=>(a.confirmedAt||a.createdAt||0)-(b.confirmedAt||b.createdAt||0)||Number(a.id)-Number(b.id):(a,b)=>(b.createdAt||0)-(a.createdAt||0)||Number(b.id)-Number(a.id));queued.sort((a,b)=>(a.confirmedAt||a.createdAt||0)-(b.confirmedAt||b.createdAt||0)||Number(a.id)-Number(b.id));
 const page=eligible.slice(offset,offset+limit);const positions=new Map(page.map(o=>[o.id,null]));for(let i=0;i<queued.length;i++)if(positions.has(queued[i].id))positions.set(queued[i].id,i+1);
 const orders=page.map(o=>({...f.project(o),queuePosition:positions.get(o.id)}));
 return {schema:2,test,online,enabled:!!db.enabled,businessService:f.service(),mode:f.deliveryMode(),...today,report:{day,...report},view,day,offset,limit,filter,stateCounts,matching:eligible.length,nextOffset:offset+limit<eligible.length?offset+limit:null,queueCount:queued.length,orders,...(filter==='none'?{recentOrders:recent.map(f.project)}:{}),staff:f.allowed().map(id=>({id,role:f.role(id)})),products:f.products,address:f.address};
}
module.exports={build,dayKey};
