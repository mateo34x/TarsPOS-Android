'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {atomic} = require('./recovery-store');

const business=process.env.TARS_BUSINESS_NAME||'Arroz Paichin';
const address=process.env.TARS_BUSINESS_ADDRESS||'El Salado';
const details = fields => [
  'Hola, somos '+business+'.',
  'Ubicados en '+address+'.',
  'Agradecemos que en un solo mensaje nos indiques:\n\n'+fields.map(field=>'* '+field+':').join('\n'),
  'En nuestro menú encuentras:\n\n* PRECIOS\n* PRODUCTOS Y CANTIDADES',
  'Gracias, quedamos atentos para la toma de tu pedido.'
].join('\n\n');

const defaults = {
  enabled:true,
  welcome:'¡Hola! 👋 Bienvenido a '+business+'.\n\nGracias por comunicarte con nosotros.',
  deliveryQuestion:'¿Cómo deseas recibir tu pedido?\n\n1️⃣ A domicilio.\n2️⃣ Recoger en nuestro punto.',
  delivery:details(['Tu pedido','Dirección','Teléfono','Forma de pago','Nombre de quien recibe']),
  pickup:details(['Tu pedido','Teléfono','Forma de pago','Nombre de quien recibe']),
  farewell:business+': ¡Muchas gracias por preferirnos! Esperamos poder servirte nuevamente. 😊'
};
const MAX_IMAGE = 1024*1024;

function decodeImage(image) {
  if(typeof image!=='string'||image.length>Math.ceil(MAX_IMAGE/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(image)){
    throw Error('Imagen inválida o mayor a 1 MiB');
  }
  const bytes=Buffer.from(image,'base64');
  if(bytes.toString('base64')!==image)throw Error('Codificación de imagen inválida');
  const png=bytes.length>=45&&bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
    &&bytes.readUInt32BE(8)===13&&bytes.toString('ascii',12,16)==='IHDR'
    &&[bytes.readUInt32BE(16),bytes.readUInt32BE(20)].every(n=>n>0&&n<=4096)
    &&bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex'));
  if(png)return {bytes,mime:'image/png'};
  if(bytes.length>20&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217){
    for(let i=2;i+8<bytes.length&&bytes[i]===255;){
      if(bytes[i+1]===255){i++;continue;}
      const marker=bytes[i+1],size=bytes.readUInt16BE(i+2);
      if(size<2||i+2+size>bytes.length)break;
      if([0xc0,0xc1,0xc2].includes(marker)&&size>=8
          &&[bytes.readUInt16BE(i+5),bytes.readUInt16BE(i+7)].every(n=>n>0&&n<=4096)){
        return {bytes,mime:'image/jpeg'};
      }
      i+=2+size;
    }
  }
  throw Error('Usa una imagen JPEG o PNG válida de hasta 4096 píxeles por lado');
}

function openMenu(dir) {
  const file=path.join(dir,'whatsapp-menu.json');
  let saved={...defaults,revision:0,image:null,transferInfo:'',menuMode:'text',menuText:''};
  if(fs.existsSync(file)){
    const parsed=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!Number.isSafeInteger(parsed.revision)||parsed.revision<0||typeof parsed.enabled!=='boolean')throw Error('Configuración de menú inválida');
    if(parsed.image!==null)decodeImage(parsed.image);
    saved={...saved,...parsed,menuMode:parsed.menuMode??(parsed.image?(process.env.TARS_CATALOG_DYNAMIC==='1'?'both':'image'):'text')};
    if(!['text','image','both'].includes(saved.menuMode)||typeof saved.menuText!=='string'||saved.menuText.length>4000)throw Error('Modalidad de menú inválida');
  }
  function update(body) {
    if(!body||Object.keys(body).some(k=>!['revision','enabled','welcome','deliveryQuestion','delivery','pickup','farewell','image','resetMessages','transferInfo','menuMode','menuText'].includes(k))){
      throw Error('Configuración de menú inválida');
    }
    if(body.revision!==saved.revision)throw Error('El menú cambió; ábrelo nuevamente');
    const next={...saved,revision:saved.revision+1};
    if('enabled' in body){
      if(typeof body.enabled!=='boolean')throw Error('Activación inválida');
      next.enabled=body.enabled;
    }
    if('resetMessages' in body&&typeof body.resetMessages!=='boolean')throw Error('Restauración inválida');
    if(body.resetMessages)for(const field of ['welcome','deliveryQuestion','delivery','pickup','farewell'])next[field]=defaults[field];
    for(const field of ['welcome','deliveryQuestion','delivery','pickup','farewell']){
      if(!(field in body))continue;
      if(typeof body[field]!=='string'||!body[field].trim()||body[field].length>1500)throw Error('Plantilla inválida (1 a 1500 caracteres)');
      next[field]=body[field].trim();
    }
    if('transferInfo' in body){
      if(typeof body.transferInfo!=='string'||body.transferInfo.length>1000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body.transferInfo))throw Error('Datos de transferencia inválidos');
      next.transferInfo=body.transferInfo.trim();
    }
    if('image' in body){
      if(body.image!==null)decodeImage(body.image);
      next.image=body.image;
    }
    if('menuMode' in body){if(!['text','image','both'].includes(body.menuMode))throw Error('Modalidad inválida');next.menuMode=body.menuMode;}
    else if('image' in body)next.menuMode=next.image?(process.env.TARS_CATALOG_DYNAMIC==='1'?'both':'image'):'text';
    if('menuText' in body){if(typeof body.menuText!=='string'||body.menuText.length>4000)throw Error('Texto del menú inválido (máximo 4000 caracteres)');next.menuText=body.menuText.trim();}
    if(next.menuMode!=='text'&&!next.image)throw Error('Selecciona una imagen para esta modalidad');
    atomic(file,JSON.stringify(next));
    saved=next;
    return view();
  }
  function view(){return {...saved,defaults:{welcome:defaults.welcome,deliveryQuestion:defaults.deliveryQuestion,delivery:defaults.delivery,pickup:defaults.pickup,farewell:defaults.farewell}};}
  function image(){return saved.image?decodeImage(saved.image):null;}
  return {view,update,image};
}

module.exports={openMenu,decodeImage};
