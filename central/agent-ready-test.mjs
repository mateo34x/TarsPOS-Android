import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifySetup,policyConfirmed,localConfirmed} from './agent-ready.mjs';
const config={id:'00000000-0000-4000-8000-000000000001',origin:'https://tarspos-android.mateo15rg.workers.dev',key:'a'.repeat(64)},key='b'.repeat(64);
const dashboard={deployment:'commercial',catalogRevision:0,products:[]};
const policy={reported:false,job:null,paused:false,nextPollSeconds:60,reportRequired:true};
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
test('direct setup verifies local contract and agent authorization without periodic receipts or jobs',async()=>{
 const calls=[];
 const result=await verifySetup({config,key,permission:true,consent:true,fetcher:async(url,opt)=>{calls.push({url,opt});return response(calls.length===1?dashboard:policy);}});
 assert.deepEqual(result,{kind:'ready',paused:false});
 assert.equal(calls[0].opt.headers.Authorization,'Bearer '+key);
 assert.equal(calls[1].opt.headers.Authorization,'Bearer '+config.key);
 assert.deepEqual(JSON.parse(calls[1].opt.body),{controlOnly:true});
 assert.equal(calls[1].opt.redirect,'error');
});
test('paused policy remains paused, no diagnostics submitted',async()=>{
 let n=0;
 assert.deepEqual(await verifySetup({config,key,permission:false,consent:false,fetcher:async()=>response(++n===1?dashboard:{reported:false,job:null,paused:true,nextPollSeconds:300})}),{kind:'ready',paused:true});
});
test('wrong local key, consent mismatch, malformed contract or revoked agent cannot pass',async()=>{
 const run=(fetcher,extra={})=>verifySetup({config,key,permission:true,consent:true,fetcher,...extra});
 assert.equal((await run(async()=>response({},401))).kind,'local_http');
 assert.equal((await run(async()=>response({}))).kind,'local_contract');
 assert.equal((await run(async()=>{throw Error('timeout')})).kind,'local_connection');
 let n=0;assert.deepEqual(await run(async()=>++n===1?response(dashboard):response({},401)),{kind:'central_http',status:401,permanent:true});
 assert.equal((await run(async()=>{throw Error('should not call')},{consent:false})).kind,'consent');
 assert.equal((await run(async()=>{throw Error('should not call')},{config:{...config,origin:'https://example.org'}})).kind,'configuration');
 assert.equal(policyConfirmed({...policy,job:{id:'a'}}),false);
 assert.equal(policyConfirmed({...policy,reported:true}),false);
 assert.equal(localConfirmed({deployment:'commercial'}),false);
});
