'use strict';

const http = require('node:http');
const {createHash} = require('node:crypto');
const access = require('./access');

function allowedPeer(ip) {
  ip = ip.replace(/^::ffff:/, '');
  if (ip === '127.0.0.1' || ip === '::1') return true;
  const v = ip.split('.').map(Number);
  return v.length === 4 && v.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
    && v[0] === 100 && v[1] >= 64 && v[1] <= 127;
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readBody(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413, 'Solicitud demasiado grande');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
    return data;
  } catch {
    throw new RequestError(400, 'Solicitud JSON inválida');
  }
}

function start({commercial,getSocket,root,host='127.0.0.1',port=8766,sessionHealth=()=>({state:'unavailable'}),qaControl=null,pet=null}) {
  access.read(root);
  if (!allowedPeer(host)) throw Error('La API requiere loopback o una IP de Tailscale');
  const authenticate = req => access.identify(root,req.headers.authorization);
  const admin = req => authenticate(req)?.role === 'admin';
  const inbox = test => ({conversations:commercial.inboxList(test), online:!test && !!getSocket()});
  const contact = (req,test) => {
    if (!test && admin(req)) commercial.inboxContact(test, req.headers.authorization, () => admin(req));
  };
  let pending = 0;
  const server = http.createServer(async (req,res) => {
    function send(code,body) {
      res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff', ...(code === 413 ? {Connection:'close'} : {})});
      res.end(JSON.stringify(body));
    }
    if (!allowedPeer(req.socket.remoteAddress || '')) return send(403,{error:'Origen no permitido'});
    let actor;
    try { actor = authenticate(req); }
    catch { return send(503,{error:'Acceso no disponible'}); }
    if (!actor) return send(401,{error:'Clave individual incorrecta o revocada'});
    if (actor.role !== 'admin') return send(403,{error:'No autorizado'});
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const mode = url.searchParams.get('mode');
      if (mode !== 'real' && mode !== 'test') return send(400,{error:'Modo obligatorio'});
      const test = mode === 'test';
      const route = url.pathname;
      if (qaControl && route === '/api/server-control') {
        if(req.method!=='GET')return send(405,{error:'Supervisor de QA: solo lectura'});
        return send(200,qaControl());
      }
      if(route==='/api/intelligence-status'){
        const kind='pet',ai=require('./intelligence').createIntelligence();
        if(req.method==='GET')return send(200,ai.status(kind));
        if(req.method!=='POST')return send(405,{error:'Método inválido'});
        if(test)return send(400,{error:'Cambia la IA desde modo real'});
        const data=await readBody(req,2048);if(!admin(req))return send(401,{error:'Acceso revocado'});
        if(data.action==='configure'){
          if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return send(403,{error:'Configura Intelligence mediante HTTPS privado'});
          try{return send(200,await ai.configure(kind,data));}catch(e){return send(400,{error:e.message});}
        }
        if(typeof data.enabled!=='boolean')return send(400,{error:'Estado inválido'});
        try{ai.setEnabled(data.enabled);return send(200,ai.status(kind));}catch(e){return send(400,{error:e.message});}
      }
      if(route==='/api/pet-agenda'){
        if(!pet)return send(404,{error:'Servidor TARS Pet no disponible'});
        const selected=test?pet.test:pet.real;
        if(req.method!=='POST')return send(405,{error:'Método inválido'});
        const data=await readBody(req,950000);
        if(!['checkout','productSale','finishDelivery'].includes(data.action)&&Buffer.byteLength(JSON.stringify(data))>(data.action==='setBotInfo'?48000:16000))return send(413,{error:'Solicitud PET demasiado extensa'});
        if(!admin(req))return send(401,{error:'Acceso revocado'});
        return send(200,await selected.admin(data));
      }
      if(pet && !['/api/dashboard','/api/session-health','/api/business-settings','/api/action'].includes(route))return send(404,{error:'Ruta no disponible en TARS Pet'});
      if (req.method === 'GET') {
        if (route === '/api/inbox') {
          contact(req,test);
          return send(200,inbox(test));
        }
        if (route === '/api/business-settings' && commercial.businessSettings) return send(200,commercial.businessSettings());
        if (route === '/api/delivery-settings' && commercial.deliverySettings) return send(200,commercial.deliverySettings());
        if (route === '/api/whatsapp-menu') return send(200,commercial.menuSettings());
        if (route === '/api/payment-proof') return send(200,commercial.readProof(url.searchParams.get('id'),test));
        if (route === '/api/emergency-alert') return send(200,{...commercial.emergencyStatus(),online:!test && !!getSocket()});
        if (route === '/api/session-health') return send(200,test ? {state:'test'} : {...sessionHealth(),printerMode:commercial.printerMode?.()});
        if (route !== '/api/dashboard') return send(404,{error:'Ruta no disponible'});
        const get = name => url.searchParams.get(name) ?? undefined;
        const result = commercial.appPage({test,online:!test && !!getSocket(),view:get('view')??'dashboard',
          filter:get('filter')??'all',day:get('day'),offset:Number(get('offset')??0),limit:Number(get('limit')??100)});
        const body = JSON.stringify({...result,pilot:true,deployment:'commercial',...(pet?{petAvailable:true,enabled:(test?pet.test:pet.real).settings().enabled}:{})});
        const etag = '"' + createHash('sha256').update(body).digest('hex') + '"';
        const headers = {'Cache-Control':'private, no-cache',ETag:etag,'X-Content-Type-Options':'nosniff'};
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304,headers);
          return res.end();
        }
        res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8'});
        return res.end(body);
      }
      if (req.method !== 'POST' || !['/api/inbox','/api/action','/api/emergency-alert','/api/whatsapp-menu','/api/business-settings','/api/delivery-settings','/api/delivery-simulate'].includes(route)) {
        return send(404,{error:'Ruta no disponible'});
      }
      if (pending >= 32) return send(503,{error:'Servidor ocupado'});
      pending++;
      try {
        const data = await readBody(req,['/api/whatsapp-menu','/api/business-settings'].includes(route) ? 1430000 : route === '/api/action' ? 2100000 : route === '/api/inbox' ? 24000 : 2048);
        const authorize = () => {
          const current = authenticate(req);
          if (!current || current.name !== actor.name || current.role !== 'admin') {
            throw new RequestError(401,'Acceso revocado');
          }
        };
        if(pet && route==='/api/action'){
          if(data.action!=='catalog')return send(404,{error:'Acción POS no disponible en TARS Pet'});
          if(test)return send(400,{error:'Edita los productos en modo real'});
          return send(200,{message:await commercial.appAction(undefined,data,false,actor.name,authorize)});
        }
        if (route === '/api/business-settings' && commercial.updateBusiness) return send(200,await commercial.updateBusiness(data,authorize));
        if (route === '/api/delivery-settings' && commercial.updateDelivery) return send(200,await commercial.updateDelivery(data,authorize));
        if (route === '/api/delivery-simulate' && commercial.simulateDelivery) return send(200,await commercial.simulateDelivery(data,authorize));
        if (['/api/business-settings','/api/delivery-settings','/api/delivery-simulate'].includes(route))return send(404,{error:'Configuración del instalador no disponible'});
        if (route === '/api/whatsapp-menu') {
          if (test && process.env.TARS_CATALOG_DYNAMIC!=='1') return send(400,{error:'Configuración reservada al modo real'});
          return send(200,await commercial.updateMenu(data,authorize));
        }
        if (route === '/api/emergency-alert') {
          if (test) return send(400,{error:'Configuración reservada al modo real'});
          if (Object.keys(data).some(k => !['enabled','waitSeconds'].includes(k))) {
            return send(400,{error:'Configuración inválida'});
          }
          return send(200,{...await commercial.updateEmergency(data,authorize),online:!!getSocket()});
        }
        const socket = test ? undefined : getSocket();
        if (route === '/api/inbox') {
          if (!['claim','reply','close','orderState','takeOrder','proposeChange','applyChange','discardChange','draftQuote','draftProof','requestDeliveryCapture','discardDeliveryCapture','requestLocationChange','quoteLocationChange','applyLocationChange','discardLocationChange','rejectLocationProof'].includes(data.action) ||
              typeof data.id !== 'string' || !data.id || data.id.length > 128) {
            return send(400,{error:'Solicitud inválida'});
          }
          return send(200,{message:await commercial.inboxAction(socket,data,test,actor.name,authorize)});
        }
        if(data.action==='printerTest'){
          if(!test||!commercial.testPrinter)return send(400,{error:'Prueba USB no disponible en este modo'});
          return send(200,{message:await commercial.testPrinter(authorize)});
        }
        return send(200,{message:await commercial.appAction(socket,data,test,actor.name,authorize)});
      } finally {
        pending--;
      }
    } catch (error) {
      return send(error.status || 409,{error:String(error.message||'Operación no disponible').slice(0,240)});
    }
  });

  let wsServer;
  try {
    const {WebSocketServer} = require(process.env.TARS_WS_PATH||'ws');
    wsServer = new WebSocketServer({noServer:true,maxPayload:4096});
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  if (wsServer) {
    server.on('upgrade',(req,socket,head) => {
      try {
        const url = new URL(req.url,'http://127.0.0.1');
        const mode = url.searchParams.get('mode');
        if (url.pathname !== '/api/inbox/ws' || !['test','real'].includes(mode)
            || !allowedPeer(req.socket.remoteAddress||'') || !admin(req) || wsServer.clients.size >= 32) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          return;
        }
        wsServer.handleUpgrade(req,socket,head,ws => wsServer.emit('connection',ws,req,mode === 'test'));
      } catch {
        socket.destroy();
      }
    });
    wsServer.on('connection',(ws,req,test) => {
      let last = '', alive = true;
      ws.on('error',() => ws.terminate());
      ws.on('pong',() => {
        alive = true;
        try { contact(req,test); }
        catch { ws.terminate(); }
      });
      const tick = () => {
        try {
          if (!alive || !admin(req) || ws.bufferedAmount > 1048576) return ws.terminate();
          alive = false;
          ws.ping();
          const body = JSON.stringify(inbox(test));
          if (last !== body) { ws.send(body); last = body; }
        } catch { ws.terminate(); }
      };
      const timer = setInterval(tick,3000);
      timer.unref();
      ws.on('close',() => clearInterval(timer));
      tick();
    });
    const close = server.close.bind(server);
    server.close = (...args) => {
      for (const ws of wsServer.clients) ws.terminate();
      wsServer.close();
      return close(...args);
    };
  }
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  server.maxConnections = 96;
  server.listen(port,host);
  return server;
}

module.exports = {start,allowedPeer};
