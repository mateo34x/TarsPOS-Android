// Cloudflare Worker: directory only. Bind KV as REGISTRY and secret PUBLISH_KEY.
const headers={"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
const validOrigin=s=>typeof s==="string"&&/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(s);
const hex=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
async function equal(a,b){
 const enc=new TextEncoder();const [x,y]=await Promise.all([a,b].map(s=>crypto.subtle.digest("SHA-256",enc.encode(s))));
 return crypto.subtle.timingSafeEqual(x,y);
}
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.pathname!=="/v1/endpoint"||url.search)return reply({error:"Not found"},404);
 if(req.method==="GET"){
  const value=await env.REGISTRY.get("endpoint",{type:"json",cacheTtl:30});
  if(!value||value.expires<=Math.floor(Date.now()/1000))return reply({error:"Offline"},503);
  return reply(value);
 }
 if(req.method!=="PUT")return reply({error:"Method not allowed"},405);
 if(!hex(env.PUBLISH_KEY)||!await equal(req.headers.get("Authorization")||"","Bearer "+env.PUBLISH_KEY))return reply({error:"Unauthorized"},401);
 try{
  const raw=await req.text();if(raw.length>1024)return reply({error:"Too large"},413);
  const r=JSON.parse(raw),now=Math.floor(Date.now()/1000);
  if(!validOrigin(r.origin)||!Number.isSafeInteger(r.expires)||r.expires<=now||r.expires>now+360||!hex(r.signature))return reply({error:"Invalid record"},400);
  await env.REGISTRY.put("endpoint",JSON.stringify({origin:r.origin,expires:r.expires,signature:r.signature}),{expirationTtl:360});
  return reply({ok:true});
 }catch{return reply({error:"Invalid request"},400);}
}};
