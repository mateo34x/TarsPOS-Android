'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {atomic}=require('./recovery-store');
const {decodeImage}=require('./whatsapp-menu');

const defaults={mode:'manual',origin:'',lat:null,lng:null,base:0,included:0,per:0,max:0,
 surcharge:0,surchargeKm:0,surchargeDays:[],surchargeStart:'00:00',surchargeEnd:'23:59'};
const hour=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const keyPattern=/^[A-Za-z0-9_-]{16,128}$/;
const text=(value,limit)=>typeof value==='string'&&value.length<=limit&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const coordinates=(lat,lng)=>Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180;

function validateRates(d){
 if(!['manual','auto'].includes(d.mode)||!text(d.origin,200)||
    !((d.lat===null&&d.lng===null)||coordinates(d.lat,d.lng))||
    ![d.base,d.per,d.surcharge].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=10000000)||
    ![d.included,d.max,d.surchargeKm].every(v=>Number.isFinite(v)&&v>=0&&v<=500)||d.included>d.max||
    !Array.isArray(d.surchargeDays)||d.surchargeDays.length>7||
    new Set(d.surchargeDays).size!==d.surchargeDays.length||d.surchargeDays.some(v=>!Number.isInteger(v)||v<0||v>6)||
    !hour.test(d.surchargeStart)||!hour.test(d.surchargeEnd)||
    (d.key&&!keyPattern.test(d.key)))throw Error('Revisa las coordenadas, tarifas y horarios');
 if(d.mode==='auto'&&(!d.key||d.max<=0||!coordinates(d.lat,d.lng)))throw Error('Completa la clave, origen y cobertura para activar el modo automático');
 return d;
}

function currencyQuote(d,meters,now=Date.now()){
 if(!Number.isFinite(meters)||meters<0||meters>d.max*1000)return null;
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
   .formatToParts(new Date(now));
 const local=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(local.weekday);
 const time=local.hour+':'+local.minute;
 const overnight=d.surchargeEnd<d.surchargeStart;
 const window=overnight?(time>=d.surchargeStart?day:time<=d.surchargeEnd?(day+6)%7:-1):
   (time>=d.surchargeStart&&time<=d.surchargeEnd?day:-1);
 const surcharge=meters>d.surchargeKm*1000&&d.surchargeDays.includes(window)?d.surcharge:0;
 const fee=d.base+Math.ceil(Math.max(0,meters-d.included*1000)/1000)*d.per+surcharge;
 return Number.isSafeInteger(fee)&&fee<=99999999?{km:meters/1000,fee,surcharge,provider:'geoapify'}:null;
}

async function routeQuote(d,destination,now=Date.now(),fetcher=fetch){
 if(!d?.key||!coordinates(d.lat,d.lng)||!coordinates(destination?.lat,destination?.lng)||d.max<=0)return null;
 const url=new URL('https://api.geoapify.com/v1/routing');
 url.search=new URLSearchParams({waypoints:`${d.lat},${d.lng}|${destination.lat},${destination.lng}`,mode:'motorcycle',units:'metric',apiKey:d.key});
 try{
  const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)return null;
  const result=await response.json();
  return currencyQuote(d,result.features?.[0]?.properties?.distance,now);
 }catch{return null;}
}

// Compact, validated monochrome raster (ESC/POS GS v 0). Never accept arbitrary printer commands.
function thermalLogo(value){
 if(value===null||value===undefined)return null;
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='data,height,width'||
   !Number.isInteger(value.width)||value.width<8||value.width>320||value.width%8||
   !Number.isInteger(value.height)||value.height<1||value.height>192||typeof value.data!=='string'||value.data.length>10240)throw Error('Logotipo térmico inválido');
 const data=Buffer.from(value.data,'base64'),w=value.width/8,h=value.height;
 if(data.length!==w*h||data.toString('base64')!==value.data)throw Error('Logotipo térmico inválido');
 return Buffer.concat([Buffer.from([0x1d,0x76,0x30,0,w&255,w>>8,h&255,h>>8]),data]);
}
function openBusiness(dir,legacyMode){
 const source=path.join(dir,'..','business.json');
 const file=path.join(dir,'business-settings.json');
 const base=JSON.parse(fs.readFileSync(source,'utf8'));
 const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
 const initial={name:base.name,address:base.address,phone:base.phone,whatsapp:base.phone,logo:null,logoRaster:null,hours:'',eta:'',promotions:'',policies:'',pickup:true,delivery:true};
 let profile={...initial,...previous.profile};
 let revision=previous.revision??0;
 let savedRates=previous.rates;
 function rates(){
  if(savedRates)return savedRates;
  const old=base.delivery;
  return {...defaults,...old,mode:old?.key?legacyMode():'manual',origin:base.address,surchargeDays:old?.key?[6,0]:[]};
 }
 function viewRates(){
  const {key,...visible}=rates();
  return {revision,...visible,keyConfigured:!!key};
 }
 function persist(nextProfile,nextRates){
  atomic(file,JSON.stringify({revision:revision+1,profile:nextProfile,rates:nextRates}));
  profile=nextProfile;savedRates=nextRates;revision++;
 }
 function checkRevision(value){if(value!==revision)throw Error('Los ajustes cambiaron. Recarga antes de guardar.');}
 function updateProfile(body){
  checkRevision(body.revision);
  if(Object.keys(body).some(k=>k!=='revision'&&!Object.hasOwn(initial,k)))throw Error('Campo de negocio inválido');
  const {revision:_,...fields}=body;
  const next={...profile,...fields};
  if(!text(next.name,60)||next.name.trim().length<2||!text(next.address,200)||!text(next.hours,500)||!text(next.eta,120)||!text(next.promotions,2000)||!text(next.policies,2000)||
     ![next.phone,next.whatsapp].every(s=>typeof s==='string'&&/^(?:\d{8,15})?$/.test(s))||
     typeof next.pickup!=='boolean'||typeof next.delivery!=='boolean'||(!next.pickup&&!next.delivery))throw Error('Revisa nombre, teléfonos y modalidades');
  if(next.logo!==null)decodeImage(next.logo);
  if(next.logo===null||(Object.hasOwn(fields,'logo')&&fields.logo!==profile.logo&&!Object.hasOwn(fields,'logoRaster')))next.logoRaster=null;
  if(next.logoRaster!==null)thermalLogo(next.logoRaster);
  persist(next,savedRates);
  return viewProfile();
 }
 function viewProfile(){return {revision,...profile};}
 function updateRates(body){
  checkRevision(body.revision);
  if(Object.keys(body).some(k=>!['revision','key',...Object.keys(defaults)].includes(k)))throw Error('Campo de domicilio inválido');
  const {revision:_,key,...fields}=body;
  if(key!==undefined&&(typeof key!=='string'||(key!==''&&!keyPattern.test(key))))throw Error('Clave Geoapify inválida');
  const next=validateRates({...rates(),...fields,...(key?{key}: {})});
  persist(profile,next);
  return viewRates();
 }
 return {profile:()=>profile,viewProfile,updateProfile,rates,viewRates,updateRates};
}

module.exports={openBusiness,currencyQuote,routeQuote,coordinates,thermalLogo};
