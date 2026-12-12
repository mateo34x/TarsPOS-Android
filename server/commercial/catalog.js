'use strict';
// Append-only price/name versions; array index is a permanent sale item ID.
const MAX_SLOTS=512,MAX_ACTIVE=100;
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
function product(name,price){
 if(typeof name!=='string'||name.trim()!==name||name.length<2||name.length>60||! /^[\p{L}][\p{L}\p{N} ]*$/u.test(name)||/\s{2,}/.test(name)||!Number.isSafeInteger(price)||price<1||price>10000000)throw Error('Nombre (letras, números y espacios) y precio entero COP válidos requeridos');
 return {name,price,active:true};
}
function validate(c){
 if(!c||!Number.isSafeInteger(c.revision)||c.revision<0||!Array.isArray(c.slots)||c.slots.length>MAX_SLOTS)throw Error('Catálogo inválido');
 const active=new Set();
 for(const p of c.slots){if(!p||typeof p.active!=='boolean')throw Error('Versión de producto inválida');product(p.name,p.price);if(p.active){const n=norm(p.name);if(active.has(n))throw Error('Producto duplicado');active.add(n);}}
 if(active.size>MAX_ACTIVE)throw Error('Máximo 100 productos activos');
 return c;
}
function change(c,a){
 validate(c);if(a.revision!==c.revision)throw Error('Catálogo cambió; actualiza antes de guardar');
 const next={revision:c.revision+1,slots:c.slots.map(p=>({...p}))};
 if(!['add','edit','delete'].includes(a.operation))throw Error('Operación de catálogo inválida');
 if(a.operation!=='add'){if(!Number.isInteger(a.index)||!next.slots[a.index]?.active)throw Error('Producto retirado o inexistente');next.slots[a.index].active=false;}
 if(a.operation!=='delete'){if(next.slots.length>=MAX_SLOTS)throw Error('Límite de 512 versiones alcanzado');next.slots.push(product(a.name,a.price));}
 return validate(next);
}
module.exports={validate,change,MAX_SLOTS,MAX_ACTIVE};
