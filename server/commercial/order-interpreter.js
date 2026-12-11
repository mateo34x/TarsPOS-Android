'use strict';

const normalize = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const words = ['','uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce','trece','catorce','quince','dieciseis','diecisiete','dieciocho','diecinueve','veinte','veintiuno','veintidos','veintitres','veinticuatro','veinticinco','veintiseis','veintisiete','veintiocho','veintinueve','treinta'];
const quantities = new Map(words.slice(1).map((word,i)=>[word,i+1]));
for (const word of ['un','una','otro','otra']) quantities.set(word,1);
const paymentRE = /\b(?:efectivo|efetivo|contra\s*entrega|tra(?:ns|s)ferencia|nequi|daviplata|bancolombia)\b/g;
const clean = text => String(text ?? '').trim().replace(/^[\s:;,.–-]+|[\s;,.–-]+$/g,'').trim();
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function deliveryType(input, numeric = false) {
  const text=normalize(input).trim().replace(/[.!]+$/,'');
  if (numeric&&text==='1') return 'delivery';
  if (numeric&&text==='2') return 'pickup';
  const delivery=/\b(?:domici(?:li|l)o|me l[oa] pued[ea]n? traer|me l[oa] (?:trae[n]?|envia[n]?)|enviamel[oa]|a mi casa)\b/.test(text);
  const pickup=/\b(?:recoj[oa]|reco[gj]er|paso por (?:el|ella)|en el local|en el punto|voy por (?:el|ella))\b/.test(text);
  return delivery===pickup ? null : delivery?'delivery':'pickup';
}

function telephone(text) {
  const phone=clean(text).replace(/[\s()+-]/g,'').replace(/^57(?=\d{10}$)/,'');
  return /^\d{10}$/.test(phone)?phone:null;
}

