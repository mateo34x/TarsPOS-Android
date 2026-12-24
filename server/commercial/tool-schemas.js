'use strict';
// The same bounded argument contracts are used by the local executor and,
// optionally, by the model provider. Business rules still run after these
// structural checks.
const none={type:'object',properties:{},additionalProperties:false};
const idArg={type:'object',properties:{id:{type:['string','integer']}},additionalProperties:false};
const money={type:'integer',minimum:1,maximum:10000000};
const SCHEMAS={
 update_draft:{type:'object',additionalProperties:false,properties:{
  items:{type:'array',minItems:1,maxItems:60,items:{type:'object',required:['i','q'],additionalProperties:false,properties:{i:{type:'integer',minimum:0,maximum:999},q:{type:'integer',minimum:1,maximum:30}}}},
  delivery:{type:'string',maxLength:40},name:{type:'string',maxLength:120},phone:{type:'string',maxLength:20},address:{type:'string',maxLength:240},
  payment:{type:'string',maxLength:40},observations:{type:'string',maxLength:240},mixedHint:money,mixedCashHint:money}},
 review_order:none,confirm:none,quote_delivery:none,receive_location:none,receive_proof:none,send_menu:none,
 confirm_cancel_order:none,discard_draft:none,decline_proposal:none,
 review_cancel_order:idArg,set_mixed_amount:{type:'object',required:['amount'],properties:{amount:money},additionalProperties:false},
 set_cash_amount:{type:'object',required:['amount'],properties:{amount:money},additionalProperties:false},
 off_topic:none,order_status:{type:'object',properties:{id:{type:['string','integer']},all:{type:'boolean'}},additionalProperties:false},
 start_new_order:{type:'object',required:['items'],additionalProperties:false,properties:{items:{type:'array',minItems:1,maxItems:60,items:{type:'object',required:['i','q'],additionalProperties:false,properties:{i:{type:'integer',minimum:0,maximum:999},q:{type:'integer',minimum:1,maximum:30}}}}}},order_eta:idArg,handoff:idArg,repeat_order:idArg,
 catalog_info:{type:'object',properties:{ids:{type:'array',maxItems:60,items:{type:'integer',minimum:0,maximum:999}}},additionalProperties:false},
 business_info:{type:'object',required:['topic'],properties:{topic:{type:'string',enum:['hours','address','delivery','payment','promotions','policies']}},additionalProperties:false},
 answer_transfer_proposal:{type:'object',required:['decision'],additionalProperties:false,properties:{decision:{type:'string',enum:['accept','reject','correct','other']},amount:money}},
 reply:{type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',maxLength:1800}}}
};
const typeOk=(type,value)=>(Array.isArray(type)?type:[type]).some(expected=>expected==='integer'?Number.isSafeInteger(value):expected==='string'?typeof value==='string':expected==='array'?Array.isArray(value):expected==='boolean'?typeof value==='boolean':expected==='object'?!!value&&typeof value==='object'&&!Array.isArray(value):false);
function check(schema,value,at){
 if(!typeOk(schema.type,value))return 'Tipo inválido en '+at+' (se espera '+[].concat(schema.type).join('|')+')';
 if(schema.enum&&!schema.enum.includes(value))return 'Valor inválido en '+at+'. Opciones: '+schema.enum.join(', ');
 if(typeof value==='number'){if(schema.minimum!==undefined&&value<schema.minimum)return at+' debe ser al menos '+schema.minimum;if(schema.maximum!==undefined&&value>schema.maximum)return at+' debe ser como máximo '+schema.maximum;}
 if(typeof value==='string'&&schema.maxLength!==undefined&&value.length>schema.maxLength)return at+' es demasiado largo';
 if(Array.isArray(value)){
  if(schema.minItems!==undefined&&value.length<schema.minItems)return at+' no puede estar vacío';
  if(schema.maxItems!==undefined&&value.length>schema.maxItems)return at+' tiene demasiados elementos';
  for(let index=0;index<value.length;index++){const error=schema.items&&check(schema.items,value[index],at+'['+index+']');if(error)return error;}
 }else if(value&&typeof value==='object'){
  const properties=schema.properties||{};
  for(const required of schema.required||[])if(value[required]===undefined)return 'Falta el campo "'+required+'" en '+at;
  for(const key of Object.keys(value)){
   if(!Object.hasOwn(properties,key))return 'Campo no permitido "'+key+'" en '+at+'. Campos válidos: '+(Object.keys(properties).join(', ')||'ninguno');
   if(value[key]!==undefined){const error=check(properties[key],value[key],at+'.'+key);if(error)return error;}
  }
 }
 return null;
}
function validateArgs(tool,args){
 const schema=SCHEMAS[tool];if(!schema)return null;
 const error=check(schema,args===undefined?{}:args,tool);if(error)return error;
 if(tool==='update_draft'&&args.mixedHint!==undefined&&args.mixedCashHint!==undefined)return 'Envía solo uno de mixedHint o mixedCashHint';
 return null;
}
function responseFormat(toolNames){
 const names=(toolNames||[]).filter(name=>Object.hasOwn(SCHEMAS,name));
 if(!names.length)return null;
 const providerSchema=schema=>JSON.parse(JSON.stringify(schema,(key,value)=>['maxLength','maximum','minimum','minItems','maxItems'].includes(key)?undefined:value));
 const branches=names.map(name=>({type:'object',additionalProperties:false,required:['tool','args'],properties:{tool:{type:'string',enum:[name]},args:providerSchema(SCHEMAS[name])}}));
 return {type:'json_schema',json_schema:{name:'tars_turn',strict:true,schema:{anyOf:branches}}};
}
module.exports={SCHEMAS,validateArgs,responseFormat};
