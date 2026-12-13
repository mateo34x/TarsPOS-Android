import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
export function controlAcknowledged(config,ack,since,now=Date.now()){
 return typeof config?.id==='string'&&config.id.length>0&&ack?.id===config.id&&ack.version==='0.0.4'&&Number.isFinite(ack.at)&&ack.at>=since&&ack.at<=now&&now-ack.at<90000&&(ack.paused===true||ack.api===true);
}
export function acknowledged(config,ack,since,now=Date.now(),permission=false){
 return typeof config?.id==='string'&&config.id.length>0&&ack?.id===config.id&&Number.isFinite(ack.at)&&ack.at>=since&&ack.at<=now&&now-ack.at<90000&&ack.api===true&&ack.remoteRestart===permission;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [dir,from,allow,mode]=process.argv.slice(2);const since=Number(from);
 if(!dir||!Number.isFinite(since)||!['yes','no'].includes(allow))process.exit(1);
 const config=JSON.parse(fs.readFileSync(path.join(dir,'config.json'),'utf8'));
 for(let i=0;i<100;i++){
  if(mode==='existing')try{const ack=JSON.parse(fs.readFileSync(path.join(dir,'last-control-ack.json'),'utf8'));if(controlAcknowledged(config,ack,since)){console.log(ack.paused?'Central confirmó control; vigilancia permanece pausada.':'Central confirmó comunicación y API local.');process.exit(0);}}catch{}
  try{const ack=JSON.parse(fs.readFileSync(path.join(dir,'last-ack.json'),'utf8'));
   if(acknowledged(config,ack,since,Date.now(),allow==='yes')){console.log('Central confirmó señal autenticada y API local.');process.exit(0);}
  }catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 console.error('No se confirmó una señal reciente de Central con API local; revisa conexión y reintenta.');
 process.exit(1);
}