function paymentMethod(text) {
  const methods=[...normalize(text).matchAll(paymentRE)].map(([value])=>/efe(?:c)?tivo|contra/.test(value)?'cash':'transfer');
  return new Set(methods).size===1?methods[0]:null;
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
  const names=new Map();
  for(const [i,product] of catalog.entries()){
    for(const value of [product.word,product.name].filter(Boolean)){
      const name=normalize(value);
      names.set(name,i);
      names.set(name.endsWith('l')?name+'es':name+'s',i);
      if(name==='media')for(const alias of ['mediana','medianas','mediano','medianos'])names.set(alias,i);
      if(name==='personal')names.set('persnal',i);
    }
  }
  const alternatives=[...names.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|');
  const quantity=[...quantities.keys()].join('|');
  const pattern=new RegExp('(?:^|\\s)(?:(\\d{1,3}|'+quantity+')\\s+(?:x\\s+)?)?(?:(?:arroz|arroces)\\s+(?:(?:paisa|chino)s?\\s+)?)?('+alternatives+')(?=\\s|$)','g');
  return input=>{
    const text=normalize(input).replace(/[.,]/g,' ').replace(/\s+/g,' ').trim();
    if(!text||/[?¿]/.test(text)||/\b(?:sin|quitar|precio|cuesta|cuanto|o|mitad|no)\b/.test(text))return null;
    const candidate=text.replace(/\b(?:hola|buenas|quiero|quisiera|deseo|necesito|me gustaria|me regalas|me das|dame|pedir|comprar|mejor|cambia(?:r)?|agrega(?:r)?|agregame|anade|suma|adiciona|por favor|porfa|gracias|de arroz paisa|de arroz chino|para llevar|porcion|tamano)\b/g,' ').replace(/\s+/g,' ').trim();
    const counts=new Map();
    const rest=candidate.replace(pattern,(_,q,product)=>{
      const i=names.get(product);
      counts.set(i,(counts.get(i)||0)+(q?(quantities.get(q)??Number(q)):1));
      return ' ';
    });
    if(!counts.size||rest.replace(/\by\b/g,'').trim()||[...counts.values()].some(q=>q<1||q>30))return null;
    return [...counts].sort(([a],[b])=>a-b).map(([i,q])=>({i,q}));
  };
}

const fields = {
  items:'(?:tu\\s+)?pedido|productos?',
  address:'direccion|domicilio|referencia',
  phone:'telefono|celular|numero(?:\\s+de\\s+(?:telefono|contacto))?',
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

function analyzeOrder(input,catalog,{pending=[]}={}) {
  // NFC preserves accented customer data while normalized match indices stay aligned.
  const source=String(input??'').normalize('NFC').slice(0,4000);
  const folded=normalize(source);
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
  const values={},invalid=new Set();
  function add(key,value){
    if(!value){invalid.add(key);return;}
    if(key in values&&JSON.stringify(values[key])!==JSON.stringify(value))invalid.add(key);
    else values[key]=value;
  }
  // WhatsApp customers often reply to a list of requested fields one per line,
  // without copying the labels. Classify each line independently, never by position alone.
  const lines=source.split(/\r?\n/).map(line=>clean(line.replace(/^\s*[*•–-]\s+/u,''))).filter(Boolean);
  if(!segments.length&&lines.length>1&&lines.length<=24&&!/[?¿]/.test(source)){
    const names=[],addresses=[];
    const expected=new Set(pending);
    const addressMarker=/\b(?:mz|mza|manzana|cs|casa|cl|calle|cra|kr|carrera|av|avenida|barrio|sector|vereda|edificio|conjunto|apto|apartamento|torre|bloque|etapa|lote|transversal|diagonal)\b/;
    for(const line of lines){
      const part=normalize(line);
      const parsedItems=products(line);
      if(parsedItems){add('items',parsedItems);continue;}
      const phone=telephone(line);
      if(phone){add('phone',phone);continue;}
      if(/^(?:(?:pago|pagare)\s+(?:en|por|con)\s+)?(?:efectivo|efetivo|contra\s*entrega|tra(?:ns|s)ferencia|nequi|daviplata|bancolombia)$/i.test(part)){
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
      return {values,invalid:[...invalid],addItems:/^(?:agrega(?:r|me)?|anade|suma|adiciona)\b/.test(folded.trim())};
    }
    // No reliable order context; use the existing conservative single-message parser.
    for(const key of Object.keys(values))delete values[key];
    invalid.clear();
  }
  const prefix=clean(source.slice(0,segments[0]?.index??source.length)).replace(/\s+(?:y|para)\s*$/i,'');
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
    if(/^(?:(?:pago|pagare)\s+(?:en|por|con)\s+)?(?:efectivo|efetivo|contra\s*entrega|tra(?:ns|s)ferencia|nequi|daviplata|bancolombia)$/i.test(normalize(text))){
      add('payment',paymentMethod(text));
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
  for(const key of invalid)delete values[key];
  if(values.address&&!values.delivery&&!invalid.has('delivery'))values.delivery='delivery';
  return {values, invalid:[...invalid], addItems:/^(?:agrega(?:r|me)?|anade|suma|adiciona)\b/.test(folded.trim())};
}

function cashAmount(text,total) {
  const value=normalize(clean(text)).replace(/^(?:pago con|pagare con|voy a pagar con|te pago con|tengo|con)\s+/,'');
  if(/^(?:exacto|justo|lo justo|valor exacto)$/.test(value))return total;
  const thousands=/^(\d{1,3})\s*mil(?: pesos)?$/.exec(value);
  if(thousands)return Number(thousands[1])*1000;
  const digits=value.replace(/^\$\s*/,'').replace(/\s+pesos$/,'');
  return /^(?:\d{1,8}|\d{1,3}(?:[., ]\d{3}){1,2})$/.test(digits)?Number(digits.replace(/[., ]/g,'')):null;
}

module.exports={analyzeOrder,normalize,deliveryType,cashAmount};
