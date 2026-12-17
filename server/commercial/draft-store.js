'use strict';

const {randomUUID}=require('node:crypto');

function openDrafts(db) {
  const drafts=db.whatsappDrafts??={};
  function get(id){return db.orders[id]??drafts[id];}
  function all(){return [...Object.values(db.orders),...Object.values(drafts)];}
  function begin(chat,alias,name) {
    const id='d-'+randomUUID();
    const draft={id,chat,whatsappAlias:alias,name,test:false,source:'whatsapp',createdAt:Date.now(),
      stage:'choose_delivery',items:[],deliveryFee:0};
    drafts[id]=draft;
    db.active[chat]=id;
    return draft;
  }
  function isDraft(order){return !!order&&drafts[order.id]===order;}
  function promote(order) {
    if(!isDraft(order))return;
    const previous=order.id;
    order.id=String(db.next++).padStart(4,'0');
    order.draftId=previous;
    delete order.stateRevision;
    db.orders[order.id]=order;
    delete drafts[previous];
    if(db.active[order.chat]===previous)delete db.active[order.chat];
    delete db.draftTimers?.[previous];
    for(const attention of Object.values(db.humanChats||{}))if(attention.order===previous)attention.order=order.id;
    for(const reference of Object.values(db.panelMessages||{}))if(reference.order===previous)reference.order=order.id;
  }
  return {get,all,begin,isDraft,promote};
}

module.exports={openDrafts};
