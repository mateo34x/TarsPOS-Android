'use strict';
const fs=require('node:fs'),path=require('node:path');
function validate(c){
 if(!c||typeof c!=='object'||!['name','address','phone'].every(k=>Object.hasOwn(c,k)))throw Error('Configuración incompleta');
 for(const [k,min,max] of [['name',2,60],['address',0,200]])if(typeof c[k]!=='string'||c[k].trim()!==c[k]||c[k].length<min||c[k].length>max||/[\x00-\x1f\x7f]/.test(c[k]))throw Error('Revisa '+k);
 if(typeof c.phone!=='string'||!/^(?:\d{8,15})?$/.test(c.phone))throw Error('Teléfono inválido');
 if(c.delivery!==undefined)validateDelivery(c.delivery);
 return c;
}
function validateDelivery(d){
 if(!d||typeof d!=='object'||typeof d.key!=='string'||! /^[A-Za-z0-9_-]{16,128}$/.test(d.key))throw Error('Clave Geoapify inválida');
 if(!Number.isFinite(d.lat)||Math.abs(d.lat)>90||!Number.isFinite(d.lng)||Math.abs(d.lng)>180)throw Error('Coordenadas inválidas');
 if(![d.base,d.per,d.surcharge].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=10000000)||!Number.isFinite(d.included)||d.included<0||!Number.isFinite(d.max)||d.max<=0||d.max>500||d.included>d.max)throw Error('Tarifas o distancias inválidas');
 if(!Number.isFinite(d.surchargeKm)||d.surchargeKm<0||! /^([01]\d|2[0-3]):[0-5]\d$/.test(d.surchargeStart))throw Error('Recargo inválido');
 return d;
}
function apply(c){validate(c);for(const k of Object.keys(process.env))if(/^POS_|^TARS_INBOX_/.test(k))delete process.env[k];Object.assign(process.env,{TARS_INSTALLER:'1',TARS_CATALOG_DYNAMIC:'1',TARS_BUSINESS_NAME:c.name,TARS_BUSINESS_ADDRESS:c.address,POS_PUBLIC_PHONE:c.phone});if(c.delivery){const d=c.delivery;Object.assign(process.env,{POS_GEOAPIFY_API_KEY:d.key,POS_ORIGIN_LAT:String(d.lat),POS_ORIGIN_LNG:String(d.lng),POS_DELIVERY_BASE:String(d.base),POS_DELIVERY_INCLUDED_KM:String(d.included),POS_DELIVERY_PER_KM:String(d.per),POS_DELIVERY_MAX_KM:String(d.max),POS_WEEKEND_SURCHARGE:String(d.surcharge),POS_WEEKEND_MIN_KM:String(d.surchargeKm),POS_WEEKEND_START:d.surchargeStart,POS_WEEKEND_DAYS:'6,0'});}}
function create(root,c){validate(c);fs.mkdirSync(path.join(root,'data-pos'),{recursive:true,mode:0o700});fs.writeFileSync(path.join(root,'business.json'),JSON.stringify(c,null,2),{flag:'wx',mode:0o600});fs.writeFileSync(path.join(root,'data-pos','orders.json'),JSON.stringify({enabled:false,next:1,orders:{},active:{},seen:[],catalog:{revision:0,slots:[]},printerMode:'off',deliveryMode:'manual',businessService:{open:true}},null,2),{flag:'wx',mode:0o600});}
function read(root){return validate(JSON.parse(fs.readFileSync(path.join(root,'business.json'),'utf8')));}
module.exports={validate,validateDelivery,apply,create,read};
