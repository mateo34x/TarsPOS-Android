'use strict';
const hasTransfer=o=>['transfer','mixed'].includes(o.payment);
function split(o,total){
 if(o.payment==='mixed'){
  const t=o.transferAmount;
  if(!Number.isSafeInteger(t)||t<=0||t>=total)throw Error('Monto de transferencia mixto inválido');
  return {cashAmount:total-t,transferAmount:t};
 }
 return {cashAmount:o.payment==='cash'?total:0,transferAmount:o.payment==='transfer'?total:0};
}
function validateMixed(total,transferAmount,cash){
 const p=split({payment:'mixed',transferAmount},total);
 if(!Number.isSafeInteger(cash)||cash<p.cashAmount||cash>99999999)throw Error('Efectivo insuficiente o inválido');
 return {...p,change:cash-p.cashAmount};
}
function received(o,total){
 if(o.payment!=='mixed')return o.amountReceived??(o.verified||o.cashCollectedAt?total:0);
 const p=split(o,total);
 return (o.verified?p.transferAmount:0)+(o.source==='pos'||o.cashCollectedAt?p.cashAmount:0);
}
module.exports={hasTransfer,split,validateMixed,received};
