'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
test('USB journal survives failure, blocks further receipt and never retries',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-usb-'));
 try{
  for(const f of ['usb-printer.js','recovery-store.js'])fs.copyFileSync(path.join(__dirname,f),path.join(dir,f));
  const home=path.join(dir,'home'),bin=path.join(dir,'bin');fs.mkdirSync(path.join(home,'TarsPet'),{recursive:true});fs.writeFileSync(path.join(dir,'pet-mode'),'');fs.writeFileSync(path.join(home,'TarsPet','printer_dynamic'),'mock',{mode:0o700});fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'termux-usb'),'#!/bin/sh\nif [ "$1" = "-l" ]; then echo \'["/dev/bus/usb/001/001"]\'; else echo send >> "$HOME/attempts"; exit 1; fi\n',{mode:0o755});
  const script="const a=require('./usb-printer');const assert=require('node:assert/strict');(async()=>{await assert.rejects(a.printer(Buffer.from('abc'),{kind:'order',id:'0001'}));await assert.rejects(a.printer(Buffer.from('def'),{kind:'order',id:'0002'}));assert.equal(a.printJournal().paused,true);assert.match(a.printJournal().events[0].message,/#0001/);assert.match(a.printJournal().events.at(-1).message,/bloqueado/);})().catch(e=>{console.error(e);process.exitCode=1})";
  const env={...process.env,HOME:home,PATH:bin+':'+process.env.PATH};
  let r=spawnSync(process.execPath,['-e',script],{cwd:dir,env,encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);
  r=spawnSync(process.execPath,['-e',"const a=require('./usb-printer');a.printer(Buffer.from('ghi')).then(()=>process.exitCode=1,()=>{})"],{cwd:dir,env,encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);
  assert.equal(fs.readFileSync(path.join(home,'attempts'),'utf8'),'send\n');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
