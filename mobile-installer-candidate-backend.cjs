// Test fixture only: starts Codex's real commercial module with synthetic data.
// Never runs a product installer, Baileys, printer, Cloudflare AI, or production control API.
'use strict';
const path=require('node:path'),fs=require('node:fs');
const [source,root,product]=process.argv.slice(2);
if(!process.send||!['pos','pet'].includes(product)||process.env.HOME!==root||
   process.cwd()!==root||fs.readdirSync(root).length!==0||!path.basename(root).startsWith('tars-candidate-'))
 throw Error('Disposable candidate home is required');
global.fetch=async()=>{throw Error('External fetch disabled in candidate QA')};
const config=require(path.join(source,'server/installer/config.cjs'));
config.create(root,{name:'QA '+product,address:'',phone:''});config.apply(config.read(root));
const commercialDir=path.join(source,'server/commercial');
const access=require(path.join(commercialDir,'access.js')),key=access.issue(root,'qa-probe');
const {createPOS}=require(path.join(commercialDir,'commercial.js'));
const commercial=createPOS({dir:path.join(root,'data-pos'),agentOnly:true,backgroundPrinting:false,print:async()=>{throw Error('QA printing disabled')}});
let pet=null;
if(product==='pet'){
 const {createPet}=require(path.join(commercialDir,'pet.js'));
 const opts={businessProfile:()=>commercial.businessSettings(),agentOnly:true};
 pet={real:createPet({...opts,dir:path.join(root,'data-pet-real')}),test:createPet({...opts,dir:path.join(root,'data-pet-test'),testMode:true})};
}
const server=require(path.join(commercialDir,'app-api.js')).start({commercial,root,getSocket:()=>undefined,host:'127.0.0.1',port:0,pet});
server.once('listening',()=>process.send({port:server.address().port,key}));
process.on('disconnect',()=>{server.closeAllConnections();server.close(()=>process.exit(0))});
