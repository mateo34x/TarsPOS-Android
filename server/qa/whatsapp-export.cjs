'use strict';
// Offline reader for a private WhatsApp export. Do not extract attachments, log
// the transcript or pass the file to an external service.
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
function readCase(file){
 const zip=path.resolve(file);
 const unzip=(...args)=>{
  try{return execFileSync('unzip',args,{encoding:'utf8',maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});}
  catch{throw Error('No se pudo leer la exportación privada con unzip');}
 };
 const entries=unzip('-Z1',zip).split(/\r?\n/).filter(name=>/\.txt$/i.test(name)&&!name.includes('__MACOSX'));
 const entry=entries.find(name=>/(?:^|\/)_(?:chat)\.txt$/i.test(name))||(entries.length===1&&entries[0]);
 if(!entry||/[?*\[\]]/.test(entry))throw Error('Se requiere un único chat .txt de WhatsApp');
 const rows=[];
 for(const line of unzip('-p',zip,entry).replace(/[\u200e\u200f\ufeff]/g,'').split(/\r?\n/)){
  // Both "[dd/mm/yy, time] A: ..." and "dd/mm/yy, time - A: ...".
  const stamp=/^\[?\d{1,4}[./-]\d{1,2}[./-]\d{1,4},?\s+\d{1,2}:\d{2}(?::\d{2})?[^\]\n-]{0,16}(?:\]\s*|\s*-\s*)/.exec(line);
  if(!stamp){if(rows.length)rows.at(-1).body+='\n'+line;continue;}
  const message=/^(.{1,100}?):\s+(.*)$/.exec(line.slice(stamp[0].length));
  if(message)rows.push({from:message[1],body:message[2]});
 }
 const start=rows.findIndex(r=>fold(r.body).includes('te gustaria conocer nuestro menu o realizar un pedido'));
 if(start<1)throw Error('No se identificó el saludo y su mensaje entrante');
 const bot=rows[start].from,customer=rows[start-1].from;
 const firstFailure=rows.findIndex((r,i)=>i>start&&r.from===bot&&/no te entendi/.test(fold(r.body)));
 if(firstFailure<0||customer===bot)throw Error('Revisar límites del caso, no se encontró la respuesta final');
 // Include the subsequent question and repeated clarification, if present.
 const followup=rows[firstFailure+1],reply=rows[firstFailure+2];
 const repeated=followup?.from===customer&&reply?.from===bot&&/no te entendi/.test(fold(reply.body));
 const scene=rows.slice(start-1,firstFailure+(repeated?3:1));
 const inbound=scene.filter(r=>r.from===customer).map(r=>r.body.trim());
 if(inbound.length<3||inbound.length>25)throw Error('Revisar número de turnos de la exportación');
 return inbound;
}
module.exports={readCase};
