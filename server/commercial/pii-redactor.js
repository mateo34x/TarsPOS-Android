'use strict';
// Capa de privacidad reversible independiente del motor conversacional.
// No clasifica intenciones, no decide herramientas ni modifica el flujo del Runtime.
// Sustituye datos personales (PII) mediante escaneo acotado por fronteras de cláusula
// para preservar productos, cantidades, precios, métodos de pago y contexto comercial.
// Los equivalentes viven únicamente en memoria por llamada; nunca se persisten ni cachean.

const fold=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

const TOKEN_RE=/\[(?:dato|nombre|telefono|direccion|correo|id|ubicacion)_\d+\]/g;
const IS_TOKEN=s=>/^\[(?:dato|nombre|telefono|direccion|correo|id|ubicacion)_\d+\]$/.test(s);

// Palabras de enlace, comerciales o de cierre que NUNCA forman parte de un nombre personal.
const NAME_STOP=new Set((
 'y e o u ni pero sino que porque aunque ademas tambien luego despues entonces pues ' +
 'quiero queria quisiera necesito necesitaria deseo pido pedir pide manda mandame mande mandar ' +
 'envia enviame envie enviar trae traeme traiga dame deme regala regalame ' +
 'voy vamos puedo podria puede pueden necesito tengo ' +
 'pago paga pagar pagaria pagando abono abonar cancelar cancela cancelo ' +
 'efectivo transferencia transferir transfiere mixto nequi daviplata bancolombia pse tarjeta ' +
 'domicilio entrega entregar envio recoger recojo recogida retirar retiro llevar punto local ' +
 'vivo estoy quedo queda quedamos ' +
 'mi mis tu tus su sus el la los las un una unos unas este esta estos estas ese esa ' +
 'dos tres cuatro cinco seis siete ocho nueve diez media medio ' +
 'con sin por para en a al del de hacia hasta desde entre sobre ' +
 'cel celular tel telefono numero nro whatsapp wsp correo email dir direccion direcion ' +
 'calle cl cll cra cr kra carrera av avenida tv transversal dg diagonal mz manzana ' +
 'casa apto apartamento torre bloque interior int piso barrio brr br vereda conj conjunto edif edificio ' +
 'obs observacion observaciones nota notas ' +
 'porfa porfavor favor gracias grax listo vale bueno okey ok hola buenas buenos hey saludos ' +
 'hoy manana ayer ahora ya mas menos otro otra otros otras mismo misma ' +
 'cambiar cambio corregir corrijo correccion quitar quita agregar agrega anadir ' +
 'mejor solo solamente aparte igual ' +
 'poca poco bastante bien mal mucho mucha muchos muchas ' +
 'no si claro dale ' +
 'cuanto cuantos cuanta cuantas donde como cuando cual cuales ' +
 'menu carta catalogo precio precios costo total estado pedido orden cita reserva ' +
 'arroz arroces pollo carne cerdo res pescado camaron combo bebida gaseosa jugo agua ' +
 'almuerzo comida cena desayuno sopa ensalada papa papas porcion personal mediano mediana grande familiar ' +
 'sencillo especial cebolla picante sal salsa cubiertos ' +
 'parce amigo amiga vecino vecina jefe'
).split(/\s+/));

// Conectores que pueden aparecer dentro de apellidos compuestos ("de la Cruz") SOLO si les sigue otro token de nombre.
const NAME_LINK=new Set(['de','del','la','las','los']);

// Palabras que inician una cláusula comercial o de otro campo (detienen el escaneo de direcciones).
const ADDR_CLAUSE_STOP=new Set((
 'pago paga pagar pagaria pagando abono abonar ' +
 'efectivo transferencia transferir transfiere mixto nequi daviplata bancolombia pse tarjeta ' +
 'quiero queria quisiera necesito necesitaria deseo pido pedir ' +
 'manda mandame envie enviame traeme dame deme ' +
 'tel telefono cel celular whatsapp wsp correo email ' +
 'nombre recibe recoge ' +
 'porfa porfavor favor gracias grax listo vale ok okey ' +
 'obs observacion observaciones nota notas ' +
 'sin mejor corrijo correccion cambiar cambio ' +
 'cuanto donde como cuando'
).split(/\s+/));

