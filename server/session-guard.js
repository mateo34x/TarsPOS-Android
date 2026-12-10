'use strict';
// No credentials, message bodies or identifiers are retained.
function createSessionGuard({now=Date.now,windowMs=120000,threshold=3}={}){
 let connected=false, openedAt=0, lastIncoming=0, lastOutgoing=0, errors=[], failures=0, terminal=false;
 const prune=()=>{errors=errors.filter(t=>now()-t<windowMs);};
 return {
  open(){connected=true;openedAt=now();lastIncoming=0;lastOutgoing=0;terminal=false;},
  close({requiresPairing=false}={}){connected=false;terminal=requiresPairing;failures++;},
  incoming(){if(connected){lastIncoming=now();failures=0;}},
  outgoing(){if(connected)lastOutgoing=now();},
  error(err){const msg=String(err?.message||err||'');if(/No matching sessions|No session found to decrypt|failed to decrypt message/i.test(msg)){prune();errors.push(now());if(errors.length>100)errors.shift();}},
  snapshot(){prune();return {state:terminal?'pairing_required':!connected?'disconnected':errors.length>=threshold?'degraded':lastIncoming?'receiving':'connected_unverified',openedAt,lastIncoming,lastOutgoing,decryptErrors:errors.length,reconnectFailures:failures};},
  retryDelay(){return Math.min(60000,2000*2**Math.min(failures,5));}
 };
}
module.exports={createSessionGuard};
