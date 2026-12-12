// Isolated remote pilot: NEVER connects to the commercial port 8766.
import http from "node:http";
import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {readFileSync,writeFileSync,renameSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {spawn} from "node:child_process";
import {publishInterval,startupTimeout,proofTimeout,retryDelay,tunnelOutput} from "./tunnel-policy.mjs";
const root=join(homedir(),".tars-autoconnect");
const config=JSON.parse(readFileSync(join(root,"config.json"),"utf8"));
const hex=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
if(!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(config.registry)||!hex(config.key)||!hex(config.publish)||config.key===config.publish)throw Error("Configuración inválida");
const sign=s=>createHmac("sha256",config.key).update(s).digest("hex");
const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const products=[{name:"Personal",price:22000},{name:"Media",price:40000},{name:"Grande",price:58000}];
const ledgerPath=join(root,"demo-sales.json");
let orders=existsSync(ledgerPath)?JSON.parse(readFileSync(ledgerPath,"utf8")):[];
function persist(next){const tmp=ledgerPath+".tmp";writeFileSync(tmp,JSON.stringify(next),{mode:0o600});renameSync(tmp,ledgerPath);orders=next;}
function response(res,code,body){res.writeHead(code,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(body));}
async function body(req){let n=0;const parts=[];for await(const chunk of req){n+=chunk.length;if(n>2100000)throw Error("Solicitud demasiado grande");parts.push(chunk);}return JSON.parse(Buffer.concat(parts).toString("utf8"));}
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,"http://localhost");
  if(req.method==="GET"&&url.pathname==="/autoconnect/proof"){
   const n=url.searchParams.get("nonce");if(!hex(n))return response(res,400,{error:"Nonce inválido"});
   return response(res,200,{proof:sign("proof-v1\n"+n)});
  }
  if(!equal(req.headers.authorization||"","Bearer "+config.key))return response(res,401,{error:"Clave piloto incorrecta"});
  if(url.searchParams.get("mode")!=="test")return response(res,403,{error:"Solo piloto TEST"});
  if(req.method==="GET"&&url.pathname==="/api/dashboard"){
   const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bogota"});
   const daily=orders.filter(o=>today.format(o.createdAt)===today.format(Date.now()));
   const sum=a=>a.reduce((n,o)=>n+o.total,0),filter=url.searchParams.get("filter");
   const rows=["active","all","kitchen"].includes(filter)||!filter?orders:[];
   const offset=Math.max(0,Number(url.searchParams.get("offset"))||0);
   return response(res,200,{test:true,online:false,enabled:false,products,orders:rows.slice(offset,offset+50).map(({fingerprint,requestId,...o})=>o),nextOffset:rows.length>offset+50?offset+50:null,sales:sum(daily),salesCount:daily.length,posSales:sum(daily),whatsappSales:0,cashSales:sum(daily.filter(o=>o.payment==="cash")),transferSales:sum(daily.filter(o=>o.payment==="transfer")),stateCounts:{pending:0,preparing:orders.length,dispatched:0},pilot:true,deployment:"isolated-demo"});
  }
  if(req.method==="GET"&&url.pathname==="/api/inbox")return response(res,200,{conversations:[],online:false});
  if(req.method==="GET"&&url.pathname==="/api/session-health")return response(res,200,{state:"test"});
  if(req.method==="POST"&&url.pathname==="/api/action"){
   const a=await body(req);
   if(a.action!=="create")return response(res,403,{error:"Piloto: solo alta de ventas simuladas"});
   if(!/^[a-f0-9-]{36}$/.test(a.requestId||""))throw Error("Identificador inválido");
   if(!Array.isArray(a.items)||!a.items.length||a.items.length>3||new Set(a.items.map(i=>i.i)).size!==a.items.length||a.items.some(i=>!Number.isInteger(i.i)||!products[i.i]||!Number.isInteger(i.q)||i.q<1||i.q>30))throw Error("Productos inválidos");
   const total=a.items.reduce((n,i)=>n+products[i.i].price*i.q,0);
   if(a.payment==="cash"){if(!Number.isSafeInteger(a.cash)||a.cash<total||a.cash>99999999)throw Error("Efectivo inválido");}
   else if(a.payment==="transfer"){if(a.verified!==true||typeof a.photo!=="string"||a.photo.length>2000000)throw Error("Usa un comprobante ficticio");const p=Buffer.from(a.photo,"base64");if(p.length<4||p[0]!==255||p[1]!==216||p.at(-2)!==255||p.at(-1)!==217)throw Error("JPEG inválido");}
   else throw Error("Pago inválido");
   const fingerprint=sign(JSON.stringify([a.items,a.payment,a.cash||0,a.photo||""]));
   const prior=orders.find(o=>o.requestId===a.requestId);
   if(prior){if(prior.fingerprint!==fingerprint)return response(res,409,{error:"La solicitud original tiene otros datos"});return response(res,200,{message:"Venta de prueba ya registrada #"+prior.id});}
   if(orders.length>=1000)throw Error("Límite de ventas de piloto");
   const id="TEST-"+String(orders.length+1).padStart(4,"0"),now=Date.now();
   const o={id,requestId:a.requestId,fingerprint,test:true,source:"pos",name:"Consumidor de prueba",delivery:"pickup",items:a.items.map(i=>({i:i.i,q:i.q,name:products[i.i].name,qty:i.q,price:products[i.i].price})),total,payment:a.payment,cash:a.payment==="cash"?a.cash:0,createdAt:now,confirmedAt:now,stage:"confirmed",fulfillment:"preparing",status:"preparing",printStatus:"simulated"};
   persist([o,...orders]);return response(res,200,{message:"Venta de prueba #"+id+" · impresión simulada"});
  }
  return response(res,404,{error:"Ruta no disponible en piloto"});
 }catch(e){if(!res.headersSent)response(res,400,{error:String(e.message).slice(0,180)});}
});
server.requestTimeout=20000;server.headersTimeout=10000;server.maxConnections=32;
let child, retry, interval, killTimer, stopped=false, origin="", epoch=0;
let publishing=false, ready=false, nextPublish=0, lastProof=0, launched=0;
let publishFailures=0, launchFailures=0;

