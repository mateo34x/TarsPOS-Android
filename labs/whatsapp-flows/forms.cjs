'use strict';
const http=require('node:http'),{randomBytes,timingSafeEqual}=require('node:crypto');
const TTL=600000;
function publicOrigin(value,local=false){
 const u=new URL(value);
 if((u.protocol!=='https:'&&!(local&&u.protocol==='http:'&&u.hostname==='127.0.0.1'))||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Usa un origen HTTPS propio, sin ruta, usuario ni parámetros.');
 return u.origin;
}
function fields(raw){
 const params=new URLSearchParams(raw),names=['address','neighborhood','notes'];
 if([...params.keys()].some(k=>!names.includes(k))||names.some(k=>params.getAll(k).length>1))return null;
 const out=Object.fromEntries(names.map(k=>[k,(params.get(k)||'').trim()]));
 const safe=(v,min,max)=>v.length>=min&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
 if(!safe(out.address,5,240)||!safe(out.neighborhood,2,100)||!safe(out.notes,0,240))return null;
 return out;
}
const page=(title,body)=>'<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style> *{box-sizing:border-box}body{margin:0;background:#eef2f4;color:#14252b;font:16px system-ui,sans-serif}main{max-width:460px;margin:32px auto;padding:24px;background:#fff;border-radius:20px;box-shadow:0 6px 30px #102b4010}h1{font-size:25px;margin:10px 0}p{line-height:1.5;color:#50636c}small{letter-spacing:2px;color:#087c68;font-weight:800}label{display:block;font-weight:650;margin-top:20px}input{display:block;width:100%;padding:13px;margin-top:7px;border:1px solid #b5c3ca;border-radius:10px;font:inherit}button{width:100%;border:0;background:#087c68;color:white;font:700 17px system-ui;padding:15px;border-radius:12px;margin-top:25px}footer{margin-top:20px;font-size:13px;color:#50636c}@media(max-width:480px){main{margin:12px}}</style></head><body><main><small>TARS FORMS · LAB</small><h1>'+title+'</h1>'+body+'<footer>Laboratorio sin ventas. Usa únicamente datos ficticios.</footer></main></body></html>';
const form=()=>page('Datos de domicilio','<p>Completa los datos de entrega de prueba. El enlace vence y solo permite un envío.</p><form method="post"><label>Dirección *<input name="address" required minlength="5" maxlength="240" placeholder="Ej. Mz 3 casa 1" autocomplete="off"></label><label>Barrio *<input name="neighborhood" required minlength="2" maxlength="100" placeholder="Ej. Centro ficticio" autocomplete="off"></label><label>Indicaciones adicionales<input name="notes" maxlength="240" placeholder="Opcional" autocomplete="off"></label><button type="submit">Confirmar datos</button></form>');
async function startForms({base='',port=8789,clock=Date.now,ttl=TTL}={}){
 if(!Number.isInteger(port)||port<0||port>65535||!Number.isFinite(ttl)||ttl<=0||ttl>TTL)throw Error('Configuración inválida');
 let origin=base?publicOrigin(base):'',status='open',expires=clock()+ttl,resolveResult;
 const token=randomBytes(32).toString('hex'),route='/f/'+token;
 const result=new Promise(resolve=>{resolveResult=resolve;});
 const samePath=p=>p.length===route.length&&timingSafeEqual(Buffer.from(p),Buffer.from(route));
 const send=(res,code,body)=>{res.writeHead(code,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Permissions-Policy':'geolocation=(), camera=(), microphone=()'});res.end(body);};
 const closeState=()=>{if(status==='open'){status='closed';resolveResult(null);}};
 const server=http.createServer(async(req,res)=>{
  try{
   const rawPath=req.url||'';
   if(!/^\/f\/[0-9a-f]{64}$/.test(rawPath)||!samePath(rawPath))return send(res,404,page('Enlace no disponible','<p>El enlace no es válido.</p>'));
   if(status!=='open'||clock()>=expires){closeState();return send(res,410,page('Enlace cerrado','<p>Este enlace ya se usó o venció.</p>'));}
   if(req.method==='GET')return send(res,200,form());
   if(req.method!=='POST')return send(res,405,page('Método no permitido',''));
   if(req.headers.origin!==origin||!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))return send(res,403,page('Envío no autorizado','<p>Abre nuevamente el enlace original.</p>'));
   let size=0;const chunks=[];
   for await(const chunk of req){size+=chunk.length;if(size>4096){send(res,413,page('Datos demasiado largos',''));return;}chunks.push(chunk);}
   const data=fields(Buffer.concat(chunks).toString('utf8'));
   if(!data)return send(res,422,page('Revisa los campos','<p>Vuelve atrás y completa los campos obligatorios.</p>'));
   if(status!=='open'||clock()>=expires){closeState();return send(res,410,page('Enlace cerrado',''));}
   status='used';send(res,200,page('Datos recibidos','<p>La prueba fue completada correctamente. Puedes volver a WhatsApp. No se creó ningún pedido.</p>'));
   resolveResult(data);
  }catch{if(!res.headersSent)send(res,400,page('Solicitud inválida',''));else res.end();}
 });
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=40;server.maxConnections=16;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 const localPort=server.address().port;
 if(!origin)origin=publicOrigin('http://127.0.0.1:'+localPort,true);
 const timer=setTimeout(closeState,ttl);timer.unref();
 return {url:origin+route,port:localPort,result,close:()=>{clearTimeout(timer);closeState();server.close();server.closeAllConnections?.();}};
}
module.exports={startForms,fields,publicOrigin,TTL};
