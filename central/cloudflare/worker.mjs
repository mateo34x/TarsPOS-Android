import {DurableObject} from 'cloudflare:workers';
import {hex64,initial,transition} from './core.mjs';
const json=(v,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const digest=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const token=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function parse(req){
 if(req.method!=='POST')return {};
 if(!req.body)return {};
 const reader=req.body.getReader();let n=0,parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>8192){await reader.cancel();throw Error('body size');}parts.push(value);}}finally{reader.releaseLock();}
 const buf=new Uint8Array(n);let offset=0;for(const p of parts){buf.set(p,offset);offset+=p.byteLength;}
 const v=JSON.parse(new TextDecoder().decode(buf));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('body');return v;
}
export class CentralStore extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS registry (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');}
 async fetch(req){
  try{
   const adminKey=this.env.TARS_CENTRAL_ADMIN_KEY;
   if(!hex64(adminKey))return json({error:'Central sin configurar'},503);
   const route=new URL(req.url).pathname,method=req.method;
   const auth=req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
   if(route!=='/v1/enroll'&&!auth)return json({error:'Acceso no autorizado'},401);
   let body;try{body=await parse(req);}catch{return json({error:'Solicitud inválida'},400);}
   if(route==='/v1/enroll'&&!hex64(body.code))return json({error:'Activación inválida'},401);
   const newToken=token();
   const [authHash,adminHash,codeHash,newHash]=await Promise.all([auth?digest(auth):null,digest(adminKey),hex64(body.code)?digest(body.code):null,digest(newToken)]);
   const result=this.ctx.storage.transactionSync(()=>{
    const row=this.ctx.storage.sql.exec('SELECT data FROM registry WHERE id=1').toArray()[0];
    const db=row?JSON.parse(row.data):initial();
    const r=transition(db,{route,method,authHash,adminHash,codeHash,newHash,newToken,newId:crypto.randomUUID(),now:Date.now(),body});
    if(r.changed)this.ctx.storage.sql.exec('INSERT INTO registry(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(db));
    return r;
   });
   return json(result.data,result.status);
  }catch{return json({error:'Central temporalmente no disponible'},503);}
 }
}
export default {async fetch(req,env){
 const p=new URL(req.url).pathname;
 if(p==='/health'&&req.method==='GET')return json({service:'TARS Central',version:'0.0.4',configured:hex64(env.TARS_CENTRAL_ADMIN_KEY)});
 if(!['GET','POST'].includes(req.method)||!p.startsWith('/v1/'))return json({error:'Ruta no disponible'},404);
 if(p!=='/v1/enroll'&&!/^Bearer [a-f0-9]{64}$/.test(req.headers.get('Authorization')||''))return json({error:'Acceso no autorizado'},401);
 return env.CENTRAL.get(env.CENTRAL.idFromName('tars-central-registry-v1')).fetch(req);
}};
