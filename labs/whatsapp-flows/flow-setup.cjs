'use strict';
// Creates only a new lab draft; never touches existing flows or production numbers.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),readline=require('node:readline/promises');
const {admin,assertSchema}=require('./flow-admin.cjs'),{validFlow}=require('./protocol.cjs'),schema=require('./address-flow.json');
process.umask(0o077);
const home=path.join(os.homedir(),'.tars-whatsapp-flow-lab'),file=path.join(home,'flow-draft-v8.json'),configFile=path.join(home,'local-config.json');
const write=(f,v)=>{fs.mkdirSync(home,{recursive:true,mode:0o700});fs.writeFileSync(f,JSON.stringify(v,null,2),{mode:0o600});fs.chmodSync(f,0o600);};
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const guide=()=>console.log('V8 · Formulario nativo\n1. Abre https://developers.facebook.com/apps/ y configura WhatsApp en una aplicación de prueba propia.\n2. Copia el WABA ID, la versión Graph API y el token con permiso de gestión WhatsApp Business.\n3. Consulta META-V8.md para crear y publicar desde Termux, o usa WhatsApp Manager > Flows.\nNo uses un número de producción ni compartas el token. El Flow JSON local no necesita endpoint.');
(async()=>{
 const mode=process.argv[2]||'guide';assertSchema(schema);
 if(mode==='guide')return guide();
 if(!['create','publish','status'].includes(mode))throw Error('Uso: flow-setup.cjs guide|create|status|publish');
 const waba=process.env.TARS_META_WABA_ID;if(!validFlow(waba))throw Error('Configura TARS_META_WABA_ID de tu cuenta de prueba');
 const api=admin({token:process.env.TARS_META_TOKEN,version:process.env.TARS_META_API_VERSION});
 if(!process.stdin.isTTY)throw Error('Terminal interactiva requerida');
 const rl=readline.createInterface({input:process.stdin,output:process.stdout});
 const ask=async q=>(await rl.question(q)).trim();
 try{
  if(mode==='create'){
   if(fs.existsSync(file))throw Error('Ya hay un Flow local de V8; usa status o publish. No se crea un duplicado.');
   if(await ask('WABA de prueba ***'+waba.slice(-4)+' · escribe CREAR BORRADOR para crear un nuevo Flow: ')!=='CREAR BORRADOR')return console.log('Cancelado.');
   const id=await api.create(waba);write(file,{id,waba,uploaded:false});
   console.log('Borrador creado: '+id);
   const result=await api.upload(id,schema);console.log('Validación de Meta: '+JSON.stringify(result));
   if(!result.success||!Array.isArray(result.errors)||result.errors.length){process.exitCode=1;return;}
   write(file,{id,waba,uploaded:true});console.log('JSON aceptado. Revisa en WhatsApp Manager; ejecuta publish cuando lo autorices.');return;
  }
  if(!fs.existsSync(file))throw Error('No hay borrador creado por V8. Usa create o publica manualmente en Meta.');
  const local=read(file);if(local.waba!==waba||!validFlow(local.id))throw Error('Cuenta de prueba diferente al borrador local');
  const state=await api.status(local.id);
  if(state.id!==local.id||state.whatsapp_business_account?.id!==waba)throw Error('Meta no confirmó titularidad del Flow en la cuenta de prueba');
  console.log('Flow '+local.id+' · '+state.status+' · errores: '+(Array.isArray(state.validation_errors)?state.validation_errors.length:'no disponible'));
  if(mode==='status')return;
  if(!local.uploaded||state.status!=='DRAFT'||!Array.isArray(state.validation_errors)||state.validation_errors.length)throw Error('El borrador no está listo para publicación; revisa Meta.');
  if(await ask('Publicación del Flow de prueba · escribe PUBLICAR FLOW para confirmar: ')!=='PUBLICAR FLOW')return console.log('Cancelado.');
  if(!await api.publish(local.id))throw Error('Meta no confirmó publicación');
  const verified=await api.status(local.id);if(verified.status!=='PUBLISHED'||verified.id!==local.id||verified.whatsapp_business_account?.id!==waba)throw Error('Publicación aún no verificada; comprueba WhatsApp Manager');
  const config=fs.existsSync(configFile)?read(configFile):{};write(configFile,{...config,flowId:local.id});
  console.log('FLOW PUBLICADO · '+local.id+' · ID guardado localmente para V8. No se envió ningún mensaje.');
 }finally{rl.close();}
})().catch(e=>{console.error('V8: '+String(e.message).slice(0,300));process.exitCode=1;});
