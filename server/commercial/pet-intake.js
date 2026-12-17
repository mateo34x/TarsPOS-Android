'use strict';

const {norm,phone}=require('./pet-management');
const {dateAnswer,hourAnswer,hourChoices,parseBooking}=require('./pet-booking');
const words=s=>norm(s).match(/[a-z0-9]+/g)||[];
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const includes=(tokens,phrase)=>tokens.some((_,i)=>same(tokens.slice(i,i+phrase.length),phrase));
const clauses=s=>s.split(/[,;\n]+|\s+(?=y (?:quiero|necesito|mi |es ))/i).map(t=>t.trim()).filter(Boolean);
const fieldName=/^[\p{L}][\p{L} .’'-]{1,79}$/u;
const sexes={m:'M',f:'F',macho:'M',hembra:'F',masculino:'M',femenino:'F'};
const sizes={mini:'Mini',pequeno:'Pequeño',pequena:'Pequeño',mediano:'Mediano',mediana:'Mediano',grande:'Grande',gigante:'Gigante'};
const species={perro:'dog',perra:'dog',perrito:'dog',perrita:'dog',canino:'dog',canina:'dog',gato:'cat',gata:'cat',gatito:'cat',gatita:'cat',felino:'cat',felina:'cat'};
const sex=raw=>Object.hasOwn(sexes,norm(raw))?sexes[norm(raw)]:'';
const clearPatterns={
 phone:/\b(?:me equivoque (?:de|con el)|(?:quiero )?cambiar|corrige) (?:mi |el )?(?:telefono|celular|numero)(?: de contacto)?$/,
 owner:/\b(?:me equivoque de|(?:quiero )?cambiar|corrige) (?:mi |el )?nombre(?: del cliente)?$/,
 observations:/\b(?:quiero cambiar|cambia|corrige|modifica) (?:las? )?observaciones(?: del? (?:corte|bano|servicio))?$/
};

function extractIntake(raw,services,today){
 const source=String(raw||'').normalize('NFC').trim().slice(0,1500);
 const n=norm(source),patch={},conflicts=new Set();
 const result={patch,clear:[],schedule:{},replacement:false};
 if(!source||/[¿?]/.test(source))return result;
 const set=(k,v)=>{
  if(v===undefined||v===''||conflicts.has(k))return;
  if(Object.hasOwn(patch,k)&&JSON.stringify(patch[k])!==JSON.stringify(v)){delete patch[k];conflicts.add(k);}
  else patch[k]=v;
 };
 const named=(k,v)=>{
  v=(v||'').trim();
  if(fieldName.test(v)&&!/^(?:otro|otra|un nuevo|una nueva|quiero|necesito|un perro|una perra)\b/.test(norm(v)))set(k,v);
 };
 for(const [k,re] of Object.entries(clearPatterns))if(re.test(n))result.clear.push(k);
 const parts=clauses(source.replace(/\s+sino(?: que)?\s+/giu,', ').replace(/(\bno es para [^,;\n]+?)\s+(?=es para\b)/giu,'$1, '));
 const affirmative=parts.filter(part=>!/^no\b/i.test(part));
 const rejectedPets=parts.some(part=>/^no es para\b/i.test(part));
 const singularCorrection=parts.some(part=>/^no (?:son|eran)\b/i.test(part))&&affirmative.some(part=>/^(?:es|sera) un[oa]$/i.test(part));
 if(singularCorrection)result.count=1;
 const corrected=affirmative.join(', ');
 for(const part of affirmative){
  const partNorm=norm(part),tokens=words(part);
  // Explicit singular animal + breed + name in one conversational clause.
  const profile=part.match(/^(?:(?:quiero|quisiera|necesito|deseo)(?: (?:agendar|reservar|solicitar))?(?: (?:una cita|un turno|un servicio))?\s+(?:para\s+)?|(?:es )?para\s+)?(?:un|una|mi|el|la)\s+(perr[oa]|perrit[oa]|gat[oa]|gatit[oa])(?:\s+(?:de raza\s+)?([\p{L}][\p{L} -]{0,49}?))?\s+(?:(?:y|que)\s+)?se llama\s+([\p{L}][\p{L} .’'-]{1,79})$/iu);
  if(profile){
   set('species',species[norm(profile[1])]);
   if(profile[2])named('breed',profile[2]);
   named('pet',profile[3]);
   if(!result.count)result.count=1;
   continue;
  }

  const selected=part.match(/^(?:mejor |cambia(?:lo)? )?(?:es )?para ([\p{L}][\p{L} .’'-]{1,79})$/iu);
  if(selected&&!/\b(?:manana|hoy|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(norm(selected[1]))){
   named('pet',selected[1]);result.replacement=rejectedPets||!!patch.pet;continue;
  }
  if(singularCorrection&&/^(?:es|sera) un[oa]$/i.test(part))continue;
  const owner=part.match(/^(?:mi nombre es|me llamo|nombre del cliente\s*:)\s*(.+)$/iu);
  if(owner){named('owner',owner[1]);continue;}
  const contact=part.match(/^(?:(?:mi |el )?(?:tel[eé]fono|celular|n[uú]mero de contacto)(?:\s*:|(?: correcto)? es))\s*(.+)$/iu);
  if(contact){set('phone',phone(contact[1]));continue;}
  const pet=part.match(/^(?:(?:y )?(?:mi |el )?(?:(?:perr[oa]|perrit[oa]|gat[oa]|gatit[oa]|mascota) )?se llama|nombre de la mascota\s*:)\s*(.+)$/iu);
  if(pet){named('pet',pet[1]);for(const w of tokens.slice(0,-1))if(Object.hasOwn(species,w)){set('species',species[w]);break;}continue;}
  const observations=part.match(/^observaciones(?: del corte| del servicio)?\s*[:=]\s*(.+)$/iu);
  if(observations){set('observations',observations[1].slice(0,500));continue;}
  if(!/^(?:esto|ese|esa|eso)\b/.test(partNorm)&&sex(part))set('sex',sex(part));
  if(Object.hasOwn(sizes,partNorm))set('size',sizes[partNorm]);
  const body=part.match(/^(?:es(?: (?:un|una|de raza))?|de raza|raza\s*:)\s+(.+)$/iu);
  if(body){
   const descriptors=body[1].split(/\s+(?:y|o)\s+/i).flatMap(segment=>segment.split(/\s+/));
   for(const value of descriptors){
    const w=norm(value);
    if(Object.hasOwn(sexes,w))set('sex',sexes[w]);
    if(Object.hasOwn(sizes,w))set('size',sizes[w]);
    if(Object.hasOwn(species,w))set('species',species[w]);
   }
   const breed=descriptors.filter(w=>![sexes,sizes,species].some(dict=>Object.hasOwn(dict,norm(w)))).join(' ');
   if(breed)named('breed',breed);
  }
  const serviceInput=tokens.slice(0,tokens.indexOf('sin')<0?tokens.length:tokens.indexOf('sin'));
  if(/\b(?:quiero|necesito|deseo|prefiero|solo|solamente|servicio|mejor|cambia)\b/.test(partNorm)||services.some(s=>same(serviceInput,words(s.name)))){
   const matches=services.filter(s=>includes(serviceInput,words(s.name))).sort((a,b)=>words(b.name).length-words(a.name).length);
   if(matches.length&&(!matches[1]||words(matches[0].name).length>words(matches[1].name).length))set('service',matches[0]);
  }
 }
 const date=dateAnswer(corrected,today),hour=hourAnswer(corrected);
 const plan=parseBooking(corrected,today,true);
 if(plan?.unsupported)result.invalidCount=true;
 if(!result.count&&plan?.count&&(!result.replacement)&&(!/\b(?:es un|es una)\b/.test(n)||/\b(?:mi|son|para)\b/.test(n)))result.count=plan.count;
 if(plan?.separate){result.separate=true;result.requests=plan.requests;}
 else{
  if(date)result.schedule.date=date;
  if(hour)result.schedule.hour=hour;
  else{const options=hourChoices(corrected);if(options.length)result.ambiguousHour=options;}
 }
 const labels={pet:'mascota',owner:'cliente',breed:'raza',sex:'sexo',size:'tamaño',species:'especie',service:'servicio',phone:'teléfono',observations:'observaciones'};
 if(conflicts.size){result.invalid=[...conflicts].map(k=>labels[k]||k);for(const key of Object.keys(patch))delete patch[key];result.schedule={};}
 result.correction=result.replacement||result.clear.length>0||/\b(?:mejor|correct[oa]|corrige|cambia|equivoque|solo quiero|no es|es para otr[oa]|registrar otra mascota)\b/.test(n)||/[,;]\s*no\b/i.test(source);
 return result;
}
module.exports={extractIntake,sex};
