'use strict';
// Only scheduling metadata; never infer a reservation or a price.
const {hourInput,dateInput}=require('./pet-management');
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const numbers={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12};
const number=x=>numbers[x]??Number(x);
const dateOK=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const scheduleText=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[¿?¡!.,]/g,' ').replace(/\s+/g,' ').trim();
function datePhrase(raw,today){
 const v=scheduleText(raw);
 const iso=v.match(/\b\d{4}-\d{2}-\d{2}\b/);if(iso)return dateOK(iso[0])?iso[0]:'';
 const m=v.match(new RegExp('\\b(\\d{1,2})\\s+de\\s+('+months.join('|')+')(?:\\s+(?:de|del)\\s+(\\d{4}))?\\b'));
 if(m){
  let y=m[3]||today.slice(0,4);
  let d=y+'-'+String(months.indexOf(m[2])+1).padStart(2,'0')+'-'+m[1].padStart(2,'0');
  if(!dateOK(d))return '';
  if(!m[3]&&d<today){d=String(Number(y)+1)+d.slice(4);if(!dateOK(d))return '';}
  return d;
 }
 if(/\bpasado manana\b/.test(v))return shift(today,2);
 // Do not confuse "de la mañana" with tomorrow.
 if(/\bmanana\b/.test(v.replace(/\b(?:de la|por la|en la) manana\b/g,'')))return shift(today,1);
 if(/\bhoy\b/.test(v))return today;
 const days=['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
 const named=v.match(/(?:^|\b(?:el|del|este|proximo) )(?:(?:proximo|este) )?(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/);
 if(named){const weekday=new Date(today+'T00:00:00Z').getUTCDay();const delta=(days.indexOf(named[1])+7-weekday)%7;return shift(today,delta||7);}
 return '';
}
function times(raw){
 const v=scheduleText(raw),out=[];
 const re=/\b(?:a las?|alas)\s+(\d{1,2}|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?::(\d{2}))?(?:\s*(?:y\s+(media|cuarto)))?\s*(?:(de la manana|de la tarde|de la noche|am|pm|a m|p m))?\b/g;
 for(const m of v.matchAll(re)){
  const h=number(m[1]),min=m[2]??(m[3]==='media'?'30':m[3]==='cuarto'?'15':undefined),p=m[4]||'';
  const value=(!p&&!m[2]&&h<=12)?'':hourInput(String(h)+(min!==undefined?':'+min:'')+(p?' '+p:''));
  out.push({hour:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)?value:'',raw:m[0]});
 }
 if(!out.length&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v))out.push({hour:v,raw:v});
 return out;
}
function parseBooking(raw,today,assisted=false){
 const v=scheduleText(raw);
 if((!assisted&&!/\b(?:agendar|agenda|reservar|reserva|solicitar|sacar|programar|cita|turno|cupos?|peluquear|motilar|banar)\b/.test(v))||/\b(?:cancelar|reagendar|reprogramar|cambiar|anular|mis citas|mi cita|no quiero|no necesito|no puedo)\b/.test(v))return null;
 const c=v.match(/\b(\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+(?:perrit[oa]s?|perr[oa]s?|peludit[oa]s?|mascotas?|gatit[oa]s?|gat[oa]s?|animales?)\b/);
 const breed=v.match(/\b(\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(?:cocker(?: spaniel)?s?|schnauzers?|poodles?|caniches?|labradores?|golden(?: retriever)?s?|bulldogs?|beagles?|yorkshires?|chihuahuas?|mestiz[oa]s?|shih tzus?|huskys?|pugs?|pomeranias?|border collies?)\b/);
 const singular=/\b(?:mi|un|una) (?:perrit[oa]|perr[oa]|gatit[oa]|gat[oa]|peludit[oa]|mascota)\b/.test(v)&&!/\b(?:mascotas|perritos|perros|gatos|otro|otra|ambos|cada)\b/.test(v);
 const explicit=c?number(c[1]):breed?number(breed[1]):singular?1:null;
 const hs=times(v);
 const date=datePhrase(v,today);
 const count=explicit??(hs.length>1?hs.length:null);
 if(count!==null&&(!Number.isInteger(count)||count<1||count>6))return {unsupported:true};
 if(!count&&!date&&!hs.length)return null;
 // A single shared date may be used for all hours. Multiple dates are
 // intentionally clarified rather than silently associating them incorrectly.
 const dateMentions=[...v.replace(/\b(?:de la|por la|en la) manana\b/g,'').matchAll(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)|pasado manana|manana|hoy)\b/g)];
 const multiDate=dateMentions.length>1;
 const separate=hs.length>1||(count>1&&/\b(?:uno|una|el otro|la otra) a las?\b/.test(v))||/\b(?:horarios? distintos?|horarios? diferentes?|por separado|cada uno a)\b/.test(v);
 const requests=separate&&count?Array.from({length:count},(_,i)=>({date:multiDate?'':date,hour:hs.length<=count?hs[i]?.hour||'':''})):null;
 return {count,date:multiDate?'':date,hour:!separate&&hs.length===1?hs[0].hour:'',separate,requests,needsClarification:multiDate||hs.some(x=>!x.hour)||(separate&&hs.length!==count)};
}
function dateAnswer(raw,today){const direct=dateInput(raw,today,shift);return dateOK(direct)?direct:datePhrase(raw,today);}
function hourAnswer(raw){const direct=hourInput(raw);if(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(direct))return direct;const hs=times(raw);return hs.length===1?hs[0].hour:'';}
// AI sees only a narrow scheduling vocabulary, never the original dates,
// hours, contact details, pet names or arbitrary digits. Local hints are retained.
function intentProjection(raw,today){
 const p=parseBooking(raw,today,true);if(!p||p.unsupported||typeof raw!=='string'||raw.length>320||/[\n@]|\b(?:https?|www|cedula|c[eé]dula|direccion|direcci[oó]n|calle|carrera|telefono|tel[eé]fono|celular|transferencia|comprobante|contrase[nñ]a|tarjeta|cuenta|me llamo|mi nombre)\b/i.test(raw))return '';
 if(!p.date&&!p.hour&&!p.requests?.some(x=>x.date||x.hour))return '';
 const words=new Set('quisiera quiero deseo necesito puedo podemos pueden podria podria llevar traer dejar sacar tener pedir hacer apartar agendar reservar programar turno cita servicio espacio cupo disponibilidad disponible perrito perritos perrita perritas perro perros perra perras mascota mascotas peludito peluditos peluda peludo gato gatos gatito gatitos bano banar corte peluqueria peluquear motilar para con y uno una otro otra ambos cada separado diferentes horario horarios en el la los las'.split(' '));
 const kept=scheduleText(raw).match(/[a-z]+/g)?.filter(w=>words.has(w))||[];
 if(kept.length<2)return '';
 return kept.join(' ')+' fecha u horario indicado';
}
function hourChoices(raw){
 const candidates=times(raw);
 if(candidates.length!==1||candidates[0].hour)return [];
 const h=candidates[0].raw.match(/^a las? (\d{1,2}|[a-z]+)(?: |$)/)?.[1];
 const hour=number(h);
 if(!Number.isInteger(hour)||hour<1||hour>12)return [];
 const min=/y media/.test(candidates[0].raw)?'30':/y cuarto/.test(candidates[0].raw)?'15':'00';
 return [hour%12,hour%12+12].map(v=>String(v).padStart(2,'0')+':'+min);
}
module.exports={parseBooking,dateAnswer,hourAnswer,hourChoices,intentProjection};
