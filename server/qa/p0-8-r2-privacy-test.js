'use strict';
// P0-8-R2: regressions for whole known PII values and actual distribution paths.
// All fixtures are synthetic; no provider, WhatsApp, network or live services.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createPiiRedactor}=require('../commercial/pii-redactor');
const {createIntelligence}=require('../commercial/intelligence');
const server=path.resolve(__dirname,'..');
const fixture=(message,draft,extra={})=>({message:{text:message},state:{draft},...extra});
const tmp=t=>{const p=fs.mkdtempSync(path.join(os.tmpdir(),'tars-p08r2-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));return p;};

test('R2-01: nombre corto conocido no sustituye partes de productos o palabras comerciales',()=>{
 const r=createPiiRedactor();
 const input=fixture('Quiero una banana para mañana, Ana.',{name:'Ana'});
 const v=r.redactView(input);
 assert.equal(v.message.text,'Quiero una banana para mañana, [nombre_1].');
 assert.equal(r.restore('[nombre_1]'),'Ana');
 assert.equal(input.state.draft.name,'Ana');
 assert.equal(v.state.draft.name,undefined);
});

test('R2-02: Unicode, mayúsculas, tildes NFC/NFD y límites de letras y dígitos',()=>{
 const r=createPiiRedactor();
 const v=r.redactView(fixture('Quiero un súperJosé y un José2; JOSÉ, jose\u0301.',{name:'Jose\u0301'}));
 assert.equal(v.message.text,'Quiero un súperJosé y un José2; [nombre_1], [nombre_1].');
 assert.equal(r.restore('[nombre_1]').normalize('NFC'),'José');
});

test('R2-03: nombre compuesto, coincidencias completas, puntuación y texto intacto',()=>{
 const r=createPiiRedactor();
 const v=r.redactView(fixture('María José, María Joséfina y antimaría José. (MARÍA JOSÉ)',{recipientName:'María José'}));
 assert.equal(v.message.text,'[nombre_1], María Joséfina y antimaría José. ([nombre_1])');
 assert.equal(r.restore('[nombre_1]'),'María José');
});

test('R2-04: no sustituye un marcador existente al recordar otro campo con igual palabra',()=>{
 const r=createPiiRedactor();
 const v=r.redactView(fixture('Ana y nombre.',{name:'Ana',recipientName:'nombre'}));
 assert.equal(v.message.text,'[nombre_1] y [nombre_2].');
 assert.equal(r.restore(v.message.text),'Ana y nombre.');
});

test('R2-05: números y direcciones conocidos no ocultan cantidades ni otras direcciones',()=>{
 const r=createPiiRedactor();
 const v=r.redactView(fixture('Total 18000 y código 19000; 8000, Calle 10 #20-30.',{phone:'8000',address:'Calle 10 #20-30'}));
 assert.equal(v.message.text,'Total 18000 y código 19000; [telefono_1], [direccion_2].');
 assert.equal(r.restore('[direccion_2]'),'Calle 10 #20-30');
});

test('R2-06: runtimeDecide conserva contexto con privacidad activa y no altera el payload cuando está apagada o ausente',async t=>{
 const view=fixture('Quiero una banana para mañana, Ana.',{name:'Ana'},{
  history:[{role:'user',text:'Ana quiere una banana'}],
  results:[{say:'Ana pidió una banana para mañana'}]
 });
 for(const enabled of [true,false,undefined]){
  const home=tmp(t),cfg=path.join(home,'.tars-intelligence');fs.mkdirSync(cfg);
  fs.writeFileSync(path.join(cfg,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40),autonomous:true,redactPersonalData:enabled}),{mode:0o600});
  let sent;
  const ai=createIntelligence({home,fetcher:async(_url,o)=>{
   sent=JSON.parse(JSON.parse(o.body).messages[1].content);
   return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({tool:'reply',args:{text:enabled?'Hola [nombre_1]':'Hola Ana'}})}}],usage:{prompt_tokens:5,completion_tokens:5}})};
  }});
  const plan=await ai.runtimeDecide(view,{scope:'test',system:'SYS'});
  assert.equal(plan.args.text,'Hola Ana');
  if(enabled){
   assert.equal(sent.message.text,'Quiero una banana para mañana, [nombre_1].');
   assert.equal(sent.history[0].text,'[nombre_1] quiere una banana');
   assert.equal(sent.results[0].say,'[nombre_1] pidió una banana para mañana');
   assert.equal(sent.state.draft.name,undefined);
  }else assert.deepEqual(sent,view);
 }
});

