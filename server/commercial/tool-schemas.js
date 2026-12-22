'use strict';
// Single source of truth for PET tool arguments. The server validates every call against these
// schemas; intelligence.js sends the same schemas to the provider when "strictSchema" is enabled.
const none={type:'object',properties:{},additionalProperties:false};
const date={type:'string',pattern:'^\\d{4}-\\d{2}-\\d{2}$'},hour={type:'string',pattern:'^(?:[01]\\d|2[0-3]):[0-5]\\d$'};
const q={type:'string',maxLength:120};
const idx={type:'integer',minimum:0,maximum:5},ref={type:'integer',minimum:0,maximum:999};
const SCHEMAS={
 update_draft:{type:'object',additionalProperties:false,properties:{
  quotes:{type:'object',additionalProperties:false,properties:{count:q,date:q,hour:q}},owner:{type:'string',maxLength:120},phone:{type:'string',maxLength:30},count:{type:'integer',minimum:1,maximum:6},date,hour,
  members:{type:'array',maxItems:6,items:{type:'object',required:['index'],additionalProperties:false,properties:{
   index:idx,knownPetRef:ref,pet:{type:'string',maxLength:100},breed:{type:'string',maxLength:100},species:{type:'string',enum:['dog','cat']},sex:{type:'string',enum:['M','F']},
   quotes:{type:'object',additionalProperties:false,properties:{species:q,sex:q,size:q,service:q}},size:{type:'string',maxLength:100},service:{type:'string',maxLength:60},observations:{type:'string',maxLength:500},petUid:{type:'string',maxLength:80}}}}}},
 remove_member:{type:'object',required:['index'],additionalProperties:false,properties:{index:idx}},
 availability:{type:'object',required:['date'],additionalProperties:false,properties:{date,services:{type:'array',maxItems:6,items:{type:'string',maxLength:60}}}},
 attach_photo:{type:'object',required:['index'],additionalProperties:false,properties:{index:idx}},
 review_booking:none,confirm:none,discard_draft:none,handoff:none,product_catalog:none,decline_proposal:none,
 repeat_service:{type:'object',additionalProperties:false,properties:{petRef:ref}},
 service_price:{type:'object',additionalProperties:false,properties:{breed:{type:'string',maxLength:100},service:{type:'string',maxLength:60}}},
 review_product_purchase:{type:'object',additionalProperties:false,properties:{ref:ref,quantity:{type:'integer',minimum:1,maximum:30}}},
 appointment_status:{type:'object',additionalProperties:false,properties:{ref:ref,id:{type:'string',maxLength:60}}},
 review_quote:{type:'object',additionalProperties:false,properties:{ref:ref,id:{type:'string',maxLength:60}}},
 review_cancel:{type:'object',additionalProperties:false,properties:{refs:{type:'array',maxItems:6,items:ref},ids:{type:'array',maxItems:6,items:{type:'string',maxLength:60}}}},
 review_rebook:{type:'object',additionalProperties:false,properties:{ref:ref,id:{type:'string',maxLength:60},date,hour}},
 business_info:{type:'object',required:['topic'],additionalProperties:false,properties:{topic:{type:'string',enum:['hours','location','services','bath','products','promotions','policies']}}},
 reply:{type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',maxLength:1800}}}
};
const typeOk=(t,v)=>(Array.isArray(t)?t:[t]).some(x=>x==='integer'?Number.isSafeInteger(v):x==='string'?typeof v==='string':x==='array'?Array.isArray(v):x==='object'?!!v&&typeof v==='object'&&!Array.isArray(v):false);
function check(schema,v,at){
 if(!typeOk(schema.type,v))return 'Tipo inválido en '+at+' (se espera '+[].concat(schema.type).join('|')+')';
 if(schema.enum&&!schema.enum.includes(v))return 'Valor inválido en '+at+'. Opciones: '+schema.enum.join(', ');
 if(typeof v==='number'){if(schema.minimum!==undefined&&v<schema.minimum)return at+' debe ser al menos '+schema.minimum;if(schema.maximum!==undefined&&v>schema.maximum)return at+' debe ser como máximo '+schema.maximum;}
 if(typeof v==='string'){
  if(schema.maxLength!==undefined&&v.length>schema.maxLength)return at+' es demasiado largo';
  if(schema.pattern&&!new RegExp(schema.pattern).test(v))return at+' tiene un formato inválido (se espera '+(schema.pattern.includes('\\d{4}')?'YYYY-MM-DD':'HH:MM')+')';
 }
 if(Array.isArray(v)){
  if(schema.maxItems!==undefined&&v.length>schema.maxItems)return at+' tiene demasiados elementos';
  for(let k=0;k<v.length;k++){const e=schema.items&&check(schema.items,v[k],at+'['+k+']');if(e)return e;}
 }else if(v&&typeof v==='object'){
  const props=schema.properties||{};
  for(const r of schema.required||[])if(v[r]===undefined)return 'Falta el campo "'+r+'" en '+at;
  for(const k of Object.keys(v)){
   if(!Object.hasOwn(props,k))return 'Campo no permitido "'+k+'" en '+at+'. Campos válidos: '+(Object.keys(props).join(', ')||'ninguno');
   if(v[k]!==undefined){const e=check(props[k],v[k],at+'.'+k);if(e)return e;}
  }
 }
 return null;
}
// Returns an error string for the model, or null when the call is well formed.
function validateArgs(tool,args){
 const schema=SCHEMAS[tool];if(!schema)return null;
 return check(schema,args===undefined?{}:args,tool);
}
// JSON schema for the provider: the model must pick one offered tool with matching args.
function responseFormat(toolNames){
 const names=(toolNames||[]).filter(n=>Object.hasOwn(SCHEMAS,n));
 if(!names.length)return null;
 const strip=s=>JSON.parse(JSON.stringify(s,(k,v)=>(k==='maxLength'||k==='maximum'||k==='minimum'||k==='maxItems')?undefined:v));
 const branches=names.map(n=>({type:'object',additionalProperties:false,required:['tool','args'],properties:{tool:{type:'string',enum:[n]},args:strip(SCHEMAS[n])}}));
 return {type:'json_schema',json_schema:{name:'tars_pet_turn',strict:true,schema:{anyOf:branches}}};
}
module.exports={SCHEMAS,validateArgs,responseFormat};

