'use strict';

const normalize = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
// Normalize only for interpreting intent, never rewrite stored names, addresses or numbers.
function intentPhrase(input){
 return normalize(input).replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,' ')
  .replace(/^[\s¡¿]+|[\s.!?,;:]+$/g,'').replace(/\b(?:bnas|bns)\b/g,'buenas')
  .replace(/\b(?:xfa|xfavor|porfa|porfis)\b/g,'por favor')
  .replace(/\b(?:grax|grx|grcs)\b/g,'gracias')
  .replace(/\b(?:cel|celu|tel)\b/g,'telefono').replace(/\b(?:dir|direc)\b/g,'direccion')
  .replace(/\b(?:ubica|ubic)\b/g,'ubicacion').replace(/\b(?:q|ke)\b/g,'que')
  .replace(/\s+/g,' ').trim();
}
function conversationalIntent(input){
 const text=intentPhrase(input).replace(/[¡!¿?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
 const core=text.replace(/^(?:hola|buenas(?: tardes| noches)?|buenos dias) +(?=.+)/,'').replace(/ (?:por favor|gracias)$/,'').trim();
 // Anchored phrases only: never act on arbitrary embedded words or negations.
 if(/^(?:(?:me (?:puede[n]? )?(?:regala[n]?|manda[n]?|envia[n]?|comparte[n]?|pasa[n]?)|(?:puedo )?ver|(?:quiero|quisiera) (?:ver|conocer)) (?:el |la |su |tu )?(?:menu|carta|catalogo|lista de precios))$/.test(core))return 'menu';
 if(/^(?:como (?:va|sigue|esta) (?:lo mio|mi arroz|el arroz|mi pedido|el pedido)|(?:ya )?(?:esta|quedo) listo(?: mi pedido| el arroz)?|cuanto (?:se )?(?:demora|falta)(?: mi pedido| el pedido)?)$/.test(core))return 'como va mi pedido';
 if(/^(?:(?:me (?:puede[n]? )?(?:comunica[n]?|pasa[n]?|contacta[n]?)|(?:quiero|necesito|puedo|quisiera) hablar|hablar) con (?:alguien|(?:una|otra) persona|(?:un|el) (?:humano|asesor|encargado|administrador))|(?:necesito|quiero) (?:un asesor|atencion humana))$/.test(core))return 'quiero hablar con un humano';
 if(/^(?:ya no(?: muchas gracias)?|no muchas gracias|ya no voy a pedir|no voy a llevar nada)$/.test(text))return 'no nada gracias';
 if(/^(?:buenas|hola buenas|holi|holaa|buen dia|que tal)$/.test(text))return 'hola';
 if(/^(?:(?:ok|okey|listo|vale|dale) )?(?:gracias|muchas gracias)$/.test(text))return 'gracias';
 // A repeat purchase is a fresh request, not permission to clone or confirm a past sale.
 if(/^(?:(?:quiero|quisiera|necesito|deseo|me gustaria|puedo|podria|voy a|vamos a) )?(?:(?:volver a|regresar a) (?:pedir|comprar|ordenar|hacer un pedido)|(?:pedir|comprar|ordenar|hacer (?:un|el) pedido) (?:otra vez|de nuevo|nuevamente|una vez mas)|(?:hacer|realizar|colocar) (?:otro|un nuevo) pedido|repetir (?:mi|el|un) pedido|repetir (?:la compra|el arroz)|pedir (?:otro|un nuevo) arroz)$/.test(core))return 'quiero otro pedido';
 if(/^(?:(?:quiero|quisiera|necesito|me regala[n]?|me da[n]?|deme|dame) )?(?:otro|otra|un nuevo) (?:arroz|pedido|personal|media|grande)(?: mas)?$/.test(core))return core.replace(/^(?:me regala[n]?|me da[n]?|deme|dame) /,'quiero ').replace(/ mas$/,'');
 return null;
}
const words = ['','uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce','trece','catorce','quince','dieciseis','diecisiete','dieciocho','diecinueve','veinte','veintiuno','veintidos','veintitres','veinticuatro','veinticinco','veintiseis','veintisiete','veintiocho','veintinueve','treinta'];
const quantities = new Map(words.slice(1).map((word,i)=>[word,i+1]));
for (const word of ['un','una','otro','otra']) quantities.set(word,1);
const paymentRE = /\b(?:efectivo|efetivo|efec|efect|cash|contra\s*entrega|tra(?:ns|s)ferencia|transf|transfer|nequi|neky|daviplata|bancolombia)\b/g;
const paymentOnly=/^(?:mixto|pago mixto|efectivo y transferencia|transferencia y efectivo)$|^(?:(?:pago|pagare|voy a pagar)\s+(?:en|por|con)\s+|(?:en|por|con)\s+)?(?:efectivo|efetivo|efec|efect|cash|contra\s*entrega|tra(?:ns|s)ferencia|transf|transfer|nequi|neky|daviplata|bancolombia)(?: por favor)?$/i;
const clean = text => String(text ?? '').trim().replace(/^[\s:;,.–-]+|[\s;,.–-]+$/g,'').trim();
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function deliveryType(input, numeric = false) {
  const text=intentPhrase(input).replace(/\bpaso x\b/g,'paso por');
  if(/\b(?:no|tal vez|o|de pronto|quizas)\b/.test(text)||/[?¿]/.test(String(input)))return null;
  if (numeric&&text==='1') return 'delivery';
  if (numeric&&text==='2') return 'pickup';
  const delivery=/\b(?:domici(?:li|l)o|domi|me l[oa] pued[ea]n? traer|me l[oa] (?:trae[n]?|envia[n]?)|enviamel[oa]|a (?:mi|la) casa|para la casa)\b/.test(text);
  const pickup=/\b(?:recoj[oa]|reco[gj]er|recogida|paso por (?:el|ella)|paso a recoger|yo paso|en el local|en el punto|voy por (?:el|ella)|lo busco|para llevar)\b/.test(text);
  return delivery===pickup ? null : delivery?'delivery':'pickup';
}

function telephone(text) {
  const phone=clean(text).replace(/[\s()+-]/g,'').replace(/^57(?=\d{10}$)/,'');
  return /^\d{10}$/.test(phone)?phone:null;
}

function paymentMethod(text) {
  if(/^no\b/.test(normalize(text).trim()))return null;
  const methods=[...normalize(text).matchAll(paymentRE)].map(([value])=>/^(?:efe|cash|contra)/.test(value)?'cash':'transfer');
  return /\bmixto\b/.test(normalize(text))||new Set(methods).size===2?'mixed':new Set(methods).size===1?methods[0]:null;
}

function recipient(text) {
  const value=clean(text).normalize('NFC').replace(/\s+/g,' ');
  return value.length>=2&&value.length<=80&&/^\p{L}[\p{L} .’'-]*$/u.test(value)
    &&!/^\b(?:si|no|listo|perfecto|todo correcto|de acuerdo|esta bien|confirmo|efectivo|transferencia|nequi|daviplata|bancolombia|gracias|hola|buenas|adios|hasta luego|no se)\b/.test(normalize(value))?value:null;
}

function address(text) {
  const value=clean(text);
  if(/^(?:mi casa|mi domicilio|mi direccion|el local|en mi casa)$/.test(normalize(value)))return null;
  return value.length>=5&&value.length<=240&&( /\d/.test(value)||/\b(?:barrio|casa|sector|vereda|edificio|conjunto|frente|junto|esquina|diagonal)\b/.test(normalize(value)))?value.replace(/,\s*/g,' ').replace(/\s+/g,' '):null;
}

function productParser(catalog) {
  const names=new Map(),ambiguous=new Set();
  const dynamic=catalog.some(p=>typeof p.active==='boolean');
  const add=(name,i)=>{if(names.has(name)&&names.get(name)!==i)ambiguous.add(name);else names.set(name,i);};
  for(const [i,product] of catalog.entries()){
    if(product.active===false)continue;
    for(const value of [product.word,product.name].filter(Boolean)){
      const name=normalize(value);
      add(name,i);
      add(name.endsWith('l')?name+'es':name+'s',i);
      // Match a size only when it resolves to a single live rice product.
      // "personal" is ambiguous when two varieties share that size.
      const rice=name.match(/^arroz(?: (?:paisa|chino))? (personal|media|grande)$/);
      if(dynamic&&rice){
        add(rice[1],i);
        add(rice[1]+(rice[1]==='personal'?'es':'s'),i);
      }
      if(dynamic)continue;
      if(name==='media')for(const alias of ['mediana','medianas','mediano','medianos'])names.set(alias,i);
      if(name==='personal')for(const alias of ['persnal','pers','personalito','personalitos'])names.set(alias,i);
      if(name==='media')for(const alias of ['med','medita'])names.set(alias,i);
      if(name==='grande')for(const alias of ['gde','gr','grandecito'])names.set(alias,i);
    }
  }
  if(!names.size)return ()=>null;
  const alternatives=[...names.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|');
  const quantity=[...quantities.keys()].join('|');
  const pattern=new RegExp('(?:^|\\s)(?:(\\d{1,3}|'+quantity+')\\s+(?:x\\s+)?)?(?:(?:arroz|arroces)\\s+(?:(?:paisa|chino)s?\\s+)?)?('+alternatives+')(?=\\s|$)','g');
  return input=>{
    const text=intentPhrase(input).replace(/[.,]/g,' ').replace(/\b(\d{1,2})x(?=\s|[a-z])/g,'$1 x ').replace(/\b(\d{1,2})(?=pers\b|med\b|gde\b)/g,'$1 ').replace(/\s+/g,' ').trim();
    if(!text||/[?¿]/.test(String(input))||/\b(?:sin|quitar|precio|cuesta|cuanto|o|mitad|no)\b/.test(text))return null;
    const candidate=text.replace(/\b(?:hola|buenas|quiero|quisiera|deseo|necesito|me gustaria|me regalas|me regala|regalame|regalenme|me da|me das|me vende|me vendes|deme|dame|denme|preparame|preparenme|pedir|comprar|mejor|cambia(?:r)?|agrega(?:r)?|agregame|anade|suma|adiciona|por favor|porfa|gracias|de arroz paisa|de arroz chino|para llevar|porcion|tamano)\b/g,' ').replace(/\s+/g,' ').trim();
    const counts=new Map();let conflict=false;
    const rest=candidate.replace(pattern,(_,q,product)=>{
      if(ambiguous.has(product)){conflict=true;return ' ';}
      const i=names.get(product);
      counts.set(i,(counts.get(i)||0)+(q?(quantities.get(q)??Number(q)):1));
      return ' ';
    });
    if(conflict||!counts.size||rest.replace(/\by\b/g,'').trim()||[...counts.values()].some(q=>q<1||q>30))return null;
    return [...counts].sort(([a],[b])=>a-b).map(([i,q])=>({i,q}));
  };
}

const fields = {
  items:'(?:tu\\s+)?pedido|productos?',
  address:'direccion|dir|direc|domicilio|referencia',
  phone:'telefono|tel|cel|celular|numero(?:\\s+de\\s+(?:telefono|contacto))?',
  payment:'forma\\s+de\\s+pago|metodo\\s+de\\s+pago|pago',
  name:'nombre(?:\\s+de\\s+quien\\s+recibe)?|destinatari[oa]',
  delivery:'tipo\\s+de\\s+entrega|entrega'
};
const labels=new RegExp('(?:^|[,;\\n\\s])(?:\\*\\s*)?('+Object.values(fields).map(x=>'(?:'+x+')').join('|')+')\\s*:', 'g');
const natural=[
  ['address',/\b(?:me l[oa] (?:pued[ea]n? )?(?:trae[nr]?|envia[nr]?) (?:al?|para|hasta)|(?:enviamel[oa]|traemel[oa]) (?:al?|para)|(?:mi |la )?direccion (?:es|correcta es)|cambia(?:r)? la direccion (?:a|por)|entrega en)\s+/g],
  ['phone',/\b(?:(?:mi |el )?(?:numero(?: de (?:telefono|contacto))?|telefono|celular) (?:nuevo )?(?:es|cambia a)|me pueden llamar al?|llamar al?)\s+/g],
  ['payment',/\b(?:(?:voy a |quiero )?pagar (?:en|por|con)|(?:yo )?pago (?:en|por|con)|(?:la |mi )?forma de pago es)\s+/g],
  ['name',/\b(?:(?:quien |la persona que )?recibe(?: es)?|(?:mi |el )?nombre es|me llamo|a nombre de|(?:lo )?recoge)\s+/g]
];

// Monetary data is interpreted locally, never sent to the AI.
function mixedHint(text){
 const v=intentPhrase(text);
 if(/[?¿]/.test(String(text))||/\b(?:no|quizas|tal vez|o|entre|aproximadamente)\b/.test(v))return null;
 const amount='(?:\\d{1,8}|\\d{1,3}(?:[., ]\\d{3}){1,2})(?:\\s*mil)?';
 const re=new RegExp('\\b(?:pagar|pago|pagare|transfiero|transferire|transferir)\\s+(?:\\$\\s*)?('+amount+')\\s*(?:pesos\\s*)?(?:por|en|con)\\s+(?:transferencia|nequi|daviplata|bancolombia)\\s*(?:y|,)?\\s*(?:el|lo)\\s+(?:resto|restante|que falta)\\s+(?:en|con)\\s+efectivo\\b','g');
 const matches=[...v.matchAll(re)];if(matches.length!==1)return null;
 const n=cashAmount(matches[0][1],0);return Number.isSafeInteger(n)&&n>0&&n<=99999999?n:null;
}
function correctionFields(raw){
 const n=intentPhrase(raw);
 if(/[¿?]/.test(raw))return [];
 const field=n.match(/^(?:me equivoque (?:de|con)|(?:quiero |necesito )?(?:cambiar|cambia|corregir|corrige|modificar)) (?:mi |el |la |las )?(direccion|telefono|celular|nombre|destinatario|observaciones|notas|forma de pago|metodo de pago|pago)(?: del pedido)?$/)?.[1];
 return field?[({celular:'phone',telefono:'phone',direccion:'address',nombre:'name',destinatario:'name',observaciones:'observations',notas:'observations','forma de pago':'payment','metodo de pago':'payment',pago:'payment'})[field]]:[];
}
function cashSplitHint(raw){
 const text=intentPhrase(raw);
 if(/[?¿]/.test(raw)||/\b(?:no|o|quizas|aproximadamente)\b/.test(text))return null;
 const match=text.match(/\b(?:pago|pagare|pagar)\s+(\$?\s*[\d., ]+(?:mil)?)(?: pesos)? en efectivo\s*(?:y|,)\s*(?:el|lo) (?:resto|restante|que falta) (?:por|en|con) (?:transferencia|nequi|daviplata|bancolombia)\b/);
 return match?cashAmount(match[1],0):null;
}
// Some customers mix labelled and free fields, or put everything on one line.
// Use the phone and payment as independent boundaries, never a fixed line index.
function contactLines(source,segments){
  if(/[¿?]/.test(source))return null;
  const parts=source.split(/[,;\r\n]+/).map(clean).filter(Boolean);
  if(segments.some(s=>s.key==='items'||s.key==='delivery')||segments.length>=parts.length)return null;
  if(parts.length===1){
    const compact=source.match(/^(.+?)\s+((?:\+?57\s*)?3\d{9})\s+(?:pago (?:en |por )?)?(efectivo|transferencia|nequi|daviplata|bancolombia)\s+(.+)$/iu);
    if(!compact||!address(compact[1])||!recipient(compact[4]))return null;
    return compact.slice(1);
  }
  const lines=[];
  for(const part of parts){
    const label=/^(?:direcci[oó]n|dir|tel[eé]fono|tel|celular|cel|forma de pago|m[eé]todo de pago|pago|nombre(?: de quien recibe)?|a nombre de|me llamo)(?:\s*:\s*|\s+(?:es\s+)?)/iu.exec(part);
    const value=label?clean(part.slice(label[0].length)):part;
    if(label){
      const key=normalize(label[0]);
      const valid=/^(?:tel|cel)/.test(key)?telephone(value):
        /^(?:forma|metodo|pago)/.test(key)?paymentOnly.test(intentPhrase(value)):
        /^dir/.test(key)?address(value):recipient(value);
      if(!valid)return null;
    }
    if(/^(?:apto|apartamento|torre|bloque|piso|interior)\b/i.test(value)&&address(lines.at(-1))){
      lines[lines.length-1]+=' '+value;
    }else lines.push(value);
  }
  return lines.some(telephone)&&lines.some(v=>paymentOnly.test(intentPhrase(v)))?lines:null;
}

function analyzeOrder(input,catalog,{pending=[]}={}) {
  // NFC preserves accented customer data while normalized match indices stay aligned.
  const original=String(input??'').normalize('NFC').slice(0,4000);
  const noPayment=/^\s*no (?:quiero|voy a|deseo) pagar\b/i.test(original);
  const replacement=original.match(/^\s*no (?:quites|quitar|retires|elimines) [^,;\n]+[,;\n]\s*((?:quita|retira|elimina)\s+.+)$/iu);
  const pickupByRelative=/\b(?:recoge|recogera|va a recoger) (?:mi|un|una) (?:herman[oa]|pareja|hij[oa]|amig[oa]|papa|mama|padre|madre)\b/.test(normalize(original));
  const source=replacement?.[1]??original;
  if(noPayment||/[¿?]/.test(original)&&/\b(?:pago|pagar|cancelar|quita|cambia)\b/.test(normalize(original))){
    return {values:{},invalid:[],clear:[],itemMode:null,addItems:false,needsPayment:noPayment};
  }
  const folded=normalize(source);
  const hint=mixedHint(source),cashHint=cashSplitHint(source),clear=correctionFields(source);
  const products=productParser(catalog);
  const parse={items:products,address,phone:telephone,payment:paymentMethod,name:recipient,delivery:deliveryType};
  const segments=[];
  for(const match of folded.matchAll(labels)){
    const key=Object.keys(fields).find(k=>new RegExp('^(?:'+fields[k]+')$').test(match[1]));
    segments.push({key,index:match.index,end:match.index+match[0].length});
  }
  if(!segments.length){
    for(const [key,re] of natural)for(const m of folded.matchAll(re))segments.push({key,index:m.index,end:m.index+m[0].length});
  }
  segments.sort((a,b)=>a.index-b.index);
  const values={},invalid=new Set(),conflicts=new Set();
  const itemClause=source.split(/[,;]\s+|\s+y\s+(?=pago|pagare|voy a pagar)/i)[0];
  const editItems=!/[¿?]/.test(source)&&intentPhrase(itemClause).match(/^(?:por favor )?(quita|quitar|elimina|eliminar|retira|retirar|mejor(?: deja)?)\s+(?:el |la |los |las )?(.+)$/);
  const itemEdit=editItems&&products(editItems[2]);
  const itemMode=itemEdit?(editItems[1].startsWith('mejor')?'set':'remove'):null;
  const note=source.match(/^(?:observaciones|notas)(?: del pedido)?\s*:\s*([^\r\n]{1,500})$/i);
  if(note)values.observations=note[1].trim();
  if(!note&&pending.length===1&&pending[0]==='observations'&&source.trim()&&!/[¿?]/.test(source)&&!clear.length)values.observations=source.trim().slice(0,500);
  function add(key,value){
    if(!value){invalid.add(key);return;}
    if(key in values&&JSON.stringify(values[key])!==JSON.stringify(value)){invalid.add(key);conflicts.add(key);}
    else values[key]=value;
  }
  // WhatsApp customers often reply to a list of requested fields one per line,
  // without copying the labels. Classify each line independently, never by position alone.
  const contacts=contactLines(source,segments);
  const lines=(contacts||source.split(/\r?\n/)).map(line=>clean(line.replace(/^\s*[*•–-]\s+/u,''))).filter(Boolean);
  if((contacts||!segments.length)&&lines.length>1&&lines.length<=24&&!/[?¿]/.test(source)){
    const names=[],addresses=[];
    const expected=new Set(pending);
    const addressMarker=/\b(?:mz|mza|manzana|cs|casa|cl|calle|cra|kr|carrera|av|avenida|barrio|sector|vereda|edificio|conjunto|apto|apartamento|torre|bloque|etapa|lote|transversal|diagonal)\b/;
    for(const line of lines){
      const part=normalize(line);
      const parsedItems=products(line);
      if(parsedItems){add('items',parsedItems);continue;}
      const phone=telephone(line);
      if(phone){add('phone',phone);continue;}
      if(paymentOnly.test(intentPhrase(line))){
        add('payment',paymentMethod(line));continue;
      }
      const mode=deliveryType(line);
      if(mode&&!addressMarker.test(part)){add('delivery',mode);continue;}
      // Product and payment ambiguities must not become a name or address.
      if(/\b(?:arroz|arroces|personal(?:es)?|medias?|medianas?|grandes?)\b/.test(part)&&!addressMarker.test(part)){invalid.add('items');continue;}
      if(paymentMethod(line)||/\b(?:efectivo|efetivo|transferencia|nequi|daviplata|bancolombia)\b/.test(part)){invalid.add('payment');continue;}
      const place=addressMarker.test(part)&&address(line);
      if(place){addresses.push(place);continue;}
      if(/^\+?[\d\s()+-]+$/.test(line)){invalid.add('phone');continue;}
      const name=recipient(line);
      if(name&&!/\b(?:pedido|productos?|direccion|telefono|nombre|pago|quiero|necesito|domicilio|recoger|recoge|menu|carta|precio|cancelar|cambiar|modificar|buenos dias|buenas tardes|buenas noches|hasta pronto|chao|chau)\b/.test(part))names.push(name);
    }
    const contextual=expected.size>0||Object.keys(values).length>=2||addresses.length>0&&Object.keys(values).length>0;
    if(contextual){
      if(addresses.length===1)add('address',addresses[0]);
      else if(addresses.length>1)invalid.add('address');
      if(expected.has('name')||expected.size===0&&Object.keys(values).length>=2){
        if(names.length===1)add('name',names[0]);
        else if(names.length>1)invalid.add('name');
      }
      for(const key of invalid)delete values[key];
      if(values.address&&!values.delivery&&!invalid.has('delivery'))values.delivery='delivery';
      return {values,invalid:[...invalid],conflicts:[...conflicts],addItems:/^(?:agrega(?:r|me)?|anade|suma|adiciona)\b/.test(folded.trim())};
    }
    // No reliable order context; use the existing conservative single-message parser.
    for(const key of Object.keys(values))delete values[key];
    invalid.clear();
  }
  let prefix=clean(source.slice(0,segments[0]?.index??source.length)).replace(/\s+(?:y|para)\s*$/i,'');
  if(hint!==null||cashHint!==null){const at=normalize(prefix).search(/\b(?:(?:voy a |quiero )?pagar|pago|pagare|transfiero|transferire|transferir)\s+\$?\s*\d/);if(at>=0)prefix=clean(prefix.slice(0,at));add('payment','mixed');}
  for(const [i,segment] of segments.entries()){
    const content=clean(source.slice(segment.end,segments[i+1]?.index??source.length)).replace(/\s+y$/i,'').trim();
    add(segment.key,parse[segment.key](content));
  }
  if(prefix&&!/[?¿]/.test(prefix)){
    const withoutDelivery=prefix.replace(/[, ]+(?:(?:a |para )?domicilio|para recoger|lo recojo|en el local)$/i,'');
    const items=products(withoutDelivery);
    if(items)add('items',items);
  }
  if(!segments.length){
    const text=clean(source);
    const phone=telephone(text);
    if(phone)add('phone',phone);
    if(paymentOnly.test(intentPhrase(text))){
      add('payment',paymentMethod(text));
    }
    if(!Object.keys(values).length&&pending.includes('address')&&/\b(?:mz|mza|manzana|cs|casa|cl|calle|cra|kr|carrera|av|avenida|barrio|sector|vereda|edificio|conjunto|apto|apartamento|torre|bloque|etapa|lote)\b/.test(folded)&&!/[?¿]/.test(source)&&!/\b(?:no|cambia|cambiar|modificar|direccion incorrecta)\b/.test(folded)){
      const place=address(text);if(place)add('address',place);
    }
    if(Object.keys(values).length===0&&pending.length===1){
      const key=pending[0];
      if(key==='name'||key==='address'){
        const value=parse[key](text);
        if(value)add(key,value);
      }
    }
    if(!values.items&&/\b(?:arroz|arroces|personal(?:es)?|medias?|grandes?)\b/.test(folded)&&
       !/[?¿]|\b(?:cuanto|precio|cuesta|menu)\b/.test(folded)) invalid.add('items');
  }
  if(!/[?¿]/.test(source)){
    const delivery=deliveryType(normalize(prefix)+' '+(segments.length?folded.slice(segments[0].index,segments[0].end):''));
    if(delivery&&(!segments.some(x=>x.key==='delivery')))add('delivery',delivery);
  }
  if(itemEdit){values.items=itemEdit;invalid.delete('items');}
  if(pickupByRelative){
    add('delivery','pickup');
    if(!values.name&&!conflicts.has('name')){clear.push('name');invalid.delete('name');}
  }
  for(const key of invalid)delete values[key];
  if(values.address&&!values.delivery&&!invalid.has('delivery'))values.delivery='delivery';
  return {values, invalid:[...invalid], conflicts:[...conflicts], clear, itemMode, ...(cashHint!==null&&values.payment==='mixed'?{mixedCashHint:cashHint}:{}), ...(hint!==null&&values.payment==='mixed'?{mixedHint:hint}:{}), addItems:/^(?:agrega(?:r|me)?|anade|suma|adiciona)\b/.test(folded.trim())};
}

function cashAmount(text,total) {
  const value=normalize(clean(text)).replace(/^(?:pago con|pagare con|voy a pagar con|te pago con|tengo|con)\s+/,'');
  if(/^(?:exacto|justo|lo justo|valor exacto)$/.test(value))return total;
  const thousands=/^(\d{1,3})\s*mil(?: pesos)?$/.exec(value);
  if(thousands)return Number(thousands[1])*1000;
  const digits=value.replace(/^\$\s*/,'').replace(/\s+pesos$/,'');
  return /^(?:\d{1,8}|\d{1,3}(?:[., ]\d{3}){1,2})$/.test(digits)?Number(digits.replace(/[., ]/g,'')):null;
}

// A money-changing tool must be backed by one explicit, unambiguous customer amount.
function autonomousPaymentAmount(raw,stage,total){
 if(typeof raw!=='string'||raw.length>160||/[?¿\n\r]/.test(raw)||!['cash','mixed_amount'].includes(stage))return null;
 const n=normalize(raw).trim().replace(/[!¡]+$/g,'').trim();
 if(/\b(?:no|quizas|tal vez|o|entre|aproximadamente|menos|mas o menos)\b/.test(n))return null;
 let v=cashAmount(n,total);
 if(stage==='mixed_amount'){
  if(/^(?:exacto|justo|lo justo|valor exacto)$/.test(n))return null;
  const m=n.match(/^(?:(?:voy a )?transferir|transfiero|transferire|(?:voy a )?pagar|pago|pagare)\s+(.+?)(?:\s+(?:por|en|con) (?:transferencia|nequi|daviplata|bancolombia))?(?:\s+y (?:el|lo) (?:resto|restante|que falta) en efectivo)?$/);
  if(m){const transferVerb=/^(?:(?:voy a )?transferir|transfiero|transferire)\b/.test(n);const namedTransfer=/\b(?:por|en|con) (?:transferencia|nequi|daviplata|bancolombia)\b/.test(n);if(!transferVerb&&!namedTransfer)return null;v=cashAmount(m[1],total);}
  else if(/\b(?:efectivo|pago con|pagare con|voy a pagar con|te pago con|tengo|con)\b/.test(n))return null;
  return Number.isSafeInteger(v)&&v>0&&v<total?v:null;
 }
 if(/\b(?:transferencia|nequi|daviplata|bancolombia|transferir|transfiero)\b/.test(n))return null;
 const m=n.match(/^(?:(?:voy a )?pagar|pago|pagare|tengo)\s+(?:con\s+)?(.+?)\s+en efectivo$/);
 if(m)v=cashAmount(m[1],total);
 return Number.isSafeInteger(v)&&v>=total&&v<=99999999?v:null;
}

function cancelsEdit(text) {
  return /^(?:nada|ninguno|ninguna|no quiero cambiar nada|dejalo asi|mejor no|ya no quiero modificar|cancelar cambio|continuar con mi pedido|esta bien como esta)(?: (?:por favor|gracias))?$/.test(intentPhrase(text));
}

// Safe fallback: only known catalog aliases, explicit bounded quantities and
// a narrow ordering vocabulary leave the device. Unknown words (including
// names, addresses, phone numbers, negations and alternate choices) fail closed.
function orderProjection(input,catalog){
 const v=intentPhrase(input);
 if(typeof input!=='string'||input.length>240||/[\n\r@?¿:;\/]/.test(input)||/\b(?:no|sin|quitar|cambiar|cambia|reemplazar|cancelar|o|mitad|precio|cuesta|vale|transferencia|efectivo|pago|direccion|telefono)\b/.test(v))return null;
 const aliases=new Map(),ambiguous=new Set();
 for(const [i,p] of catalog.entries()){
  if(p.active===false||i>999)continue;
  for(const val of [p.word,p.name].filter(Boolean)){
   const name=normalize(val).trim();
   if(!/^[a-z]+(?: [a-z]+)*$/.test(name))continue;
   for(const alias of [name,name.endsWith('l')?name+'es':name+'s']){
    if(aliases.has(alias)&&aliases.get(alias)!==i)ambiguous.add(alias);else aliases.set(alias,i);
   }
  }
 }
 if(!aliases.size)return null;
 const generic=new Set('hola buenas me antoja antojan provoca provocan gustaria quisiera quiero deseo necesito que preparen prepare prepararme hagan haga hacer den dar regalen regale regalas regalame regalenme dame deme denme pedir comprar ordenar llevar favor por gracias y con junto acompanado acompanada acompanados acompanadas de el la los las arroz arroces paisa chino unidad unidades porcion porciones para'.split(' '));
 const names=[...aliases.keys()].sort((a,b)=>b.length-a.length);
 const tokens=v.replace(/[.,!¡]/g,' ').trim().split(/\s+/),out=[],pairs=[];let q=null;
 for(let k=0;k<tokens.length;){
  const t=tokens[k];let match=null;
  for(const name of names){const parts=name.split(' ');if(parts.every((w,j)=>tokens[k+j]===w)){match={name,len:parts.length};break;}}
  if(match){
   if(ambiguous.has(match.name)||q===null||pairs.some(p=>p.i===aliases.get(match.name)))return null;
   const i=aliases.get(match.name);pairs.push({i,q});out.push('producto '+i);q=null;k+=match.len;continue;
  }
  const n=quantities.get(t)??(/^\d{1,2}$/.test(t)?Number(t):null);
  if(n!==null){if(q!==null||n<1||n>30)return null;q=n;out.push('cantidad '+n);k++;continue;}
  if(!generic.has(t))return null;
  out.push(t);k++;
 }
 if(q!==null||!pairs.length||pairs.length>6)return null;
 return {text:out.join(' '),pairs};
}
module.exports={orderProjection,mixedHint,cancelsEdit,productParser,analyzeOrder,normalize,deliveryType,cashAmount,autonomousPaymentAmount,intentPhrase,conversationalIntent};