function run(command,args,options={}){
 const r=spawnSync(command,args,{encoding:'utf8',timeout:60000,...options});
 assert.equal(r.status,0,`${command} ${args.join(' ')}\n${r.error||''}\n${r.stdout}\n${r.stderr}`);
 return r.stdout;
}
function sandbox(t){
 const home=tmp(t),bin=path.join(home,'bin'),prefix=path.join(home,'prefix');
 fs.mkdirSync(bin);
 // Only external npm packages/supervisor are simulated. The actual Bash scripts,
 // copying, config creation, runtime.cjs --check, Node module loading and upgrade run.
 fs.writeFileSync(path.join(bin,'npm'),`#!/bin/bash
set -eu
mkdir -p node_modules/pino node_modules/@whiskeysockets/baileys
printf 'module.exports=()=>({});\\n' > node_modules/pino/index.js
printf 'module.exports=function(){};\\n' > node_modules/@whiskeysockets/baileys/index.js
`,{mode:0o700});
 fs.writeFileSync(path.join(bin,'sv'),'#!/bin/sh\nexit 1\n',{mode:0o700});
 const env={...process.env,HOME:home,PREFIX:prefix,PATH:bin+path.delimiter+process.env.PATH};
 return {home,env,root:path.join(home,'.tars-pos-installer')};
}
function checkModules(root,env,overlay=false){
 assert.deepEqual(fs.readFileSync(path.join(root,'pii-redactor.js')),fs.readFileSync(path.join(server,'commercial','pii-redactor.js')));
 run(process.execPath,['-e',`
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[1];const requireHere=require('node:module').createRequire(path.join(root,'__qa.js'));
for(const file of fs.readdirSync(root).filter(x=>x.endsWith('.js')&&x!=='index.js')){
 const source=fs.readFileSync(path.join(root,file),'utf8');
 for(const m of source.matchAll(/require\\(['"]\\.\\/([^'"]+)['"]\\)/g))requireHere.resolve('./'+m[1]);
}
assert.equal(typeof requireHere('./intelligence').createIntelligence().runtimeDecide,'function');
assert.equal(typeof requireHere('./commercial').createPOS,'function');
assert.equal(typeof requireHere('./tars-runtime-bridge').createBridge,'function');
`,root],{cwd:root,env});
}

test('R2-07: install.sh prepare copia y carga los módulos desde una instalación limpia aislada',t=>{
 const {root,env}=sandbox(t);
 const out=run('bash',[path.join(server,'installer','install.sh'),'prepare'],{env,input:'TARS QA\n\n'});
 assert.match(out,/CONFIGURACION Y MODULOS OK/);
 checkModules(root,env);
});

test('R2-08: upgrade.sh agrega el nuevo módulo y conserva datos y sesión sintéticos',t=>{
 const {root,env}=sandbox(t);fs.mkdirSync(root);
 require('../installer/config.cjs').create(root,{name:'TARS QA',address:'',phone:''});
 fs.mkdirSync(path.join(root,'baileys_auth_info'));
 const auth=path.join(root,'baileys_auth_info','creds.json'),orders=path.join(root,'data-pos','orders.json'),business=path.join(root,'business.json');
 fs.writeFileSync(auth,'{"registered":true,"synthetic":true}');
 const before=[auth,orders,business].map(f=>fs.readFileSync(f));
 const out=run('bash',[path.join(server,'installer','upgrade.sh')],{env});
 assert.match(out,/CONFIGURACION Y MODULOS OK/);
 checkModules(root,env);
 assert.deepEqual([auth,orders,business].map(f=>fs.readFileSync(f)),before);
});

test('R2-09: paquete overlay contiene el cierre de dependencias comerciales locales',t=>{
 const home=tmp(t),archive=path.join(home,'overlay.tgz');
 run('bash',[path.join(server,'termux','build-package.sh'),archive]);
 run('tar',['-xzf',archive,'-C',home]);
 const packageDir=path.join(home,fs.readdirSync(home).find(x=>x.startsWith('TARS-POS-')));
 run('sha256sum',['-c','SHA256SUMS'],{cwd:packageDir});
 checkModules(path.join(packageDir,'overlay'),{...process.env,HOME:home},true);
});
