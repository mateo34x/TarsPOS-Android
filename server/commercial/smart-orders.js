'use strict';

const {hasTransfer}=require('./payment');
const {reconciliationPending}=require('./order-change');

const {randomUUID} = require('node:crypto');
const states = ['pending', 'preparing', 'dispatched', 'delivered'];
const nextStates = {pending:['preparing'], preparing:['pending','dispatched'], dispatched:['delivered'], delivered:[]};

function individualJid(value) {
  const jid = String(value || '').replace(/:\d+@/, '@');
  return /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(jid) ? jid : null;
}

function inboundAlias(key, jid) {
  const primary=individualJid(jid), alternate=individualJid(key?.remoteJidAlt);
  if(key?.fromMe!==false||!primary||!alternate||individualJid(key.remoteJid)!==primary)return null;
  return primary.endsWith('@lid')!==alternate.endsWith('@lid') ? alternate : null;
}

function recipient(order) {
  if (!order || order.test !== false) return null;
  if (order.source === 'pos') {
    const link = order.whatsappRecipient;
    if (order.delivery !== 'delivery' || link?.verified !== true || link?.consent !== true ||
        individualJid(link.jid) !== individualJid(order.chat)) return null;
  } else if ((order.source && order.source!=='whatsapp') || !['pickup','delivery'].includes(order.delivery)) return null;
  return individualJid(order.chat);
}

function noticeText(order, state) {
  const labels = order.delivery === 'pickup'
    ? {pending:'recibido', preparing:'en preparación', dispatched:'listo para recoger', delivered:'recogido', cancelled:'cancelado'}
    : {pending:'recibido', preparing:'en preparación', dispatched:'en camino', delivered:'entregado', cancelled:'cancelado'};
  return 'Tu pedido #' + order.id + ' está ' + labels[state] + '.' +
    (order.extraCash > 0 && state === 'dispatched' ? ' Debes cancelar el excedente de $' + Number(order.extraCash).toLocaleString('es-CO') + ' en efectivo cuando llegue tu pedido.' : '');
}

