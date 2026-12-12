'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cfg=require('./config.cjs');
test('fresh config, isolation and no overwrite',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-installer-'));try{const c={name:'Negocio nuevo',address:'Calle de prueba 10',phone:'573000000000',prices:[12000,24000,36000]};cfg.create(dir,c);assert.deepEqual(cfg.read(dir),c);const d=JSON.parse(fs.readFileSync(path.join(dir,'data-pos/orders.json')));assert.equal(d.next,1);assert.equal(d.enabled,false);assert.deepEqual(d.orders,{});assert.equal(d.deliveryMode,'manual');assert.equal(fs.existsSync(path.join(dir,'baileys_auth_info')),false);assert.throws(()=>cfg.create(dir,c));assert.throws(()=>cfg.validate({...c,prices:[0,2,3]}));assert.throws(()=>cfg.validate({...c,name:'a\nb'}));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('no inherited commercial secrets',()=>{process.env.POS_GEOAPIFY_API_KEY='old';process.env.TARS_INBOX_ALERT_JID='old';cfg.apply({name:'Nuevo',address:'Calle de prueba',phone:'573000000000',prices:[1,2,3]});assert.equal(process.env.POS_GEOAPIFY_API_KEY,undefined);assert.equal(process.env.TARS_INBOX_ALERT_JID,undefined);assert.equal(process.env.TARS_PRICE_0,'1');});

test('new business reaches the actual dashboard and menu',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-new-business-'));
 try{
  const c={name:'Arroz Prueba Nueva',address:'Avenida Prueba 22',phone:'573001234567',prices:[11000,22000,33000]};cfg.create(dir,c);cfg.apply(c);
  const pos=require('../commercial/commercial').createPOS({dir:path.join(dir,'data-pos'),print:async()=>{},quote:async()=>null});
  const d=pos.appSnapshot(true,false);assert.equal(d.address,c.address);assert.deepEqual(d.products.map(x=>x.price),c.prices);assert.equal(d.sales,0);assert.equal(d.enabled,false);
  const m=pos.menuSettings();assert.ok(m.welcome.includes(c.name));assert.ok(m.delivery.includes(c.address));assert.ok(!m.welcome.includes('PAICHIN'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
