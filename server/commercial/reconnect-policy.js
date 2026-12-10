'use strict';
const STOP_CODES=new Set([401,403,411,440]);
const DELAYS=[5000,10000,20000,30000,60000,120000,300000];
function decision(code){return STOP_CODES.has(Number(code))?'stop':Number(code)===515?'restart':'retry';}
function delayFor(attempt,random=Math.random){return Math.round(DELAYS[Math.min(Math.max(0,attempt),DELAYS.length-1)]*(0.9+0.2*random()));}
module.exports={decision,delayFor};
