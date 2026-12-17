'use strict';
const {performance}=require('node:perf_hooks');
function createMetrics({capacity=500,clock=()=>performance.now()}={}){
 if(!Number.isInteger(capacity)||capacity<1||capacity>100000)throw RangeError('Invalid capacity');
 const windows={live:[],shadow:[]},cursor={live:0,shadow:0};
 function checkMode(mode){if(!Object.hasOwn(windows,mode))throw TypeError('Invalid mode');}
 function start(mode){checkMode(mode);const begin=clock();let closed=false,calls=0,known=0,input=0,output=0;const tools=new Map();
  const check=()=>{if(closed)throw Error('Task closed');};
  return {
   modelCall(){check();calls++;let reported=false;return (i,o)=>{check();if(reported||![i,o].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid usage');reported=true;known++;input+=i;output+=o;};},
   tool(name){check();if(typeof name!=='string'||!/^[a-z][a-z0-9_]{0,79}$/i.test(name))throw TypeError('Invalid tool');tools.set(name,(tools.get(name)||0)+1);},
   end(status){check();if(!['success','failed','uncertain','cancelled'].includes(status))throw TypeError('Invalid status');const ms=clock()-begin;if(!Number.isFinite(ms)||ms<0)throw Error('Invalid monotonic duration');closed=true;windows[mode][cursor[mode]]={status,ms,calls,known,input,output,tools};cursor[mode]=(cursor[mode]+1)%capacity;}
  };
 }
 function summary(mode){checkMode(mode);const rows=windows[mode],times=rows.map(r=>r.ms).sort((a,b)=>a-b),q=p=>times.length?times[Math.ceil(times.length*p)-1]:null,sum=k=>rows.reduce((n,r)=>n+r[k],0);const statuses={success:0,failed:0,uncertain:0,cancelled:0},tools=new Map();
  for(const r of rows){statuses[r.status]++;for(const [k,v] of r.tools)tools.set(k,(tools.get(k)||0)+v);}
  return {tasks:rows.length,statuses,successRate:rows.length?statuses.success/rows.length:null,p50ms:q(.5),p95ms:q(.95),modelCalls:sum('calls'),callsWithoutUsage:sum('calls')-sum('known'),knownInputTokens:sum('input'),knownOutputTokens:sum('output'),tools:Object.fromEntries(tools)};
 }
 return {start,summary};
}
module.exports={createMetrics};
