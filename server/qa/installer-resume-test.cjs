'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const files=['app/src/main/java/com/tars/pos/InstallGuidePage.java','ios/Sources/InstallerSetup.swift'];
function cmd(f,label){
 const line=fs.readFileSync(path.join(root,f),'utf8').split('\n').find(x=>x.includes('"'+label+'"'));
 assert.ok(line,label);
 const c=(line.match(/"(?:\\.|[^"\\])*"/g)||[]).map(x=>JSON.parse(x)).find(x=>x.includes('git ')&&x.includes('bash '));
 assert.ok(c,label);return c;
}
test('resume commands in both apps are equal; recover missing, dirty and interrupted downloads without deleting originals',()=>{
 const a=cmd(files[0],'Copiar reanudación'),b=cmd(files[1],'Copiar reanudación');assert.equal(a,b);
 for(const f of files)for(const label of ['Copiar instalación nueva','Copiar actualización','Copiar reanudación','Copiar alternativa Wi-Fi','Copiar configuración remota'])execFileSync('bash',['-n','-c',cmd(f,label)]);
 const pin=a.match(/pin=([a-f0-9]{40})/)[1],branch=a.match(/git clone --branch ([^ ]+)/)[1],folder=a.match(/base="\$HOME\/([^"]+)"/)[1],script=a.match(/bash "\$d\/([^"]+)"/)[1];
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tars-resume-'));
 try{
  const origin=path.join(tmp,'origin'),home=path.join(tmp,'home'),marker=path.join(tmp,'marker');
  fs.mkdirSync(origin);fs.mkdirSync(home);
  const git=(...args)=>execFileSync('git',['-C',origin,...args],{encoding:'utf8'}).trim();
  git('init','-b',branch);git('config','user.email','test@example.invalid');git('config','user.name','Test');
  fs.mkdirSync(path.dirname(path.join(origin,script)),{recursive:true});
  fs.writeFileSync(path.join(origin,script),'#!/bin/bash\nprintf "ok\\n" >> "$MARKER"\n');
  git('add','.');git('commit','-m','fixture');
  const actual=git('rev-parse','HEAD'),c=a.replaceAll(pin,actual).replace('https://github.com/mateo34x/TarsPOS-Android.git',origin);
  const env={...process.env,HOME:home,MARKER:marker};
  const run=()=>{const r=spawnSync('bash',['-c',c],{env,encoding:'utf8',input:'q\n',timeout:15000});assert.equal(r.status,0,r.stderr+'\n'+r.stdout);};
  const base=path.join(home,folder);
  run();assert.ok(fs.existsSync(path.join(base,'.git')));assert.equal(fs.readFileSync(marker,'utf8'),'ok\n');
  fs.appendFileSync(path.join(base,script),'# local change\n');run();assert.match(fs.readFileSync(path.join(base,script),'utf8'),/local change/);
  const copies=fs.readdirSync(home).filter(x=>x.startsWith(folder+'-Resume.'));assert.equal(copies.length,1);
  run();assert.equal(fs.readdirSync(home).filter(x=>x.startsWith(folder+'-Resume.')).length,1);
  fs.renameSync(base,base+'-preserved');fs.mkdirSync(base);fs.writeFileSync(path.join(base,'partial'),'preserve');
  run();assert.equal(fs.readFileSync(path.join(base,'partial'),'utf8'),'preserve');
  assert.equal(fs.readFileSync(marker,'utf8'),'ok\n'.repeat(4));
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('installer lock waits and avoids child descriptor leakage',()=>{
 const pet=fs.existsSync(path.join(root,'pet/install.sh'))&&cmd(files[0],'Copiar reanudación').includes('TARS-Pet');
 const s=fs.readFileSync(path.join(root,pet?'pet/install.sh':'server/installer/setup-all.sh'),'utf8');
 assert.match(s,/flock -w 10 .*?-E 75/);assert.match(s,/Enter para reintentar aquí/);
 if(pet)assert.match(s,/flock -w 10 -o -E 75/);else{assert.match(s,/run\(\)\{ bash "\$here\/install.sh" "\$@" 9>&-; \}/);assert.match(s,/setup-remote.sh" --remote 9>&-/);}
});

test('update, resume and remote access on both clients pin the same POS runtime',()=>{
 const source=cmd(files[0],'Copiar actualización');
 assert.equal(source,cmd(files[1],'Copiar actualización'));
 const pin=source.match(/checkout --detach ([0-9a-f]{40})/)[1];
 const branch=source.match(/git clone --branch ([^ ]+)/)[1];
 for(const file of files){
  for(const label of ['Copiar instalación nueva','Copiar reanudación','Copiar alternativa Wi-Fi','Copiar configuración remota']){
   const command=cmd(file,label);
   assert.ok(command.includes(pin)&&command.includes(branch),file+' '+label);
  }
 }
 const remote=fs.readFileSync(path.join(root,'app/src/main/assets/remote-wifi-setup.sh'),'utf8');
 assert.ok(remote.includes(pin)&&remote.includes(branch));
});
