'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cfg=require('./config.cjs');
test('fresh config and no overwrite',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-installer-'));try{const c={name:'Negocio nuevo',address:'Calle de prueba 10',phone:'573000000000'};cfg.create(dir,c);assert.deepEqual(cfg.read(dir),c);const d=JSON.parse(fs.readFileSync(path.join(dir,'data-pos/orders.json')));assert.equal(d.next,1);assert.equal(d.enabled,false);assert.deepEqual(d.orders,{});assert.deepEqual(d.catalog,{revision:0,slots:[]});assert.equal(d.deliveryMode,'manual');assert.equal(fs.existsSync(path.join(dir,'baileys_auth_info')),false);assert.throws(()=>cfg.create(dir,c));assert.throws(()=>cfg.validate({...c,phone:'bad'}));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('catalog CRUD, price history, WhatsApp parser and restart',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-new-business-'));
 try{
  const c={name:'Negocio nuevo',address:'Avenida Prueba 22',phone:'573001234567'};cfg.create(dir,c);process.env.POS_GEOAPIFY_API_KEY='old';cfg.apply(c);assert.equal(process.env.POS_GEOAPIFY_API_KEY,undefined);
  const commercial=require('../commercial/commercial');const options={dir:path.join(dir,'data-pos'),print:async()=>{},quote:async()=>null};
  let pos=commercial.createPOS(options);let d=pos.appSnapshot(true,false);assert.equal(d.address,c.address);assert.deepEqual(d.products,[]);assert.equal(d.sales,0);assert.equal(d.enabled,false);
  const a=(payload,test=true)=>pos.appAction(undefined,payload,test,'qa');
  await assert.rejects(a({action:'enabled',value:true},false));
  await a({action:'catalog',operation:'add',revision:0,name:'Hamburguesa',price:12000});
  await a({action:'catalog',operation:'add',revision:1,name:'Gaseosa',price:3000});
  assert.deepEqual(commercial.parseItems('dos hamburguesas y una gaseosa'),[{i:0,q:2},{i:1,q:1}]);
  await assert.rejects(a({action:'catalog',operation:'add',revision:1,name:'Otro',price:2000}));
  await a({action:'create',requestId:'11111111-1111-4111-8111-111111111111',items:[{i:0,q:1}],payment:'cash',cash:12000});
  await a({action:'catalog',operation:'edit',revision:2,index:0,name:'Hamburguesa especial',price:15000});
  await a({action:'catalog',operation:'delete',revision:3,index:1});
  await assert.rejects(a({action:'create',requestId:'22222222-2222-4222-8222-222222222222',items:[{i:0,q:1}],payment:'cash',cash:12000}));
  assert.equal(commercial.parseItems('gaseosa'),null);
  assert.deepEqual(commercial.parseItems('hamburguesa especial'),[{i:2,q:1}]);
  pos=commercial.createPOS(options);d=pos.appSnapshot(true,false);
  assert.equal(d.sales,12000);assert.equal(d.orders[0].items[0].price,12000);assert.equal(d.orders[0].items[0].name,'Hamburguesa');
  assert.equal(d.products[0].active,false);assert.equal(d.products[2].price,15000);
  const m=pos.menuSettings();assert.ok(m.welcome.includes(c.name));assert.ok(!m.welcome.includes('PAICHIN'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
