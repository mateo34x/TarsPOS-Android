'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),java=path.join(root,'app/src/main/java/com/tars/pos');
const main=fs.readFileSync(path.join(java,'MainActivity.java'),'utf8'),view=fs.readFileSync(path.join(java,'PaymentAccountsView.java'),'utf8');
test('cashier opens real authenticated selector and preserves mandatory proof and bank confirmation',()=>{
 assert.match(main,/render\(\);if\(transfer\)paymentAccounts\(\)\.showSelector\(\)/);
 assert.match(main,/Cuentas de cobro QR".*paymentAccounts\(\)\.showSettings/);
 assert.match(main,/if\(r==PaymentAccountsView.PICK\)/);
 assert.match(main,/transfer&&photo.isEmpty\(\)/);
 assert.match(main,/Confirma que el dinero ingresó al banco/);
 assert.match(view,/a.request\("payment-accounts",payload,s,/);
 assert.match(view,/if\(alive\(g,s\)\)success.accept\(result\)/);
 assert.match(view,/if\(valid&&a.transfer\)a.takeSaleProof\(\)/);
 assert.doesNotMatch(view,/request\("action"|SharedPreferences/);
 assert.match(view,/MODO PRUEBA\\nQR real oculto/);
});
test('approved bank logo assets and install/upgrade packaging',()=>{
 for(const name of ['nu','nequi','daviplata','bancolombia','breb','breb_davi']){
  const data=fs.readFileSync(path.join(root,'app/src/main/res/drawable-nodpi/pay_'+name+'.png'));
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(data.length<100000);
 }
 for(const name of ['server/installer/install.sh','server/installer/upgrade.sh','server/termux/build-package.sh'])assert.match(fs.readFileSync(path.join(root,name),'utf8'),/app-api payment-accounts auth-store/);
});
