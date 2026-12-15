import {uuid,emailOK,verifyPrivateRoute} from './provision.mjs';
export const policyName='TARS Client Enrollment';
export const clientEnrollmentEnabled=env=>env.TARS_CF_CLIENT_ENROLLMENT_READY==='true'&&uuid(env.TARS_CF_ENROLL_APP_ID)&&uuid(env.TARS_CF_ENROLL_POLICY_ID)&&env.TARS_CF_ENROLL_APP_ID!==env.TARS_CF_ENROLL_POLICY_ID;
const MAX=50;
const canonical=e=>emailOK(e)&&e===e.toLowerCase()&&e===e.trim()&&!e.includes('*');
function exactPolicy(p,id){
 if(p?.id!==id||p.name!==policyName||p.decision!=='allow'||p.app_count!==1||!Array.isArray(p.include)||!p.include.length||!Array.isArray(p.require)||p.require.length||!Array.isArray(p.exclude)||p.exclude.length||p.purpose_justification_required===true||p.approval_required===true||p.isolation_required===true||p.policy_resolution_account_id)throw Error('Política de inscripción no coincide');
 const emails=p.include.map(x=>{
  if(!x||Object.keys(x).length!==1||!x.email||Object.keys(x.email).length!==1||!canonical(x.email.email))throw Error('Solo correos exactos en política dedicada');
  return x.email.email;
 });
 if(new Set(emails).size!==emails.length)throw Error('Correos duplicados');
 return emails;
}
async function readPolicy(env,api){
 if(!clientEnrollmentEnabled(env))throw Error('Inscripción administrada no habilitada');
 const appId=env.TARS_CF_ENROLL_APP_ID,id=env.TARS_CF_ENROLL_POLICY_ID;
 const app=await api('GET','/access/apps/'+appId);
 if(app?.id!==appId||app.type!=='warp'||!Array.isArray(app.policies)||app.policies.filter(p=>p.id===id).length!==1)throw Error('Política no asociada exclusivamente a inscripción WARP');
 const p=await api('GET','/access/policies/'+id);
 return {id,p,emails:exactPolicy(p,id)};
}
// This only permits WARP enrollment. It does NOT grant access to any other
// application, change device profiles, or indicate actual seats consumed.
export async function authorizeClient({env,remote,email,api}){
 if(!canonical(email)||remote?.email!==email||remote?.state!=='ready')throw Error('Correo o red del negocio no confirmado');
 if(!clientEnrollmentEnabled(env))throw Error('Inscripción administrada no habilitada');
 // Recheck the business route, port, vnet and exact per-business policies.
 // Never obtain or expose a connector token in this operation.
 await verifyPrivateRoute(remote,api,remote.ip);
 const {id,p,emails}=await readPolicy(env,api);
 if(emails.includes(email))return {email,authorized:true,managedEmails:emails.length,limit:MAX};
 if(emails.length>=MAX)throw Error('Límite de lista administrada alcanzado');
 const next=[...emails,email];
 // Dedicated exact-email policy only; preserve existing members and duration.
 const payload={name:policyName,decision:'allow',include:next.map(email=>({email:{email}})),require:[],exclude:[],...(typeof p.session_duration==='string'?{session_duration:p.session_duration}:{})};
 // Never repeat an ambiguous write in this request. Next invocation reads back first.
 await api('PUT','/access/policies/'+id,payload);
 const checked=await readPolicy(env,api);
 if(checked.emails.length!==next.length||next.some(x=>!checked.emails.includes(x)))throw Error('Autorización no confirmada; revisar política');
 return {email,authorized:true,managedEmails:checked.emails.length,limit:MAX};
}
