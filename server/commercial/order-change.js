'use strict';

function text(value,limit){
 if(typeof value!=='string'||value.length>limit||/[\x00-\x1f\x7f]/.test(value))throw Error('Texto de pedido inválido');
 return value.trim();
}
function point(value){
 if(value===null)return null;
 if(!value||!Number.isFinite(value.lat)||!Number.isFinite(value.lng)||Math.abs(value.lat)>90||Math.abs(value.lng)>180)
  throw Error('Ubicación GPS inválida');
 return {lat:value.lat,lng:value.lng};
}
function details(order,body,items){
 const previous={items:[...order.items].sort((a,b)=>a.i-b.i),recipientName:order.recipientName||order.name||'',
  recipientPhone:order.recipientPhone||'',delivery:order.delivery,address:order.address||'',deliveryFee:order.deliveryFee||0,
  payment:order.payment,neighborhood:order.neighborhood||'',notes:order.notes||'',coords:order.coords||null};
 const next={...previous,items};
 if(body.details!==undefined){
  const d=body.details;
  if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).some(k=>!['name','phone','delivery','address','fee','payment','neighborhood','notes','coords','autoQuote'].includes(k)))
   throw Error('Datos de modificación inválidos');
  const name=text(d.name,80).replace(/\s+/g,' ');
  const phone=typeof d.phone==='string'?d.phone.replace(/[\s()+-]/g,'').replace(/^57(?=\d{10}$)/,''):'';
  const address=text(d.address,240);
  const neighborhood='neighborhood' in d?text(d.neighborhood,100):previous.neighborhood;
  const notes='notes' in d?text(d.notes,500):previous.notes;
  if(name.length<2||!/^\p{L}[\p{L} .’'-]*$/u.test(name)||!/^\d{10}$/.test(phone))throw Error('Nombre o teléfono colombiano inválido');
  if(!['pickup','delivery'].includes(d.delivery)||!['cash','transfer'].includes(d.payment))throw Error('Entrega o pago inválido');
  const home=d.delivery==='delivery';
  if(home&&(address.length<5||!Number.isSafeInteger(d.fee)||d.fee<0||d.fee>99999999||body.deliveryConfirmed!==true))
   throw Error('Confirma dirección, cobertura y tarifa del domicilio');
  const changedAddress=address!==previous.address||neighborhood!==previous.neighborhood||d.delivery!==previous.delivery;
  let coords=home&&Object.hasOwn(d,'coords')?point(d.coords):home&&!changedAddress?previous.coords:null;
  if(changedAddress&&JSON.stringify(coords)===JSON.stringify(previous.coords))coords=null;
  Object.assign(next,{recipientName:name,recipientPhone:phone,delivery:d.delivery,address:home?address:'',
   neighborhood:home?neighborhood:'',deliveryFee:home?d.fee:0,payment:d.payment,notes,coords});
 }
 if(JSON.stringify(previous)===JSON.stringify(next))throw Error('No hay cambios en el pedido');
 return {previous,next};
}
function apply(order,next){
 const changedDelivery=order.delivery!==next.delivery||(order.address||'')!==next.address||
  (order.neighborhood||'')!==(next.neighborhood||'')||JSON.stringify(order.coords??null)!==JSON.stringify(next.coords??null);
 const changedFee=(order.deliveryFee||0)!==next.deliveryFee;
 Object.assign(order,next);
 if(changedDelivery){
  for(const k of ['km','routeProvider','deliverySurcharge','quoteAddress','autoQuoteOffered','courier','assignedAt','assignedBy'])delete order[k];
  if(!next.coords)delete order.coords;
 }
 if(changedFee||changedDelivery){delete order.km;delete order.routeProvider;delete order.deliverySurcharge;order.deliveryPricingMode='manual';}
 if(next.delivery==='pickup'){delete order.address;delete order.coords;delete order.deliveryPricingMode;}
 delete order.cash;
}
function settlement(order,proposal,oldTotal,newTotal,reported){
 const known=order.verified||order.cashCollectedAt?order.amountReceived??oldTotal:0;
 const received=reported===undefined?known:reported;
 if(!Number.isSafeInteger(received)||received<known||received>oldTotal)throw Error('Revisa el importe que ya fue recibido');
 if(received>0&&order.payment!==proposal.payment)throw Error('Concilia el pago existente antes de cambiar de medio');
 const delta=newTotal-received;
 const kind=delta<0?'refund':delta>0&&proposal.payment==='transfer'?'transfer':delta>0&&received>0?'cash':'none';
 return {received,delta:kind==='none'?0:delta,kind};
}
const paymentPending=p=>p?.state==='accepted'&&(p.settlement?.kind??(p.next?.payment==='transfer'?'transfer':'none'))==='transfer';
const reconciliationPending=p=>p?.state==='accepted'&&(paymentPending(p)||['refund','cash'].includes(p.settlement?.kind));
// Temporary customer-provided delivery data; never alters a confirmed order.
const captureActive=(o,now=Date.now())=>!!o?.deliveryCapture&&['waiting_location','waiting_address','ready'].includes(o.deliveryCapture.state)&&o.deliveryCapture.expiresAt>now;
function captureView(o,mode){
 const p=o?.deliveryCapture;if(!p)return null;
 return {id:p.id,state:captureActive(o)?p.state:['waiting_location','waiting_address','ready'].includes(p.state)?'expired':p.state,
  address:p.address||'',neighborhood:p.neighborhood||'',coords:p.coords||null,quoteState:mode==='manual'?'manual':p.quoteState||'waiting',suggestedFee:mode==='auto'?p.suggestedFee??null:null,km:mode==='auto'?p.km??null:null,updated:p.updated||0};
}
function captureText(p,body){
 if(typeof body!=='string'||body.length>400||/[?¿\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body))return false;
 const cleaned=body.trim();if(!cleaned)return false;
 const both=cleaned.match(/^(?:direcci[oó]n\s*:\s*)?([\s\S]+?)(?:[\n,;]\s*|\s+)barrio\s*(?::\s*|\s+)(.+)$/i);
 const addr=cleaned.match(/^direcci[oó]n\s*:\s*(.+)$/i);
 const barrio=cleaned.match(/^barrio\s*:\s*(.+)$/i);
 const validAddress=v=>v.length>=5&&v.length<=240&&!/[\r\n]/.test(v)&&/[\p{L}\p{N}]/u.test(v);
 const validBarrio=v=>v.length>=2&&v.length<=100&&!/[\r\n]/.test(v)&&/\p{L}/u.test(v);
 if(both){const a=both[1].trim(),n=both[2].trim();if(!validAddress(a)||!validBarrio(n))return false;p.address=a;p.neighborhood=n;return true;}
 if(addr){const a=addr[1].trim();if(!validAddress(a))return false;p.address=a;return true;}
 if(barrio){const n=barrio[1].trim();if(!validBarrio(n))return false;p.neighborhood=n;return true;}
 // Do not guess an unrelated chat message into an address or neighborhood.
 return false;
}
module.exports={details,apply,settlement,paymentPending,reconciliationPending,captureActive,captureView,captureText};
