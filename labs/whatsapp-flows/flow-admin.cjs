'use strict';
const {validFlow}=require('./protocol.cjs');
const validVersion=s=>typeof s==='string'&&/^v\d{1,3}\.\d{1,2}$/.test(s);
function assertSchema(schema){
 const screen=schema?.screens?.[0],form=screen?.layout?.children?.[0],children=form?.children||[];
 if(schema.version!=='7.3'||schema.screens.length!==1||screen.id!=='DELIVERY'||screen.terminal!==true||form.type!=='Form')throw Error('Esquema local inesperado');
 for(const [name,min,max] of [['address',5,240],['neighborhood',2,100]]){
  const field=children.find(c=>c.name===name);if(!field||field.type!=='TextInput'||field.required!==true||field['min-chars']!==min||field['max-chars']!==max)throw Error('Campo local inesperado');
 }
 const footer=children.at(-1);if(footer?.type!=='Footer'||footer['on-click-action']?.name!=='complete'||footer['on-click-action']?.payload?.address!=='${form.address}'||footer['on-click-action']?.payload?.neighborhood!=='${form.neighborhood}')throw Error('Payload local inesperado');
 return true;
}
function admin({token,version,fetcher=fetch}){
 if(typeof token!=='string'||!token.trim()||!validVersion(version))throw Error('Configura token y versión de Graph API localmente');
 async function request(path,{method='GET',body}={}){
  const response=await fetcher('https://graph.facebook.com/'+version+'/'+path,{method,headers:{Authorization:'Bearer '+token},body,redirect:'error',signal:AbortSignal.timeout(30000)});
  const data=await response.json();
  if(!response.ok||data.error)throw Error('Meta HTTP '+response.status+' · código '+(Number.isInteger(data.error?.code)?data.error.code:'N/D')+' · subcódigo '+(Number.isInteger(data.error?.error_subcode)?data.error.error_subcode:'N/D'));
  return data;
 }
 const checkId=id=>{if(!validFlow(id))throw Error('ID inválido');return id;};
 async function create(waba){
  const body=new FormData();body.set('name','TARS Lab direccion barrio '+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14));body.set('categories',JSON.stringify(['OTHER']));
  const data=await request(checkId(waba)+'/flows',{method:'POST',body});return checkId(data.id);
 }
 async function upload(id,schema){
  assertSchema(schema);const body=new FormData();body.set('file',new Blob([JSON.stringify(schema,null,2)],{type:'application/json'}),'flow.json');body.set('name','flow.json');body.set('asset_type','FLOW_JSON');
  const data=await request(checkId(id)+'/assets',{method:'POST',body});
  return {success:data.success===true,errors:Array.isArray(data.validation_errors)?data.validation_errors.map(e=>({code:e.error,error_type:e.error_type,line:e.line_start,column:e.column_start,message:typeof e.message==='string'?e.message.slice(0,300):undefined})):null};
 }
 async function status(id){return request(checkId(id)+'?fields=id,name,status,validation_errors,whatsapp_business_account');}
 async function publish(id){const data=await request(checkId(id)+'/publish',{method:'POST'});return data.success===true;}
 return {create,upload,status,publish};
}
module.exports={admin,assertSchema,validVersion};
