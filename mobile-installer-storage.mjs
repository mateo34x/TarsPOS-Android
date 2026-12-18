import fs from 'node:fs';
import path from 'node:path';
import {validateMobileConfig} from './mobile-installer-config.mjs';

// Explicit QA-only directory; never overwrite existing credentials.
export function storeConfig(home, input, now=Date.now()) {
  const cfg=validateMobileConfig(input,now);
  if (!path.isAbsolute(home) || fs.realpathSync(home)!==home ||
      !fs.statSync(home).isDirectory() || fs.statSync(home).uid!==process.getuid())
    throw Error('Invalid home');
  const root=path.join(home,'.tars-mobile-qa');
  const privateDir=p=>{
    try { fs.mkdirSync(p,{mode:0o700}); }
    catch(e){if(e.code!=='EEXIST')throw e;}
    const s=fs.lstatSync(p);
    if(!s.isDirectory() || s.uid!==process.getuid() || (s.mode&0o077))
      throw Error('Unsafe QA directory');
  };
  privateDir(root);
  const dir=path.join(root,cfg.product);
  privateDir(dir);
  const target=path.join(dir,'config.json');
  const stage=fs.mkdtempSync(path.join(dir,'.stage-'));
  try {
    const tmp=path.join(stage,'config.json');
    const fd=fs.openSync(tmp,'wx',0o600);
    try {fs.writeFileSync(fd,JSON.stringify(cfg)+'\n');fs.fsyncSync(fd);}
    finally {fs.closeSync(fd);}
    // Atomic publication without replacing an existing file or symlink.
    fs.linkSync(tmp,target);
    return target;
  } finally {fs.rmSync(stage,{recursive:true,force:true});}
}
