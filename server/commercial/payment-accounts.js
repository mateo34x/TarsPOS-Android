'use strict';
// POS collection preferences only: never passed to the conversational engine.
const fs=require('node:fs'),path=require('node:path');
const {atomic}=require('./recovery-store'),{decodeImage}=require('./whatsapp-menu');
const BANKS=['nu','nequi','daviplata','bancolombia','other'];
function open(root){
 const dir=path.join(root,'data-pos'),file=path.join(dir,'payment-accounts.json');
 function read(){
  let raw;try{raw=fs.readFileSync(file,'utf8');}catch(e){if(e.code==='ENOENT')return {revision:0,accounts:{}};throw e;}
  const s=JSON.parse(raw);
  if(!Number.isSafeInteger(s.revision)||s.revision<0||!s.accounts||typeof s.accounts!=='object'||Array.isArray(s.accounts))throw Error('Configuración de cuentas inválida');
  return s;
 }
 function bank(id){if(!BANKS.includes(id))throw Error('Entidad no válida');return id;}
 function view(id){
  const s=read();
  if(id!==null&&id!==undefined){bank(id);return {revision:s.revision,bank:id,holder:'',kind:'key',account:'',label:'',image:null,...s.accounts[id]};}
  return {revision:s.revision,accounts:BANKS.map(bank=>({bank,configured:!!s.accounts[bank]?.image,label:s.accounts[bank]?.label||''}))};
 }
 function field(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Completa los datos de la cuenta');return v.trim();}
 function update(a){
  const s=read(),id=bank(a.bank);
  if(a.revision!==s.revision)throw Error('La configuración cambió; vuelve a abrirla');
  if(Object.keys(a).some(k=>!['bank','revision','holder','kind','account','label','image','remove'].includes(k)))throw Error('Configuración inválida');
  if(a.remove===true)delete s.accounts[id];
  else{
   const holder=field(a.holder,100),account=field(a.account,100);
   if(!['key','account'].includes(a.kind))throw Error('Tipo de dato inválido');
   const label=id==='other'?field(a.label,60):'';
   const image=Object.hasOwn(a,'image')?a.image:s.accounts[id]?.image;
   if(decodeImage(image).bytes.length>1024*1024)throw Error("Imagen mayor a 1 MiB");
   s.accounts[id]={holder,account,kind:a.kind,label,image};
  }
  s.revision++;
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  atomic(file,JSON.stringify(s));
  return view(id);
 }
 return {view,update};
}
module.exports={open};
