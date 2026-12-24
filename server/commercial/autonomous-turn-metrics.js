'use strict';
// One observed agent turn, not a completed commercial transaction.
// No message, customer, order ID, provider response or credential is retained.
const {performance}=require('node:perf_hooks');
function createTurnMetrics({capacity=500,clock=()=>performance.now(),mode='synthetic_lab'}={}){
 if(!Number.isInteger(capacity)||capacity<1||capacity>10000)throw Error('Invalid capacity');
 if(!['synthetic_lab','business_tools'].includes(mode))throw Error('Invalid mode');
 const rows={pet:[],pos:[]},cursor={pet:0,pos:0};
 function start(kind){
  if(!Object.hasOwn(rows,kind))throw Error('Invalid kind');
  const begin=clock(),tools=new Map();let closed=false,calls=0,known=0,input=0,output=0;
  return {
   modelCall(){if(closed)return ()=>{};calls++;let reported=false;return (i,o)=>{if(closed||reported||![i,o].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000000))return;reported=true;known++;input+=i;output+=o;};},
   tool(name){if(!closed&&typeof name==='string'&&/^[a-z_]{1,40}$/.test(name))tools.set(name,(tools.get(name)||0)+1);},
   end(outcome){if(closed)return;closed=true;const ms=clock()-begin;if(!Number.isFinite(ms)||ms<0)return;const result=['verified','reply','clarification','failed','uncertain','disabled'].includes(outcome)?outcome:'failed';rows[kind][cursor[kind]]={ms,result,calls,known,input,output,tools};cursor[kind]=(cursor[kind]+1)%capacity;}
  };
 }
 function summary(kind){
  const r=kind?rows[kind]||[]:[...rows.pet,...rows.pos],times=r.map(x=>x.ms).sort((a,b)=>a-b),q=p=>times.length?Math.round(times[Math.ceil(times.length*p)-1]):null;
  const sum=k=>r.reduce((n,x)=>n+x[k],0),outcomes={verified:0,reply:0,clarification:0,failed:0,uncertain:0,disabled:0},tools=new Map();
  for(const x of r){outcomes[x.result]++;for(const [k,v] of x.tools)tools.set(k,(tools.get(k)||0)+v);}
  return {unit:'agent_turn',mode,volatile:true,turns:r.length,outcomes,p50ms:q(.5),p95ms:q(.95),modelCalls:sum('calls'),callsWithoutUsage:sum('calls')-sum('known'),knownInputTokens:sum('input'),knownOutputTokens:sum('output'),tools:Object.fromEntries(tools)};
 }
 return {start,summary};
}
module.exports={createTurnMetrics};
