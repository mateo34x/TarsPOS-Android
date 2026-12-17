'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createIntelligence}=require('../commercial/intelligence');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-live-ai-'));
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
const kind=process.argv[2];
const calls=[];let requests=0;
async function main(){
 assert.match(account||'',/^[a-f0-9]{32}$/i,'Account ID missing or invalid');
 assert.ok(token&&/^[A-Za-z0-9_-]{20,200}$/.test(token),'Token missing or invalid');
 const configDir=path.join(root,'home','.tars-intelligence');
 fs.mkdirSync(configDir,{recursive:true,mode:0o700});
 fs.writeFileSync(path.join(configDir,'config.json'),JSON.stringify({account,token,enabled:true,verified:true,freePlanConfirmed:true}),{mode:0o600});
 const intelligence=createIntelligence({home:path.join(root,'home'),syntheticAutonomous:true,fetcher:async(url,options)=>{
  assert.equal(new URL(url).hostname,'api.cloudflare.com');
  if(++requests>24)throw Error('Lab request budget exceeded');
  return fetch(url,options);
 }});


 const actual=intelligence.autonomousTurn;
 intelligence.autonomousTurn=async(...args)=>{
  const result=await actual(...args);console.log(JSON.stringify({tool:result?.tool||'NO_VALID_PLAN'}));return result;
 };
 const {createPOS}=require('../commercial/commercial');
 const dir=path.join(root,'business'),jid='10000000001@lid';
 let seq=0,prints=0;const outputs=[];
 const socket={user:{id:'10000000009@lid'},async sendMessage(j,c){if(j===jid&&c.text){outputs.push(c.text);console.log(JSON.stringify({bot:c.text}));}return {key:{id:'out-'+ ++seq}};}};
 const make=()=>createPOS({dir,intelligence,agentOnly:true,autonomousLab:true,print:async()=>{prints++;},quote:async()=>null});
 let bot=make();
 const file=path.join(dir,'orders.json');
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8'));
 const db=fs.existsSync(file)?read():{enabled:true,next:1,orders:{},active:{},seen:[]};db.enabled=true;fs.writeFileSync(file,JSON.stringify(db),{mode:0o600});bot=make();
 const draft=()=>{const db=read();return db.whatsappDrafts?.[db.active[jid]];};
 const send=async(body,id='in-'+ ++seq)=>{console.log(JSON.stringify({customer:body}));await bot.handle({key:{remoteJid:jid,id},message:{conversation:body},messageTimestamp:Math.floor(Date.now()/1000)},socket,body);};
 await send('Buenas noches, quiero un arroz personal y uno grande para recoger, pago en efectivo');
 let d=draft();assert.ok(d,'No se guardó el pedido inicial');assert.equal(d.delivery,'pickup');assert.equal(d.payment,'cash');assert.deepEqual(d.items.slice().sort((a,b)=>a.i-b.i),[{i:0,q:1},{i:2,q:1}]);
 bot=make();
 await send('Mi nombre es Ana Prueba, teléfono 3000000001. Mejor quita el personal, deja solo el grande');
 d=draft();assert.equal(d.recipientName,'Ana Prueba');assert.equal(d.recipientPhone,'3000000001');assert.deepEqual(d.items,[{i:2,q:1}]);assert.equal(Object.keys(read().orders).length,0);assert.equal(prints,0);
 if(!d.reviewReady)await send('Muéstrame el resumen del pedido antes de confirmar');
 d=draft();assert.equal(d.reviewReady,true);
 await send('Sí, confirmo','confirm-1');
 const orders=Object.values(read().orders);assert.equal(orders.length,1);assert.equal(orders[0].stage,'confirmed');assert.equal(prints,1);
 await send('Sí, confirmo','confirm-1');assert.equal(Object.keys(read().orders).length,1);assert.equal(prints,1);
 assert.ok(requests>0);console.log(JSON.stringify({result:'PASS',kind,requests,prints,metrics:intelligence.status(kind).metrics}));
}
main().catch(e=>{console.error('AUTONOMOUS POS LAB FAILED:',String(e.message).split(token||'__missing__').join('[REDACTED]'));process.exitCode=1;}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
