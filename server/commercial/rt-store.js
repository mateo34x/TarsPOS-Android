'use strict';
// Estado de conversaciones. En memoria por defecto; con `file` se guarda de forma atómica tras cada turno.
const fs=require('node:fs'),path=require('node:path');
function createStore({file=null}={}){
 let data={chats:{},orders:{},nextOrder:1};
 if(file&&fs.existsSync(file)){try{data=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}}
 const chat=id=>data.chats[id]??={id,history:[],draft:null,pending:null,mode:'bot',seen:{},fails:0,fallbackStreak:0,botLast:'',lastAt:0};
 function save(){
  if(!file)return;
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600});fs.renameSync(tmp,file);
 }
 return {data:()=>data,chat,save,orders:()=>data.orders,
  newOrderId:()=>String(data.nextOrder++).padStart(4,'0')};
}
module.exports={createStore};