function createSmartOrders({db, save, project, serial}) {
  const notices = () => db.orderNotices ??= {};
  if (Object.values(notices()).some(n => n.status === 'sending')) {
    for (const n of Object.values(notices())) if (n.status === 'sending') n.status = 'uncertain';
    save();
  }

  function linked(order, chat, alias) {
    const jid=individualJid(chat), dest=recipient(order);
    if (!dest || !jid) return false;
    if (dest===jid) return true;
    if (dest===individualJid(alias)) return !order.whatsappAlias || order.whatsappAlias===jid;
    return order.whatsappAlias===jid && !alias;
  }

  function activeOrders(chat,test,alias) {
    if (test || !individualJid(chat)) return [];
    return Object.values(db.orders).filter(o => o.stage === 'confirmed' &&
      o.fulfillment !== 'delivered' && (!hasTransfer(o) || o.verified) && linked(o,chat,alias));
  }

  function card(order) {
    return {...project(order), progressStage:states.indexOf(order.fulfillment || 'preparing')};
  }

  function transition(order, {expected, revision, value, actor, test,cashConfirmed=false}) {
    if (!order || Boolean(order.test) !== test) throw Error('Pedido no disponible en este modo');
    if (typeof actor !== 'string' || !actor) throw Error('Actor no autorizado');
    const current = order.stage === 'confirmed' ? order.fulfillment || 'preparing' : order.stage;
    const version = order.stateRevision || 0;
    if (expected !== current || (revision !== undefined && revision !== version)) {
      const last = order.appHistory?.at(-1);
      if (revision === version - 1 && last?.from === expected && last.to === value && current === value) {
        return 'Estado ya confirmado';
      }
      throw Error('El pedido cambió; actualiza antes de repetir');
    }
    if (value === current) return 'Sin cambios';
    const proposal=order.assistedChange;
    if(proposal&&(['sending','pending','accepted','uncertain'].includes(proposal.state))&&(Date.now()<proposal.expiresAt||(reconciliationPending(proposal))))throw Error('Resuelve o descarta el cambio pendiente antes de cambiar el estado');
    if(require('./order-change').captureActive(order))throw Error('Resuelve o descarta la solicitud de ubicación antes de cambiar el estado');
    if(['dispatched','cancelled'].includes(value)&&['address','waiting','received','quoted','accepted','extra_proof','extra_review','refund'].includes(order.locationChange?.state))throw Error('Resuelve el cambio de ubicación antes de despachar');
    if (value === 'cancelled') {
      if (['cancelled','delivered'].includes(current) || (!test && (current === 'dispatched' || order.source === 'pos')) ||
          order.proof || (hasTransfer(order) && (order.verified || order.stage === 'confirmed'))) {
        throw Error('No se puede cancelar automáticamente: revisa pago o estado');
      }
    } else if (order.stage !== 'confirmed' || (hasTransfer(order) && !order.verified) ||
      !(nextStates[current] || []).includes(value)) {
      throw Error('Transición no permitida');
    }

    if(value==='delivered'&&order.payment==='mixed'&&order.source!=='pos'&&!order.cashCollectedAt&&cashConfirmed!==true)throw Error('Confirma el recaudo del efectivo antes de completar la entrega');
    const at = Date.now();
    if (value === 'cancelled') {
      order.stage = value;
      if (db.active[order.chat] === order.id) delete db.active[order.chat];
      delete order.cancelRequested;
    } else {
      order.fulfillment = value;
      if(value==='delivered'&&order.payment==='mixed'&&order.source!=='pos'&&!order.cashCollectedAt){order.cashCollectedAt=at;order.cashCollectedBy=actor;}
      order[value + 'By'] = actor;
      order[value + 'At'] = at;
    }
    order.stateRevision = version + 1;
    (order.appHistory ??= []).push({from:current, to:value, at, actor});
    const jid = order.engine === 'runtime' ? null : recipient(order);
    if (jid) {
      const id = randomUUID();
      notices()[id] = {id, orderId:order.id, jid, text:noticeText(order,value), status:'queued', at};
    }
    save();
    return jid ? 'Estado confirmado · aviso en cola' : 'Estado confirmado';
  }

  function messages(chat,alias) {
    const jid = individualJid(chat);
    if (!jid) return [];
    return Object.values(notices())
      .filter(n => n.status === 'sent' && recipient(db.orders[n.orderId])===n.jid && linked(db.orders[n.orderId],jid,alias))
      .slice(-200).map(n => ({id:n.id, direction:'out', text:n.text, at:n.sentAt}));
  }

  let draining = false;
  async function drain(getSocket) {
    if (draining) return;
    draining = true;
    try {
      for (let i = 0; i < 16; i++) {
        const task = await serial(() => {
          const socket = getSocket();
          const notice = Object.values(notices()).find(n => n.status === 'queued');
          if (!socket || !notice) return null;
          const ids = [socket.user?.id, socket.user?.lid].map(individualJid);
          if (recipient(db.orders[notice.orderId]) !== notice.jid || ids.includes(notice.jid) || (db.orders[notice.orderId]?.whatsappAlias && ids.includes(db.orders[notice.orderId].whatsappAlias))) {
            notice.status = 'blocked';
            save();
            return {};
          }
          notice.status = 'sending';
          save();
          // Start the provider call in the same turn as the durable reservation.
          const send = Promise.resolve().then(() => socket.sendMessage(notice.jid, {text:notice.text}))
            .then(() => 'sent', () => 'uncertain');
          return {notice, send};
        });
        if (!task) break;
        if (!task.send) continue;
        let timeout;
        const deadline = new Promise(resolve => { timeout = setTimeout(() => resolve('uncertain'), 20000); });
        const status = await Promise.race([task.send, deadline]);
        clearTimeout(timeout);
        await serial(() => {
          task.notice.status = status;
          if (status === 'sent') task.notice.sentAt = Date.now();
          save();
        });
      }
    } finally {
      draining = false;
    }
  }

  // Aviso proactivo con la misma entrega garantizada de los cambios de estado (cola + reintentos).
  function enqueue(order, text) {
    if (order.engine === 'runtime') return false;
    const jid = recipient(order);
    if (!jid) return false;
    const id = randomUUID();
    notices()[id] = {id, orderId:order.id, jid, text, status:'queued', at:Date.now()};
    save();
    return true;
  }
  return {activeOrders, card, transition, messages, drain, enqueue};
}

module.exports = {createSmartOrders, individualJid, inboundAlias};