function stopTunnel(){
 const processToStop=child;
 if(!processToStop || killTimer)return;
 origin="";epoch++;
 processToStop.kill("SIGTERM");
 killTimer=setTimeout(()=>processToStop.kill("SIGKILL"),4000);
}

async function publish(){
 if(!origin||publishing||stopped||Date.now()<nextPublish)return;
 publishing=true;const current=origin,g=epoch;let phase="Verificando túnel";
 try{
  const nonce=randomBytes(32).toString("hex");
  const check=await fetch(current+"/autoconnect/proof?nonce="+nonce,{redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!check.ok||!equal((await check.json()).proof||"",sign("proof-v1\n"+nonce)))throw Error("Prueba de identidad fallida");
  if(g!==epoch||stopped)return;
  lastProof=Date.now();
  phase="Publicando registro";
  const expires=Math.floor(Date.now()/1000)+300;
  const r=await fetch(config.registry+"/v1/endpoint",{method:"PUT",redirect:"error",headers:{"Authorization":"Bearer "+config.publish,"Content-Type":"application/json"},body:JSON.stringify({origin:current,expires,signature:sign("endpoint-v1\n"+current+"\n"+expires)}),signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error("Registro HTTP "+r.status);
  if(g===epoch&&!stopped){
   nextPublish=Date.now()+publishInterval;
   publishFailures=0;launchFailures=0;
   if(!ready){ready=true;console.log("[AUTOCONNECT] Dirección publicada");}
   else console.log("[AUTOCONNECT] Registro renovado");
  }
 }catch(e){
  if(g===epoch&&!stopped){
   ready=false;publishFailures++;
   const delay=retryDelay(publishFailures);
   nextPublish=Date.now()+delay;
   const raw=e.cause?.code||e.code||e.name;
   const code=typeof raw==="string"&&/^[A-Z_a-z0-9]{1,40}$/.test(raw)?raw:"error";
   console.warn("[AUTOCONNECT]",phase+" · "+code+" · reintento en "+delay/1000+" s");
  }
 }finally{publishing=false;}
}

function supervise(){
 if(!child||killTimer||stopped)return;
 const now=Date.now();
 if((!origin && now-launched>startupTimeout) || (origin && now-(lastProof||launched)>proofTimeout)){
  console.warn("[TÚNEL] Sin respuesta; reiniciando el proceso de prueba");
  stopTunnel();
  return;
 }
 void publish();
}

function launch(){
 if(stopped)return;
 origin="";epoch++;ready=false;nextPublish=0;lastProof=0;publishFailures=0;launched=Date.now();
 console.log("[TÚNEL] Iniciando conexión HTTPS de prueba");
 child=spawn("cloudflared",["tunnel","--url","http://127.0.0.1:8878"],{stdio:["ignore","pipe","pipe"]});
 let registered=false;
 function inspect(stream){
  let buffer="";
  stream.on("data",chunk=>{
   const lines=(buffer+chunk.toString()).split(/\r?\n/);
   buffer=(lines.pop()||"").slice(-8192);
   for(const line of lines){
    if(stopped||killTimer)continue;
    const info=tunnelOutput(line);
    if(!origin&&info.origin){
     origin=info.origin;nextPublish=Date.now()+(registered?1000:10000);
     console.log("[TÚNEL] URL asignada; esperando disponibilidad");
    }
    if(info.connected&&!registered){
     registered=true;
     if(origin)nextPublish=Math.min(nextPublish,Date.now()+1000);
    }
   }
  });
 }
 inspect(child.stdout);inspect(child.stderr);
 child.on("error",e=>console.warn("[TÚNEL] cloudflared no inició:",e.code||"error"));
 child.on("close",()=>{
  clearTimeout(killTimer);killTimer=undefined;child=undefined;origin="";epoch++;
  if(!stopped){
   const delay=retryDelay(++launchFailures);
   console.warn("[TÚNEL] Reiniciando en "+delay/1000+" s");
   retry=setTimeout(launch,delay);
  }
 });
}

server.on("error",e=>{console.error("[PILOTO] No se pudo iniciar el puerto 8878:",e.code||"error");process.exitCode=1;});
server.listen(8878,"127.0.0.1",()=>{
 console.log("[PILOTO] Puerto 8878 · modo TEST");
 launch();interval=setInterval(supervise,1000);
});
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>{
 if(stopped)return;
 stopped=true;clearInterval(interval);clearTimeout(retry);stopTunnel();server.close();
 server.closeAllConnections();
});
