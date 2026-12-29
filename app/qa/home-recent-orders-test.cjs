'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),{build}=require(path.join(root,'server/commercial/read-model'));
const f={project:o=>({...o}),total:o=>o.total||10000,deliveryMode:()=> 'manual',allowed:()=>[],role:()=>'',products:[],address:'',service:()=>({open:true})};
const now=Date.now();
const order=(id,age,fields={})=>({id:String(id),stage:'confirmed',fulfillment:'preparing',payment:'cash',source:'whatsapp',test:false,createdAt:now-age,confirmedAt:now-age,items:[],...fields});
function page(orders,test=false,filter='none'){return build({orders:Object.fromEntries(orders.map(o=>[o.id,o])),enabled:true},{test,online:true,filter,view:'history',limit:20},f);}
const ids=p=>p.recentOrders.map(o=>o.id);
test('Inicio shows three newest registered outstanding orders, independent of finished orders and pagination',()=>{
 const rows=[order(1,5000),order(2,4000),order(3,3000,{source:'pos'}),order(4,2000,{stage:'verify_transfer'}),order(5,1000,{fulfillment:'dispatched'}),order(6,500,{fulfillment:'delivered'}),order(7,400,{stage:'cancelled'}),order(8,300,{stage:'quote'}),order(9,200,{test:true})];
 const p=page(rows);assert.deepEqual(ids(p),['4','3','2']);assert.deepEqual(p.orders,[]);assert.equal(p.matching,0);
 rows[3].stage='confirmed';rows[3].fulfillment='dispatched';assert.deepEqual(ids(page(rows)),['3','2','1']);
 assert.deepEqual(ids(page(rows,true)),['9']);
});
test('empty section data after dispatched, delivered or cancelled; pending and old active orders remain eligible',()=>{
 const rows=[order(1,86400000*4,{fulfillment:'pending'}),order(2,100,{fulfillment:'dispatched'}),order(3,50,{stage:'cancelled'}),order(4,10,{fulfillment:'delivered'})];
 assert.deepEqual(ids(page(rows)),['1']);rows[0].fulfillment='delivered';assert.deepEqual(ids(page(rows)),[]);assert.equal(page(rows,false,'all').orders.length,4);
});
test('Inicio removes administration grid, hides entire empty section, and preserves navigation',()=>{
 const main=fs.readFileSync(path.join(root,'app/src/main/java/com/tars/pos/MainActivity.java'),'utf8');
 const home=main.slice(main.indexOf(' void home(){'),main.indexOf(' void menu('));
 assert.doesNotMatch(home,/section\("Administración"\)|dashboard\(/);
 assert.match(home,/recentOrders/);assert.match(home,/if\(recent\.length\(\)>0\)/);assert.match(home,/section\("Nuevos pedidos"\)/);
 assert.match(main,/Más opciones de pedidos/);assert.match(main,/Personal y cargos/);assert.match(main,/go\("Domicilios"\)/);
});
