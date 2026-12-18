'use strict';
// QA commercial API only. No WhatsApp runtime, control commands or physical printing.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const [product,root,code]=process.argv.slice(2);
if(!process.send||!['pos','pet'].includes(product)||process.env.HOME!==root||os.homedir()!==root||process.cwd()!==root||
   fs.realpathSync(root)!==root||!fs.lstatSync(root).isDirectory())throw Error('QA data home required');
global.fetch=async()=>{throw Error('External services disabled in QA')};
const config=require(path.join(code,'config.cjs'));
const safePrint=async()=>{throw Error('Physical printer disabled in QA')};
function setup(key){
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid app key');
 // The business root is a durable QA-only directory owned by this installer.
 const marker=path.join(root,'.qa-business');
 if(!fs.existsSync(marker)){
  if(fs.readdirSync(root).length!==0)throw Error('Unexpected existing QA data');
  config.create(root,{name:'TARS '+product.toUpperCase()+' QA',address:'',phone:''});
  fs.writeFileSync(marker,product,{mode:0o600,flag:'wx'});
 }else if(fs.readFileSync(marker,'utf8')!==product)throw Error('QA business mismatch');
 config.apply(config.read(root));
 const {createPOS}=require(path.join(code,'commercial.js'));
 const auth=path.join(root,'.tars-app-admins.json'),tmp=auth+'.'+crypto.randomUUID();
 fs.writeFileSync(tmp,JSON.stringify({'qa-mobile':{digest:crypto.createHash('sha256').update(key).digest('hex'),createdAt:Date.now()}}),{mode:0o600,flag:'wx'});
 fs.renameSync(tmp,auth);
 const commercial=createPOS({dir:path.join(root,'data-pos'),agentOnly:true,backgroundPrinting:false,print:safePrint,quote:async()=>{throw Error('External routing disabled in QA')}});
 let pet=null;
 if(product==='pet'){
  const {createPet}=require(path.join(code,'pet.js')),opts={businessProfile:()=>commercial.businessSettings(),agentOnly:true,printReceipt:safePrint};
  pet={real:createPet({...opts,dir:path.join(root,'data-pet-real')}),test:createPet({...opts,dir:path.join(root,'data-pet-test'),testMode:true})};
 }
 const qaControl=()=>({environment:'qa',product,running:true,api:true,serverState:'running',database:true,linked:false,whatsapp:'unavailable',auto:false,tunnel:{edge:'connected',connector:'running',tls:'running'},printer:{mode:'off',detected:false},events:[]});
 const server=require(path.join(code,'app-api.js')).start({commercial,root,getSocket:()=>undefined,host:'127.0.0.1',port:0,pet,qaControl});
 // Retain the inner HTTP/TLS session across mobile navigation. The agent idle limit is longer.
 server.keepAliveTimeout=60000;server.headersTimeout=65000;
 server.once('listening',()=>process.send({port:server.address().port}));
 process.on('disconnect',()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
}
process.once('message',({key})=>{try{setup(key)}catch{process.exitCode=78;process.disconnect()}});
