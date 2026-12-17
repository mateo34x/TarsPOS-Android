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
  const result=await actual(...args);
  console.log(JSON.stringify({tool:result?.tool||'NO_VALID_PLAN'}));
  return result;
 };
 const {createPet,instant,defaults}=require('../commercial/pet');
 const dir=path.join(root,'business'),now=instant('2026-12-16','08:00'),jid='10000000001@lid';
 let seq=0;const outputs=[];
 const socket={async sendMessage(j,c){outputs.push(c.text);console.log(JSON.stringify({bot:c.text}));return {key:{id:'out-'+ ++seq}};}};
 const make=()=>createPet({dir,now:()=>now,intelligence,agentOnly:true,autonomousLab:true,downloadPhoto:async()=>Buffer.from([255,216,255,217]),sendMessage:async(_,j,text)=>socket.sendMessage(j,{text})});
 let bot=make();bot.admin({action:'settings',settings:{...defaults,enabled:true}});
 const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json'),'utf8'));
 const send=async(body,image=false)=>{console.log(JSON.stringify({customer:body||'[foto ficticia]'}));await bot.handle({key:{remoteJid:jid,id:'in-'+ ++seq},message:image?{imageMessage:{}}:{conversation:body},messageTimestamp:Math.floor(now/1000)},socket,body);};
 await send('Buenas noches, quiero agendar mañana para un perro golden que se llama Lucas');
 let d=read().drafts[jid];assert.equal(d?.stage,'autonomous');assert.equal(d?.members[0]?.pet,'Lucas');assert.equal(d?.members[0]?.breed.toLowerCase(),'golden');assert.equal(d?.date,'2026-12-17');
 await send('Mi nombre es Ana Prueba, teléfono 3000000001. Lucas es macho grande, quiero solo baño a las 10 de la mañana');
 bot=make();d=read().drafts[jid];assert.equal(d.owner,'Ana Prueba');assert.equal(d.phone,'573000000001');assert.equal(d.members[0].service.name,'Baño');assert.equal(d.hour,'10:00');
 await send('',true);
 assert.ok(read().drafts[jid].members[0].photo);
 await send('No tiene nudos ni problemas de piel, sin observaciones adicionales');
 assert.equal(Object.keys(read().appointments).length,0);
 if(!read().autonomousSessions[jid]?.pending)await send('Revisa los datos y dime si puedo confirmar la solicitud');
 assert.equal(read().autonomousSessions[jid]?.pending?.kind,'booking');
 await send('Sí, confirmo');
 assert.equal(Object.keys(read().appointments).length,1);
 const a=Object.values(read().appointments)[0];assert.equal(a.pet,'Lucas');assert.equal(a.status,'review');
 assert.equal(read().drafts[jid],undefined);
 assert.ok(requests>0);
 console.log(JSON.stringify({result:'PASS',kind,requests,metrics:intelligence.status(kind).metrics}));
}
main().catch(e=>{console.error('AUTONOMOUS LAB FAILED:',String(e.message).split(token||'__missing__').join('[REDACTED]'));process.exitCode=1;}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
