import fs from 'node:fs';
import path from 'node:path';
import {validateMobileConfig,validatePair} from './mobile-installer-config.mjs';

export function privateDirectory(dir){
  const s=fs.lstatSync(dir);
  if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077)||fs.realpathSync(dir)!==dir)
    throw Error('Unsafe private directory');
  return dir;
}
export function privateRead(file,max=65536){
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const s=fs.fstatSync(fd);
    if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>max)
      throw Error('Unsafe private file');
    return fs.readFileSync(fd);
  }finally{fs.closeSync(fd)}
}
export function productDir(home,product){
  if(!['pos','pet'].includes(product)||!path.isAbsolute(home)||fs.realpathSync(home)!==home||
     !fs.statSync(home).isDirectory()||fs.statSync(home).uid!==process.getuid())throw Error('Invalid QA location');
  return privateDirectory(path.join(privateDirectory(path.join(home,'.tars-mobile-qa')),product));
}
export function readConfig(home,product,now=Date.now()){
  const dir=productDir(home,product);
  const cfg=validateMobileConfig(JSON.parse(privateRead(path.join(dir,'config.json'),4096)),now);
  if(cfg.product!==product)throw Error('QA product mismatch');
  // Refuse shared identities even if a file was provisioned separately.
  const other=product==='pos'?'pet':'pos',otherDir=path.join(path.dirname(dir),other);
  if(fs.lstatSync(otherDir,{throwIfNoEntry:false})){
    privateDirectory(otherDir);
    const raw=JSON.parse(privateRead(path.join(otherDir,'config.json'),4096));
    // An expired sibling cannot run, but may never reuse an identity.
    if(raw.product!==other||raw.environment!=='qa'||raw.id===cfg.id||raw.key===cfg.key)
      throw Error('QA identities must be independent');
    if(!Number.isSafeInteger(raw.expires)||raw.expires<=0)throw Error('Invalid sibling registration');
    validateMobileConfig(raw,raw.expires<=now?raw.expires-1:now);
    if(raw.expires>now)validatePair(...(product==='pos'?[cfg,raw]:[raw,cfg]),now);
  }
  return cfg;
}
