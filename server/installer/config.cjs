'use strict';
const fs=require('node:fs'),path=require('node:path');
function validate(c){
 if(!c||typeof c!=='object'||!['name','address','phone','prices'].every(k=>Object.hasOwn(c,k)))throw Error('Configuración incompleta');
 for(const [k,min,max] of [['name',2,60],['address',5,200]])if(typeof c[k]!=='string'||c[k].trim()!==c[k]||c[k].length<min||c[k].length>max||/[\x00-\x1f\x7f]/.test(c[k]))throw Error('Revisa '+k);
 if(!/^\d{8,15}$/.test(c.phone)||!Array.isArray(c.prices)||c.prices.length!==3||!c.prices.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=10000000))throw Error('Teléfono o precios inválidos');
 return c;
}
function apply(c){validate(c);for(const k of Object.keys(process.env))if(/^POS_|^TARS_INBOX_/.test(k))delete process.env[k];Object.assign(process.env,{TARS_INSTALLER:'1',TARS_BUSINESS_NAME:c.name,TARS_BUSINESS_ADDRESS:c.address,POS_PUBLIC_PHONE:c.phone,...Object.fromEntries(c.prices.map((v,i)=>['TARS_PRICE_'+i,String(v)]))});}
function create(root,c){validate(c);fs.mkdirSync(path.join(root,'data-pos'),{recursive:true,mode:0o700});fs.writeFileSync(path.join(root,'business.json'),JSON.stringify(c,null,2),{flag:'wx',mode:0o600});fs.writeFileSync(path.join(root,'data-pos','orders.json'),JSON.stringify({enabled:false,next:1,orders:{},active:{},seen:[],deliveryMode:'manual',businessService:{open:true}},null,2),{flag:'wx',mode:0o600});}
function read(root){return validate(JSON.parse(fs.readFileSync(path.join(root,'business.json'),'utf8')));}
module.exports={validate,apply,create,read};
