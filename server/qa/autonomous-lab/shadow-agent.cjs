'use strict';
// Offline synthetic fixtures only: no real executor, socket or ledger.
function copy(v,max){const raw=JSON.stringify(v);if(raw===undefined||Buffer.byteLength(raw)>max)throw TypeError('Invalid shadow DTO');return JSON.parse(raw);}
async function runShadow({snapshot,catalog,plan,maxSteps=4}){
 if(!Number.isInteger(maxSteps)||maxSteps<1||maxSteps>8)throw RangeError('Invalid step limit');
 const context=copy(snapshot,32768),fixtures=copy(catalog,32768),tools=Object.keys(fixtures),history=[],trace=[];
 for(let i=0;i<maxSteps;i++){
  const p=await plan(copy({context,tools,history},131072));
  if(!p||typeof p.tool!=='string'||!Object.hasOwn(fixtures,p.tool)||!p.args||typeof p.args!=='object'||Array.isArray(p.args))return {mode:'shadow',stop:'unauthorized_or_invalid',trace};
  const f=fixtures[p.tool];if(!f||!['reply','read','write'].includes(f.kind))throw TypeError('Invalid fixture');
  trace.push({tool:p.tool,kind:f.kind});
  if(f.kind==='reply')return {mode:'shadow',stop:'would_reply',trace};
  if(!Object.hasOwn(f,'result'))return {mode:'shadow',stop:'no_fixture',trace};
  history.push({tool:p.tool,simulated:true,result:copy(f.result,8192)});
  if(f.terminal===true)return {mode:'shadow',stop:'terminal_fixture',trace};
 }
 return {mode:'shadow',stop:'step_limit',trace};
}
module.exports={runShadow};
