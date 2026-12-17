'use strict';
// Experimental adapter for synthetic transport injection only.
// An acknowledgement confirms transport, never that paper was physically printed.
const {createHash}=require('node:crypto');
function guardedPrinter({ledger,business,kind,transport}){
 if(!['pet','pos'].includes(kind)||typeof business!=='string'||!/^[a-z0-9_-]{1,80}$/i.test(business)||typeof transport!=='function')throw TypeError('Invalid lab printer');
 const expected=kind==='pos'?'order':'pet';
 return async function print(bytes,meta={}){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>65536||meta.kind!==expected||typeof meta.id!=='string'||!/^[a-z0-9-]{1,64}$/i.test(meta.id))throw Error('Only initial receipt in laboratory');
  const payload=Buffer.from(bytes),hash=createHash('sha256').update(payload).digest('hex');
  const claim=ledger.claim(['v1',business,kind,'initial-receipt',meta.id],['escpos-v1',hash]);
  if(!claim.dispatch){
   if(claim.state==='done')return {replayed:true,transportConfirmed:true};
   throw Error('Prior dispatch unresolved; inspect before retry');
  }
  try{await transport(payload,{kind:expected,id:meta.id});}
  catch{
   try{ledger.settle(claim.ticket,'uncertain');}catch{}
   throw Error('Transport result uncertain; no automatic retry');
  }
  // Never dispatch again if settling a successful transport fails.
  try{ledger.settle(claim.ticket,'done','transport-ack');}
  catch{throw Error('Ledger acknowledgement uncertain; no automatic retry');}
  return {replayed:false,transportConfirmed:true};
 };
}
module.exports={guardedPrinter};
