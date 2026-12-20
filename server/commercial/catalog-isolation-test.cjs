'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');

process.env.TARS_CATALOG_DYNAMIC='1';
const {createPOS}=require('./commercial');
const {create}=require('../installer/config.cjs');

test('POS reads, pricing and catalog mutations stay within the selected business',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pos-business-isolation-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const messages=[];
 const chat='10000000001@lid';
 const socket={async sendMessage(jid,{text}){messages.push({jid,text});}};
 let calls=0;
 const intelligence={enabled:()=>true,agentTurn:(_,raw,{context})=>{
  calls++;
  return {action:context.isPublicInfo?'INFO':context.isPrice?'PRICE':'MENU',message:'{{RESULT}}'};
 }};
 async function business(name,product,price,hours){
  const folder=path.join(root,name);
  create(folder,{name,address:'',phone:''});
  const pos=createPOS({dir:path.join(folder,'data-pos'),intelligence,agentOnly:true});
  await pos.appAction(null,{action:'catalog',operation:'add',revision:0,name:product,price},false);
  await pos.appAction(null,{action:'enabled',value:true},false);
  await pos.updateBusiness({revision:0,hours},()=>{});
  return pos;
 }
 const first=await business('Tienda Uno','Empanada',3000,'lunes 10:00–14:00');
 const second=await business('Tienda Dos','Arepa',6000,'martes 08:00–11:00');
 async function send(pos,text,id){
  await pos.handle({key:{remoteJid:chat,id},message:{conversation:text}},socket);
  return messages.at(-1).text;
 }
 const firstMenu=await send(first,'¿Qué venden?','menu');
 assert.match(firstMenu,/Empanada.*3[.,]000/);
 assert.doesNotMatch(firstMenu,/Arepa/);
 assert.match(await send(second,'¿Qué venden?','menu'),/Arepa.*6[.,]000/);
 assert.match(await send(first,'¿A qué hora abren?','hours'),/lunes 10:00/);
 assert.match(await send(second,'¿A qué hora abren?','hours'),/martes 08:00/);
 await first.appAction(null,{action:'catalog',operation:'edit',revision:1,index:0,name:'Empanada',price:4200},false);
 assert.match(await send(first,'precios','price'),/Empanada.*4[.,]200/);
 assert.match(await send(second,'precios','price'),/Arepa.*6[.,]000/);
 await first.updateBusiness({revision:1,promotions:'Descuento los lunes.',policies:'Cambios dentro de las primeras dos horas.'},()=>{});
 assert.match(await send(first,'¿Hay promociones?','promo'),/Descuento los lunes/);
 assert.match(await send(second,'¿Hay promociones?','promo'),/No tengo información verificada/);
 assert.match(await send(first,'Política de cambios','policy'),/dos horas/);
 assert.match(await send(first,'Inventario','stock'),/No tengo cantidades de inventario verificadas/);
 assert.equal(messages.length,10);assert.equal(calls,10);
});