// Tras un conector ("y", "e", "pero"...), estas palabras confirman que terminó la dirección y empezó otra cláusula.
const ADDR_AFTER_CONJ_STOP=new Set([
 ...ADDR_CLAUSE_STOP,
 'mi','soy','me','para','en','a','con','no','si','el','la','un','una','dos','tres','cuatro','cinco','ya','luego','despues'
]);

const CONJ=new Set(['y','e','pero','ademas','tambien','luego','despues','entonces']);
const MI_PII=new Set(['tel','telefono','cel','celular','numero','nro','whatsapp','wsp','correo','email','nombre','dir','direccion','direcion']);
const PARA_NON_NAME=new Set(['llevar','recoger','domicilio','pagar','hoy','manana','ya','ahora','mi','nosotros','el','la','los','las','un','una','dos','tres','cuatro','cinco','esta','este','ese','esa']);

function extractCatalogWords(view){
 const words=new Set();
 const cat=view?.state?.catalog;
 if(Array.isArray(cat)){
  for(const item of cat){
   if(!item||typeof item.name!=='string')continue;
   for(const w of fold(item.name).split(/[^a-z0-9]+/)){
    if(w.length>=3)words.add(w);
   }
  }
 }
 return words;
}

function createPiiRedactor({catalogWords=new Set()}={}){
 const vault=new Map(),byKey=new Map(),known=[];
 let seq=0;

 const put=(kind,value)=>{
  const v=String(value??'').trim();
  if(!v)return '';
  const key=v.normalize('NFC').toLowerCase();
  if(byKey.has(key))return byKey.get(key);
  const token='['+kind+'_'+(++seq)+']';
  vault.set(token,v);
  byKey.set(key,token);
  return token;
 };

 const remember=(kind,value)=>{
  const v=String(value??'').trim();
  if(!v||v.length<2)return;
  const token=put(kind,v);
  const normalized=v.normalize('NFC');
  if(!known.some(k=>k.val.toLowerCase()===normalized.toLowerCase()))known.push({val:normalized,token});
 };

 const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

 const tokenize=str=>{
  const out=[];
  const re=/\S+/g;
  let m;
  while((m=re.exec(str)))out.push({raw:m[0],start:m.index,end:m.index+m[0].length});
  return out;
 };

 const stripEdgePunct=w=>w.replace(/^[,;:.!?¿¡("'«]+|[,;:.!?¿¡)"'»]+$/g,'');

 function isNameWord(rawWord,allowCatalog=false){
  if(!rawWord||IS_TOKEN(rawWord))return false;
  if(/[0-9]/.test(rawWord))return false;
  const clean=stripEdgePunct(rawWord);
  if(!clean||clean.length<2)return false;
  if(!/^[\p{L}'-]+$/u.test(clean))return false;
  const f=fold(clean);
  if(NAME_STOP.has(f))return false;
  if(!allowCatalog&&catalogWords.has(f))return false;
  return true;
 }

 // Escanea entre 1 y 4 tokens de nombre desde startIdx, deteniéndose en puntuación o palabras comerciales.
 function scanNameEnd(text,startIdx,maxWords=4,allowCatalog=false){
  const slice=text.slice(startIdx);
  const toks=tokenize(slice);
  let count=0,lastEnd=-1;
  for(let i=0;i<toks.length&&count<maxWords;i++){
   const t=toks[i];
   if(i>0&&/[\n]/.test(text.slice(toks[i-1].end,t.start)))break;
   if(IS_TOKEN(t.raw))break;
   const hasLeadPunct=/^[,;:.!?¿¡(\/"']/.test(t.raw);
   if(hasLeadPunct)break;
   const clean=stripEdgePunct(t.raw);
   const f=fold(clean);
   if(i>0&&NAME_LINK.has(f)){
    // Permitir "de la Cruz" solo si el siguiente token es realmente un nombre.
    const next=toks[i+1];
    if(next&&isNameWord(next.raw,allowCatalog)){continue;}
    if(next&&NAME_LINK.has(fold(stripEdgePunct(next.raw)))&&toks[i+2]&&isNameWord(toks[i+2].raw,allowCatalog)){continue;}
    break;
   }
   if(!isNameWord(t.raw,allowCatalog))break;
   count++;
   lastEnd=startIdx+t.start+t.raw.replace(/[,;:.!?¿¡)"'»]+$/g,'').length;
   if(/[,;:.!?¿¡)"'»]$/.test(t.raw))break;
  }
  return count>0?lastEnd:-1;
 }

 // Escanea una dirección (números, #, barrio, apto, referencias) sin tragarse cláusulas de pago, pedido o teléfono.
 function scanAddressEnd(text,startIdx){
  const slice=text.slice(startIdx);
  const toks=tokenize(slice);
  let count=0,lastEnd=-1;
  for(let i=0;i<toks.length&&count<14;i++){
   const t=toks[i];
   if(i>0&&/\n/.test(text.slice(toks[i-1].end,t.start)))break;
   if(IS_TOKEN(t.raw))break;
   const rawClean=stripEdgePunct(t.raw);
   const f=fold(rawClean);
   const next=toks[i+1]?fold(stripEdgePunct(toks[i+1].raw)):'';
   if(i>0){
    if(ADDR_CLAUSE_STOP.has(f))break;
    if(f==='mi'&&MI_PII.has(next))break;
    if(f==='para'&&PARA_NON_NAME.has(next))break;
    if(CONJ.has(f)){
     // "Calle 10 #20-30 y pago en efectivo" -> detener antes de "y".
     if(!next||ADDR_AFTER_CONJ_STOP.has(next)||IS_TOKEN(toks[i+1]?.raw||''))break;
    }
   }
   count++;
   lastEnd=startIdx+t.start+t.raw.replace(/[,;:.!?¿¡)"'»]+$/g,'').length;
   // Detener si el token termina en coma, punto y coma o salto de línea (ej: "Calle 10 #20-30, mi teléfono...").
   if(/[,;)\n]$/.test(t.raw))break;
  }
  return count>0?lastEnd:-1;
 }

 function replaceByScanner(text,triggerRe,scanFn,kind){
  let out='',pos=0,m;
  triggerRe.lastIndex=0;
  while((m=triggerRe.exec(text))){
   const valStart=m.index+m[0].length;
   const valEnd=scanFn(text,valStart);
   if(valEnd>valStart){
    const val=text.slice(valStart,valEnd).trim();
    if(val&&!IS_TOKEN(val)){
     out+=text.slice(pos,valStart)+put(kind,val);
     pos=valEnd;
     triggerRe.lastIndex=valEnd;
     continue;
    }
   }
   out+=text.slice(pos,valStart);
   pos=valStart;
  }
  return out+text.slice(pos);
 }

 const redactText=raw=>{
  let text=String(raw??'').normalize('NFC').slice(0,1500);
  if(!text)return text;

  // 1. Valores ya conocidos del borrador actual (de mayor a menor longitud).
  for(const {val,token} of [...known].sort((a,b)=>b.val.length-a.val.length)){
   // Match complete known values only. Unicode letters, marks, digits and underscores
   // delimit words; the underscore also protects previously emitted placeholders.
   // NFC aligns canonically equivalent accents without conflating different names.
   text=text.replace(new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])'+esc(val)+'(?![\\p{L}\\p{M}\\p{N}_])','giu'),token);
  }

  // 2. Correos electrónicos.
  text=text.replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,m=>put('correo',m));

  // 3. Coordenadas escritas en texto (lat, lng con >= 4 decimales).
  text=text.replace(/(?<!\d)-?\d{1,2}\.\d{4,}\s*[,;]\s*-?\d{1,3}\.\d{4,}(?!\d)/g,m=>put('ubicacion',m));

  // 4. Teléfonos y JIDs de WhatsApp (evita confundir precios como $36.000, 5000, 41000, 50000).
  text=text.replace(/\b\d{5,24}@(?:s\.whatsapp\.net|lid)\b/g,m=>put('telefono',m));
  text=text.replace(/(\b(?:tel[eé]fono|telefono|celular|tel|cel|whatsapp|wsp|n[uú]mero(?:\s+de\s+contacto)?|nro\.?)\s*(?::|\s+(?:es|ser[ií]a))?\s*)(\+?\d[\d\s().-]{6,16}\d)\b/giu,(_m,lbl,num)=>{
   const digits=num.replace(/\D/g,'');
   return digits.length>=7?lbl+put('telefono',num.trim()):_m;
  });
  text=text.replace(/(?<!\d)(?:\+?57[\s.-]?)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g,m=>put('telefono',m));
  text=text.replace(/(?<!\d)(?:\+?\d[\d\s().-]{9,15}\d)(?!\d)/g,m=>{
   const digits=m.replace(/\D/g,'');
   return digits.length>=10&&digits.length<=15?put('telefono',m):m;
  });

  // 5. Identificadores de pedido/cita/reserva (exige al menos un dígito para no alterar palabras como "agrega").
  text=text.replace(/\b(?:pedido|orden|cita|reserva)\s*(?:(?:n[uú]mero|nro\.?)\s*)?(?:#|c[oó]digo\s*)?((?=[A-Z0-9-]*\d)[A-Z0-9-]{4,})\b/giu,(_m,id)=>'solicitud '+put('id',id));

  // 6. Campos de formulario con etiqueta explícita (acotados por frontera de cláusula).
  text=replaceByScanner(text,/(?:^|[\n,;]\s*)(?:nombre|cliente|recibe|recoge)\s*:\s*/giu,(t,i)=>scanNameEnd(t,i,5,true),'nombre');
  text=replaceByScanner(text,/(?:^|[\n,;]\s*)(?:direcci[oó]n|direccion|dir\.?)\s*:\s*/giu,scanAddressEnd,'direccion');
  text=text.replace(/((?:documento|c[eé]dula|cedula|cc)\s*:\s*)(\d[\d.\s-]{4,14}\d)/giu,(_m,lbl,v)=>lbl+put('dato',v.trim()));

  // 7. Direcciones naturales con frase introductoria ("vivo en", "entregar en", "mi dirección es").
  text=replaceByScanner(text,/\b(?:vivo\s+en|entregar\s+en|entrega\s+en|env[ií]a(?:r|lo|me)?\s+a|mandar\s+a|mi\s+direcci[oó]n\s+(?:es|ser[ií]a))\s+/giu,scanAddressEnd,'direccion');

  // 8. Direcciones que comienzan directamente con nomenclatura vial + número ("Calle 10 #20-30...", "cra 45 #12-30...").
  {
   const streetRe=/\b(?:calle|cll?\.?|carrera|cra?\.?|kra\.?|avenida|av\.?|transversal|tv\.?|diagonal|dg\.?|manzana|mz\.?)(?=\s+\d)/giu;
   let out='',pos=0,m;
   while((m=streetRe.exec(text))){
    const end=scanAddressEnd(text,m.index);
    if(end>m.index){
     const val=text.slice(m.index,end).trim();
     out+=text.slice(pos,m.index)+put('direccion',val);
     pos=end;
     streetRe.lastIndex=end;
    }
   }
   text=out+text.slice(pos);
  }

  // 9. Nombres introducidos en lenguaje natural (incluye minúsculas y "soy", "me llamo", "a nombre de", "preguntar por").
  text=replaceByScanner(text,/\b(?:me\s+llamo|mi\s+nombre\s+(?:es|ser[ií]a)|puedes\s+llamarme|ll[aá]mame|le\s+habla|habla\s+con|soy|a\s+nombre\s+de|nombre\s+de|preguntar\s+por)\s+/giu,(t,i)=>scanNameEnd(t,i,4,true),'nombre');

  // 10. "para <Nombre>" solo si NO es una frase comercial ("para llevar", "para recoger", "para hoy", etc.).
  text=replaceByScanner(text,/\bpara\s+/giu,(t,i)=>{
   const toks=tokenize(t.slice(i));
   if(!toks.length)return -1;
   const firstFold=fold(stripEdgePunct(toks[0].raw));
   if(PARA_NON_NAME.has(firstFold)||NAME_STOP.has(firstFold)||catalogWords.has(firstFold))return -1;
   return scanNameEnd(t,i,3);
  },'nombre');

  // 11. Nombre sin etiqueta justo antes de un marcador de teléfono (ej: "Mateo Perez [telefono_1]").
  text=text.replace(/(^|\n)(\s*)([\p{L}'-]+(?:\s+[\p{L}'-]+){1,3})(?=\s+\[telefono_\d+\])/gu,(m,nl,sp,phrase)=>{
   const parts=phrase.split(/\s+/);
   if(parts.every(p=>isNameWord(p)))return nl+sp+put('nombre',phrase);
   return m;
  });

  return text;
 };

 const restoreStr=(str,stripUnknown=false)=>{
  let out=str.replace(TOKEN_RE,tok=>vault.has(tok)?vault.get(tok):stripUnknown?'':tok);
  if(stripUnknown&&out!==str){
   out=out.replace(/\s{2,}/g,' ').replace(/\s+([,.;:!?])/g,'$1').trim();
  }
  return out;
 };

 const restore=(val,stripUnknown=false)=>{
  if(typeof val==='string')return restoreStr(val,stripUnknown);
  if(Array.isArray(val))return val.map(v=>restore(v,stripUnknown));
  if(val&&typeof val==='object'){
   const out={};
   for(const [k,v] of Object.entries(val))out[k]=restore(v,stripUnknown);
   return out;
  }
  return val;
 };

 const redactResultObj=obj=>{
  if(!obj||typeof obj!=='object')return obj;
  const out={...obj};
  for(const k of ['say','info','error','userSay'])if(typeof out[k]==='string')out[k]=redactText(out[k]);
  if(out.result&&typeof out.result==='object')out.result=redactResultObj(out.result);
  return out;
 };

 const redactView=view=>{
  if(view.state&&typeof view.state==='object'&&view.state.draft&&typeof view.state.draft==='object'){
   for(const [k,kind] of [['name','nombre'],['recipientName','nombre'],['phone','telefono'],['recipientPhone','telefono'],['address','direccion']]){
    if(typeof view.state.draft[k]==='string')remember(kind,view.state.draft[k]);
   }
  }
  const projected=structuredClone(view);
  if(projected.message&&typeof projected.message==='object'&&typeof projected.message.text==='string')projected.message.text=redactText(projected.message.text);
  else if(typeof projected.message==='string')projected.message=redactText(projected.message);
  if(Array.isArray(projected.history))projected.history=projected.history.map(h=>h&&typeof h==='object'?{...h,text:redactText(h.text)}:h);
  if(projected.state&&typeof projected.state==='object'){
   if(projected.state.draft&&typeof projected.state.draft==='object'){
    for(const k of ['name','recipientName','phone','recipientPhone','address'])delete projected.state.draft[k];
    if(typeof projected.state.draft.observations==='string')projected.state.draft.observations=redactText(projected.state.draft.observations);
   }
   if(projected.state.pending&&typeof projected.state.pending.question==='string')projected.state.pending.question=redactText(projected.state.pending.question);
  }
  if(Array.isArray(projected.results))projected.results=projected.results.map(redactResultObj);
  return projected;
 };

 return {redactView,redactText,restore};
}

module.exports={createPiiRedactor,extractCatalogWords,TOKEN_RE};
