'use strict';
// Validador mínimo de JSON Schema (type, enum, min/max, maxLength, pattern, items, required, additionalProperties:false).
const typeOk=(t,v)=>(Array.isArray(t)?t:[t]).some(x=>x==='integer'?Number.isSafeInteger(v):x==='string'?typeof v==='string':x==='array'?Array.isArray(v):x==='object'?!!v&&typeof v==='object'&&!Array.isArray(v):x==='boolean'?typeof v==='boolean':false);
function validate(schema,v,at='args'){
 if(!typeOk(schema.type,v))return 'Tipo inválido en '+at+' (se espera '+[].concat(schema.type).join('|')+')';
 if(schema.enum&&!schema.enum.includes(v))return 'Valor inválido en '+at+'. Opciones: '+schema.enum.join(', ');
 if(typeof v==='number'){if(schema.minimum!==undefined&&v<schema.minimum)return at+' debe ser al menos '+schema.minimum;if(schema.maximum!==undefined&&v>schema.maximum)return at+' debe ser como máximo '+schema.maximum;}
 if(typeof v==='string'){
  if(schema.maxLength!==undefined&&v.length>schema.maxLength)return at+' es demasiado largo';
  if(schema.pattern&&!new RegExp(schema.pattern).test(v))return at+' tiene un formato inválido';
 }
 if(Array.isArray(v)){
  if(schema.minItems!==undefined&&v.length<schema.minItems)return at+' no puede estar vacío';
  if(schema.maxItems!==undefined&&v.length>schema.maxItems)return at+' tiene demasiados elementos';
  for(let i=0;i<v.length;i++){const e=schema.items&&validate(schema.items,v[i],at+'['+i+']');if(e)return e;}
 }else if(v&&typeof v==='object'){
  const props=schema.properties||{};
  for(const r of schema.required||[])if(v[r]===undefined)return 'Falta el campo "'+r+'" en '+at;
  for(const k of Object.keys(v)){
   if(!Object.hasOwn(props,k))return 'Campo no permitido "'+k+'" en '+at+'. Campos válidos: '+(Object.keys(props).join(', ')||'ninguno');
   if(v[k]!==undefined){const e=validate(props[k],v[k],at+'.'+k);if(e)return e;}
  }
 }
 return null;
}
module.exports={validate};
