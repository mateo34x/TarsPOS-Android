'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const main=fs.readFileSync(path.resolve(__dirname,'../src/main/java/com/tars/pos/MainActivity.java'),'utf8');
const home=main.slice(main.indexOf(' void home(){'),main.indexOf(' void homeOrder('));
const card=main.slice(main.indexOf(' void homeOrder('),main.indexOf(' void orderOptions('));
test('approved dashboard: centered cream total, same color subtotals, no redundant controls or heading',()=>{
 assert.match(home,/homeSales=amount\("",50,0xffF0E7DA\)/);
 assert.match(home,/homeSales\.setGravity\(Gravity\.CENTER\)/);
 assert.match(home,/amount\("",25,0xffE1D8E7\)/);
 assert.doesNotMatch(home,/Ventas de hoy|Nueva venta|section\("Operación"\)|section\("Pedidos"\)|addLocalNetworkCard/);
 assert.match(home,/glyph\(icons\[i\],0xffF0E7DA\)/);
 assert.match(home,/recentOrders/);
});
test('all recent orders share approved layout and real details action',()=>{
 assert.match(card,/details\(o\)/);
 for(const piece of ['o.optString("name","Cliente")','o.optString("id")','elapsed(o.optLong("createdAt"))','"Punto físico":"WhatsApp"','items(o)','money(o.optLong("total"))','o.optString("status")']) assert.ok(card.includes(piece),piece);
 assert.ok(card.indexOf('o.optString("name","Cliente")')<card.indexOf('items(o)'));
 assert.ok(card.indexOf('items(o)')<card.indexOf('money(o.optLong("total"))'));
 assert.ok(card.indexOf('money(o.optLong("total"))')<card.indexOf('o.optString("status")'));
 assert.doesNotMatch(card,/text\("›"|text\("Pedido #"/);
});
test('header icons hidden only on connected Inicio, retain existing indicators and access to settings',()=>{
 assert.match(main,/boolean compact=dashboardAuthenticated&&"Inicio"\.equals\(tab\)/);
 for(const name of ['headerServer','headerWhatsApp','headerMode'])assert.match(main,new RegExp(name+'\\.setVisibility\\(compact\\?View\\.GONE:View\\.VISIBLE\\)'));
 assert.match(main,/navigation\.getMenu\(\)\.add\(0,3,3,"Caja"\)/);
 assert.match(main,/settingsRow\(group,R.drawable.ic_sales,"Ventas",\(\)->go\("Ventas"\)\)/);
});
