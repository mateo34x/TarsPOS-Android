'use strict';

const path=require('node:path');
const fs=require('node:fs');
const config=require('../../server/installer/config.cjs');

const root=process.argv[2];
const profile={name:'TARS QA',address:'',phone:''};
config.create(root,profile);
config.apply(profile);
const {createPOS}=require('../../server/commercial/commercial');
const {start}=require('../../server/commercial/app-api');
const {issue}=require('../../server/commercial/access');

async function main(){
 const pos=createPOS({dir:path.join(root,'data-pos')});
 const names=['Café','Té de hierbas','Chocolate','Pan artesanal','Croissant','Galleta de avena',
  'Tostada integral','Jugo de naranja','Limón frío','Agua mineral','Torta de zanahoria','Bocadillo'];
 for(const [index,name] of names.entries()){
  await pos.appAction(null,{action:'catalog',operation:'add',revision:index,name,price:4500+1000*index},true,'qa');
 }
 const key=issue(root,'emulador-qa');
 start({commercial:pos,getSocket:()=>null,root});
 fs.writeFileSync(path.join(root,'key'),key,{mode:0o600});
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
