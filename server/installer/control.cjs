'use strict';
const http=require('node:http'),net=require('node:net'),fs=require('node:fs'),path=require('node:path'),{execFile,spawn}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile);
const access=require('./access');
function createControl({root=__dirname,home=process.env.HOME,prefix=process.env.PREFIX,port=8766,upstream=8768,ops}={}){
 const svc='tars-installer-pos',svdir=path.join(prefix,'var/service'),env={...process.env,SVDIR:svdir};
 const bin=n=>path.join(prefix,'bin',n);
 const run=(n,args,timeout=30000)=>exec(bin(n),args,{env,timeout,maxBuffer:65536});
 const sv=async(...args)=>(await run('sv',args)).stdout.trim();
 const serviceState=async name=>{
  if(!fs.existsSync(path.join(svdir,name)))return 'not_configured';
  try{const state=await sv('status',name);return /^run:/.test(state)?'running':/^down:/.test(state)?'stopped':'unavailable';}
  catch{return 'unavailable';}
 };
 const isRunning=async()=>await serviceState(svc)==='running';
 const apiHealth=async(authorization)=>{try{const r=await fetch('http://127.0.0.1:'+upstream+'/api/session-health?mode=real',{headers:{Authorization:authorization},signal:AbortSignal.timeout(2000)});return r.ok?await r.json():null;}catch{return null;}};
 let job=null,pairing=null,pairOwner=null,lastEvents=[],databaseCheck,usbCheck,usbPermission,lastPrint='';
 const journal=path.join(root,'.control-events.json');
 try{const events=JSON.parse(fs.readFileSync(journal,'utf8'));if(Array.isArray(events))lastEvents=events.filter(x=>Number.isFinite(x.at)&&typeof x.message==='string'&&x.message.length<=200).slice(-30);}catch{}
 function log(message){
  lastEvents=[...lastEvents,{at:Date.now(),message}].slice(-30);
  try{require('./recovery-store').atomic(journal,JSON.stringify(lastEvents));}catch{}
 }
 function databaseStatus(){
  try{
   const file=path.join(root,'data-pos','orders.json');
   const stat=fs.statSync(file);
   if(databaseCheck?.ino===stat.ino&&databaseCheck.mtime===stat.mtimeMs)return databaseCheck.valid;
   const valid=require('./recovery-store').inspect(file).primary.valid===true;
   databaseCheck={ino:stat.ino,mtime:stat.mtimeMs,valid};
   return valid;
  }catch{return false;}
 }
 async function checkUsb(){
  if(usbCheck&&Date.now()-usbCheck.at<12000)return usbCheck;
  const driver=fs.existsSync(path.join(home,'TarsPOS','printer_dynamic'));
  try{
   const device=await require('./usb-printer').usbDevice(3000);
   if(usbPermission?.device!==device)usbPermission=null;
   return usbCheck={at:Date.now(),detected:true,driver,permission:usbPermission?.status||'unknown'};
  }catch{usbPermission=null;return usbCheck={at:Date.now(),detected:false,driver,permission:'unknown'};}
 }
 class ControlError extends Error {}
 const operationErrors={
  start:'No se pudo iniciar el POS. Revisa el estado del servicio.',
  stop:'No se confirmó la parada del POS.',
  restart:'No se confirmó el reinicio del POS.',
  backup:'No se completó el respaldo privado.',
  autoOn:'No se pudo habilitar el arranque automático.',
  autoOff:'No se pudo deshabilitar el arranque automático.',
  printer:'Comprueba la conexión USB y concede permiso en el Android servidor.',
  printerTest:'Impresión no confirmada. Comprueba el papel antes de repetir.',
  pair:'Vinculación no completada. Revisa Dispositivos vinculados.'
 };
 function linked(){try{const c=JSON.parse(fs.readFileSync(path.join(root,'baileys_auth_info','creds.json')));return !!(c.registered||c.account);}catch{return false;}}
 async function cloudflareEdge(connector){
  if(connector!=='running')return 'unavailable';
  try{
   const launcher=fs.readFileSync(path.join(svdir,'tars-private-tunnel','run'),'utf8');
   if(!launcher.includes('--metrics 127.0.0.1:20246 '))return 'unknown';
   const r=await fetch('http://127.0.0.1:20246/ready',{redirect:'error',signal:AbortSignal.timeout(1200)});
   return r.ok?'connected':r.status===503?'disconnected':'unknown';
  }catch{return 'unknown';}
 }
 async function status(authorization){
  const [serverState,tunnel,tls,usb]=await Promise.all([
   serviceState(svc),serviceState('tars-private-tunnel'),serviceState('tars-private-tls'),checkUsb()
  ]);
  const running=serverState==='running';
  const [h,edge]=await Promise.all([running?apiHealth(authorization):null,cloudflareEdge(tunnel)]);
  const auto=fs.existsSync(path.join(svdir,svc))&&!fs.existsSync(path.join(svdir,svc,'down'))&&
    fs.existsSync(path.join(home,'.termux/boot/tars-installer'));
  const {at,...printer}=usb;
  return {running,serverState,api:!!h,whatsapp:h?.state||'unavailable',database:databaseStatus(),linked:linked(),auto,
   tunnel:{connector:tunnel,tls,edge},printer:{...printer,mode:h?.printerMode||'unknown',lastPrint},
   central:centralStatus(),job,events:lastEvents,printerEvents:require('./usb-printer').printJournal().events,printerPaused:require('./usb-printer').printJournal().paused,pairing:pairing?{code:authorization===pairOwner?(pairing.code||''):'',state:pairing.state}:null,
   linkedPhone:(()=>{if(!linked())return '';try{const p=JSON.parse(fs.readFileSync(path.join(root,'baileys_auth_info','tars-linked.json'),'utf8')).phone;return /^[1-9]\d{7,14}$/.test(p)?'•••• '+p.slice(-4):'';}catch{return '';}})()};
 }
 function centralStatus(){
  const available=fs.existsSync(path.join(root,'central-enroll.sh'));
  try{const dir=path.join(home,'.tars-central-agent'),c=JSON.parse(fs.readFileSync(path.join(dir,'config.json'),'utf8'));
   if(c.origin!=='https://tarspos-android.mateo15rg.workers.dev'||(c.product!==undefined&&c.product!=='pos')||!(/^[a-f0-9-]{36}$/.test(c.id))||!(/^[a-f0-9]{64}$/.test(c.key)))throw Error('invalid');
   let ack=null;try{ack=JSON.parse(fs.readFileSync(path.join(dir,'last-control-ack.json'),'utf8'));}catch{}
   return {available,linked:true,id:c.id,origin:c.origin,lastAck:ack?.id===c.id?ack.at:null};
  }catch{return {available,linked:false,origin:'https://tarspos-android.mateo15rg.workers.dev'};}
 }
 const implementations={
  async centralEnroll(authorization,phone,data){
   return implementations.centralSetup(data,false);
  },
  async centralRepair(){return implementations.centralSetup({},true);},
  async centralSetup(data,resume){
   const status=centralStatus();
   if(!status.available)throw new ControlError('Actualiza el instalador POS antes de vincular.');
   if(resume!==status.linked)throw new ControlError(status.linked?'Ya vinculado. Usa verificar agente.':'Registra el código de activación primero.');
   const p=spawn(bin('bash'),[path.join(root,'central-enroll.sh'),resume?'--resume':data.origin],{env,stdio:['pipe','ignore','ignore']});
   p.stdin.on('error',()=>{});p.stdin.end(resume?'':data.code+'\n');
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{p.kill();reject(new ControlError('Activación no confirmada. Consulta estado antes de repetir.'));},240000);
    p.once('error',()=>{clearTimeout(timer);reject(new ControlError('No se pudo iniciar la vinculación.'));});
    p.once('close',c=>{clearTimeout(timer);c===0?resolve():reject(new ControlError('Vinculación no confirmada. Consulta estado antes de repetir.'));});});
  },
  async start(){await run('termux-wake-lock',[]).catch(()=>{});await sv('-w','20','start',svc);},
  async stop(){await sv('-w','30','stop',svc);},
  async restart(){await sv('-w','30','stop',svc);await implementations.start();},
  async backup(){const was=await isRunning();await implementations.stop();try{const folder=path.join(home,'tars-respaldos');fs.mkdirSync(folder,{recursive:true,mode:0o700});const out=fs.mkdtempSync(path.join(folder,'installer-'));await run('flock',['-n',path.join(root,'.lock'),bin('tar'),'--exclude=node_modules','--exclude=.lock','--exclude=.access-lock','-C',root,'-cf',path.join(out,'pos.tar'),'.'],180000);const hash=(await run('sha256sum',[path.join(out,'pos.tar')],180000)).stdout.split(/\s+/)[0];fs.writeFileSync(path.join(out,'SHA256SUMS'),hash+'  pos.tar\n',{mode:0o600});log('Respaldo privado: '+path.basename(out));}finally{if(was)await implementations.start();}},
  async autoOn(){const dir=path.join(home,'.termux/boot');fs.mkdirSync(dir,{recursive:true,mode:0o700});const f=path.join(dir,'tars-installer');if(!fs.existsSync(f))fs.writeFileSync(f,'#!'+bin('bash')+'\ntermux-wake-lock\nsource "'+prefix+'/etc/profile.d/start-services.sh"\n',{mode:0o700,flag:'wx'});fs.rmSync(path.join(svdir,svc,'down'),{force:true});},
  async autoOff(){fs.writeFileSync(path.join(svdir,svc,'down'),'',{mode:0o600});},
  async printer(){
   const usb=require('./usb-printer');
   const device=await usb.usbDevice().catch(()=>{throw new ControlError('No se detecta una impresora única por USB.');});
   try{const granted=await usb.preparePrinter();usbPermission={device:granted,status:'granted'};}
   catch{usbPermission={device,status:'denied'};throw new ControlError(operationErrors.printer);}
   finally{usbCheck=null;}
  },
  async printerTest(authorization){
   if(!await isRunning())throw new ControlError('Inicia el POS para hacer la impresión de prueba.');
   lastPrint='sending';
   try{
    const response=await fetch('http://127.0.0.1:'+upstream+'/api/action?mode=test',{
     method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},
     body:JSON.stringify({action:'printerTest'}),signal:AbortSignal.timeout(125000),redirect:'error'
    });
    if(!response.ok)throw new ControlError(operationErrors.printerTest);
    const usb=await checkUsb();
    if(usb.detected){
     const device=await require('./usb-printer').usbDevice().catch(()=>null);
     if(device)usbPermission={device,status:'granted'};
    }
    lastPrint='sent';log('Datos de prueba enviados por USB. Comprueba el papel.');
   }catch{
    lastPrint='uncertain';
    throw new ControlError(operationErrors.printerTest);
   }finally{usbCheck=null;}
  },
  async pair(authorization,phone){
   if(typeof phone!=='string'||!/^[1-9]\d{7,14}$/.test(phone))throw new ControlError('Introduce un número internacional válido.');
   if(linked())throw new ControlError('Ya hay credenciales vinculadas. No se reemplazan sin revisar Dispositivos vinculados.');
   await implementations.stop();
   pairing={state:'waiting',code:''};pairOwner=authorization;
   try{
    const p=spawn(bin('flock'),['-n','-E','73','--no-fork',path.join(root,'.lock'),bin('node'),path.join(root,'runtime.cjs'),'--pair'],{env,stdio:['pipe','pipe','ignore']});
    p.stdin.on('error',()=>{});p.stdin.end(phone+'\n');
    let buffer='';
    p.stdout.on('data',b=>{buffer=(buffer+b.toString()).slice(-2048);const m=buffer.match(/Código de vinculación \(solo local\): ([A-Z0-9-]{8,12})/i);if(m){pairing.code=m[1];pairing.state='code';}});
    await new Promise((resolve,reject)=>{p.on('error',reject);p.on('close',c=>c===0&&linked()?resolve():reject(new ControlError('Vinculación no completada. Comprueba WhatsApp; el POS se iniciará de nuevo.')));});
   }finally{
    pairing=null;pairOwner=null;
    // Pairing owns the same runtime lock, so restart POS even if the attempt fails.
    await implementations.start();
   }
  }
 };
 const actions=ops||implementations;
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
 function authorized(req){try{return access.identify(root,req.headers.authorization)?.role==='admin';}catch{return false;}}
 function proxy(req,res){const u=http.request({host:'127.0.0.1',port:upstream,path:req.url,method:req.method,headers:req.headers,timeout:120000},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});u.on('timeout',()=>u.destroy());u.on('error',()=>{if(!res.headersSent)send(res,503,{error:'Servidor POS detenido o no disponible; usa Control del servidor'});else res.destroy();});req.on('aborted',()=>u.destroy());res.on('close',()=>u.destroy());req.pipe(u);}
 const server=http.createServer(async(req,res)=>{
  if(!authorized(req))return send(res,401,{error:'Clave incorrecta o revocada'});
  let url;try{url=new URL(req.url,'http://127.0.0.1');}catch{return send(res,400,{error:'Ruta inválida'});}
  if(url.pathname!=='/api/server-control')return proxy(req,res);
  if(req.method==='GET'){try{return send(res,200,await status(req.headers.authorization));}catch{return send(res,503,{error:'Estado no disponible'});}}
  if(req.method!=='POST')return send(res,405,{error:'Método inválido'});
  try{
   let chunks=[],len=0;for await(const chunk of req){len+=chunk.length;if(len>1024)return send(res,413,{error:'Solicitud demasiado grande'});chunks.push(chunk);}
   const data=JSON.parse(Buffer.concat(chunks));if(!data||Array.isArray(data)||data.action==='centralSetup'||!Object.hasOwn(actions,data.action)||typeof actions[data.action]!=='function')return send(res,400,{error:'Acción no permitida'});
   if(data.action==='pair'){
    if(Object.keys(data).length!==2||typeof data.phone!=='string'||!/^[1-9]\d{7,14}$/.test(data.phone))return send(res,400,{error:'Introduce un número internacional válido (8–15 dígitos).'});
   }else if(data.action==='centralEnroll'){
    if(Object.keys(data).length!==3||data.origin!=='https://tarspos-android.mateo15rg.workers.dev'||typeof data.code!=='string'||!/^[a-f0-9]{64}$/.test(data.code))return send(res,400,{error:'Activación POS inválida'});
   }else if(Object.keys(data).length!==1)return send(res,400,{error:'Acción no permitida'});
   if(!authorized(req))return send(res,401,{error:'Clave revocada'});
   if(job?.state==='running')return send(res,409,{error:'Hay una operación en curso'});
   const action=data.action;job={action,state:'running',at:Date.now()};log('Inicio: '+action);
   const authorization=req.headers.authorization;
   Promise.resolve().then(()=>actions[action](authorization,data.phone,data)).then(()=>{
    job.state='done';log('Completado: '+action);
   },error=>{
    job.state='error';job.message=error instanceof ControlError?error.message:operationErrors[action]||'Operación no confirmada.';
    log(job.message);
   });
   return send(res,202,{message:'Operación iniciada; consulta estado',job});
  }catch{return send(res,400,{error:'Solicitud inválida'});}
 });
 server.on('upgrade',(req,socket,head)=>{
  if(!authorized(req)||!req.url.startsWith('/api/inbox/ws?')){socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return;}
  const u=net.connect(upstream,'127.0.0.1',()=>{u.write(req.method+' '+req.url+' HTTP/'+req.httpVersion+'\r\n'+req.rawHeaders.reduce((a,v,i)=>a+(i%2?v+'\r\n':v+': '),'')+'\r\n');if(head.length)u.write(head);socket.pipe(u).pipe(socket);});const close=()=>{u.destroy();socket.destroy();};u.on('error',close);socket.on('error',close);u.on('close',close);socket.on('close',close);
 });
 server.requestTimeout=30000;server.maxConnections=64;server.listen(port,'127.0.0.1');return server;
}
if(require.main===module)createControl();
module.exports={createControl};
