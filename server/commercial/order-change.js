'use strict';
function details(order,body,items){
 const previous={items:[...order.items].sort((a,b)=>a.i-b.i),recipientName:order.recipientName||order.name||'',recipientPhone:order.recipientPhone||'',delivery:order.delivery,address:order.address||'',deliveryFee:order.deliveryFee||0,payment:order.payment};
 const next={...previous,items};
 if(body.details!==undefined){
  const d=body.details;
  if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).some(k=>!['name','phone','delivery','address','fee','payment'].includes(k)))throw Error('Datos de modificación inválidos');
  const name=typeof d.name==='string'?d.name.trim().replace(/\s+/g,' '):'';
  const phone=typeof d.phone==='string'?d.phone.replace(/[\s()+-]/g,'').replace(/^57(?=\d{10}$)/,''):'';
  const address=typeof d.address==='string'?d.address.trim():'';
  if(name.length<2||name.length>80||!/^\p{L}[\p{L} .’'-]*$/u.test(name)||!/^\d{10}$/.test(phone))throw Error('Nombre o teléfono colombiano inválido');
  if(!['pickup','delivery'].includes(d.delivery)||!['cash','transfer'].includes(d.payment))throw Error('Entrega o pago inválido');
  if(d.delivery==='delivery'&&(address.length<5||address.length>240||!Number.isSafeInteger(d.fee)||d.fee<0||d.fee>99999999||body.deliveryConfirmed!==true))throw Error('Confirma dirección, cobertura y tarifa del domicilio');
  Object.assign(next,{recipientName:name,recipientPhone:phone,delivery:d.delivery,address:d.delivery==='delivery'?address:'',deliveryFee:d.delivery==='delivery'?d.fee:0,payment:d.payment});
 }
 if(JSON.stringify(previous)===JSON.stringify(next))throw Error('No hay cambios en el pedido');
 return {previous,next};
}
function apply(order,next){
 const changedDelivery=order.delivery!==next.delivery||(order.address||'')!==next.address;
 const changedFee=(order.deliveryFee||0)!==next.deliveryFee;
 Object.assign(order,next);
 if(changedDelivery){
  for(const k of ['coords','km','routeProvider','deliverySurcharge','quoteAddress','autoQuoteOffered','courier','assignedAt','assignedBy'])delete order[k];
 }
 if(changedFee||changedDelivery){delete order.km;delete order.routeProvider;delete order.deliverySurcharge;order.deliveryPricingMode='manual';}
 if(next.delivery==='pickup'){delete order.address;delete order.coords;delete order.deliveryPricingMode;}
 // The WhatsApp chat identity never changes when the recipient telephone is edited.
 delete order.cash;
}
const paymentPending=p=>p?.next?.payment==='transfer'&&p.state==='accepted';
module.exports={details,apply,paymentPending};
