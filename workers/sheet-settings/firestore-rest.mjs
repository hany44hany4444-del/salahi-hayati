const enc=s=>encodeURIComponent(s);
const base64url=x=>btoa(String.fromCharCode(...x)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytes=x=>new TextEncoder().encode(x);
const sessions=new WeakMap();
export async function googleToken(env,send=fetch){
 const old=sessions.get(env); if(old&&old.until>Date.now())return old.token;
 const service=JSON.parse(env.FIRESTORE_SA_JSON||'null');
 if(!service?.client_email||!service?.private_key)throw Error('missing-service-identity');
 const pk=service.private_key.replace(/-----[^-]+-----|\s/g,'');
 const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pk),x=>x.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const now=Math.floor(Date.now()/1000), aud='https://oauth2.googleapis.com/token';
 const head=base64url(bytes(JSON.stringify({alg:'RS256',typ:'JWT'})));
 const payload=base64url(bytes(JSON.stringify({iss:service.client_email,scope:'https://www.googleapis.com/auth/datastore',aud,iat:now,exp:now+300})));
 const sig=base64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,bytes(`${head}.${payload}`))));
 const r=await send(aud,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${head}.${payload}.${sig}`}),redirect:'manual'});
 if(!r.ok)throw Error('service-identity-unavailable');
 const j=await r.json();if(!j.access_token)throw Error('service-token-unavailable');
 sessions.set(env,{token:j.access_token,until:Date.now()+Math.max(0,Math.min(3300,Number(j.expires_in)-90))*1000});return j.access_token;
}
export class ExactFirestoreTimestamp {
 constructor(rfc3339){
  if(typeof rfc3339!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(rfc3339))throw Error('invalid-timestamp');
  this.rfc3339=rfc3339;Object.freeze(this);
 }
}
function fromValue(v){
 if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return Number(v.doubleValue);
 if('booleanValue'in v)return v.booleanValue;if('timestampValue'in v)return new ExactFirestoreTimestamp(v.timestampValue);
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(fromValue);if('mapValue'in v)return fromFields(v.mapValue.fields);return null;
}
const fromFields=v=>Object.fromEntries(Object.entries(v||{}).map(([k,x])=>[k,fromValue(x)]));
function value(v){
 if(v===null)return {nullValue:null};if(typeof v==='string')return {stringValue:v};if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number')return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};if(v instanceof ExactFirestoreTimestamp)return {timestampValue:v.rfc3339};if(v instanceof Date)return {timestampValue:v.toISOString()};
 if(Array.isArray(v))return {arrayValue:{values:v.map(value)}};if(typeof v==='object')return {mapValue:{fields:fields(v)}};throw Error('unsupported-value');
}
const fields=o=>Object.fromEntries(Object.entries(o).map(([k,x])=>[k,value(x)]));
export function firestoreRest(project,token,send=fetch){
 if(!/^[a-z][a-z0-9-]{3,40}$/.test(project))throw Error('project-invalid');
 const root=`projects/${project}/databases/(default)/documents`, endpoint='https://firestore.googleapis.com/v1/'+root;
 const docName=path=>`${root}/${path}`;
 const clean=path=>path.split('/').map(enc).join('/');
 const snap=d=>({exists:!!d,id:d?.name.split('/').at(-1)||'',path:d?.name.slice(root.length+1)||'',data:()=>d?fromFields(d.fields):undefined});
 async function rest(path,opt={},missing=false){
  // إعادة المحاولة للأخطاء المؤقتة بس (408/429/5xx أو فشل شبكة)، وللقراءات بس —
  // الكتابة (:commit) مابتتعادش عشان مايحصلش تطبيق مزدوج.
  const method=String(opt.method||'GET').toUpperCase();
  const idempotent=(method==='GET')||/:runQuery$/.test(path);
  const retriable=st=>st===408||st===429||st>=500;
  let lastErr=null;
  for(let attempt=0;attempt<2;attempt++){
   try{
    const r=await send(endpoint+path,{method,redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:opt.data?JSON.stringify(opt.data):undefined});
    if(missing&&r.status===404)return null;
    if(!r.ok){
      try{ if(r.body&&r.body.cancel)await r.body.cancel() }catch(_){}
      const err=Error('firestore-unavailable-'+r.status); err.status=r.status; throw err;
    }
    return await r.json();
   }catch(e){
    lastErr=e;
    const st=Number(e&&e.status||0);
    const canRetry=st?retriable(st):true;
    if(attempt===0&&canRetry&&idempotent){ await new Promise(r=>setTimeout(r,150+Math.random()*150)); continue }
    throw e;
   }
  }
  throw lastErr||Error('firestore-unavailable');
 }
 async function query(q,tx){
   const dirs=q.path.split('/'), from=dirs.pop(); const query={from:[{collectionId:from,...(q.group?{allDescendants:true}:{})}],limit:q.n};
   if(q.sort)query.orderBy=[{field:{fieldPath:q.sort},direction:q.desc?'DESCENDING':'ASCENDING'}];
   if(q.tie)query.orderBy.push({field:{fieldPath:'__name__'},direction:q.desc?'DESCENDING':'ASCENDING'});
   // حقل اختيار (field mask): بيرجّع الحقول المطلوبة بس — مهم عشان سطور السجل فيها صوت base64
   if(Array.isArray(q.sel)&&q.sel.length)query.select={fields:q.sel.map(f=>({fieldPath:f}))};
   const fs=(q.filters&&q.filters.length)?q.filters:(q.filter?[q.filter]:[]);
   if(fs.length===1)query.where={fieldFilter:{field:{fieldPath:fs[0][0]},op:OPS[fs[0][1]]||'EQUAL',value:value(fs[0][2])}};
   else if(fs.length>1)query.where={compositeFilter:{op:'AND',filters:fs.map(f=>({fieldFilter:{field:{fieldPath:f[0]},op:OPS[f[1]]||'EQUAL',value:value(f[2])}}))}};
   if(q.cursor){
     const ref=x=>({referenceValue:docName(q.group?x:q.path+'/'+x)});
     query.startAt={values:q.tie?[value(q.cursor.ts),ref(q.cursor.id)]:[q.sort==='__name__'?ref(q.cursor):value(q.cursor)],before:false};
   }
   const rows=await rest((dirs.length?'/'+dirs.map(enc).join('/'):'')+':runQuery',{method:'POST',data:{structuredQuery:query,...(tx?{transaction:tx}:{})}});
   const docs=rows.filter(x=>x.document).map(x=>snap(x.document)); return {docs,size:docs.length};
 }
 function doc(path){return {path,get:async()=>snap(await rest('/'+clean(path),{},true)),
  // merge: بنبعت updateMask بالحقول المطلوبة بس. من غيرها Firestore بيستبدل المستند كله
  // (وبيمسح باقي الحقول) — وده كان هيضيّع اسم المجموعة وعدّاد الأطفال عند تعديل القوالب.
  set:async (data,opt)=>{const w={update:{name:docName(path),fields:fields(data)}};
    if(opt&&opt.merge)w.updateMask={fieldPaths:Object.keys(data)};
    return rest(':commit',{method:'POST',data:{writes:[w]}})}}}
 const OPS={'==':'EQUAL','<':'LESS_THAN','<=':'LESS_THAN_OR_EQUAL','>':'GREATER_THAN','>=':'GREATER_THAN_OR_EQUAL'};
 function collection(path){const q={path,type:'collection',n:100,limit(n){q.n=n;return q},orderBy(s,d){q.sort=s;q.desc=d==='desc';return q},where(k,o,v){if(!OPS[o])throw Error('operator');q.filters=q.filters||[];q.filters.push([k,o,v]);q.filter=q.filters[q.filters.length-1];return q},select(){q.sel=Array.prototype.slice.call(arguments).filter(x=>typeof x==='string'&&/^[A-Za-z0-9_]{1,40}$/.test(x));return q},startAfter(v){q.cursor=v;return q},withDocumentTie(){q.tie=true;return q},get:()=>query(q),doc:()=>({id:crypto.randomUUID().replace(/-/g,'').slice(0,20)})};return q}
 async function runTransaction(fn){
  const {transaction}=await rest(':beginTransaction',{method:'POST',data:{}});const writes=[];
  try{
   const out=await fn({get:async r=>r.type==='collection'?query(r,transaction):rest(':batchGet',{method:'POST',data:{documents:[docName(r.path)],transaction}}).then(rows=>snap(rows.find(x=>x.found)?.found)),
     set:(r,x)=>writes.push({update:{name:docName(r.path),fields:fields(x)}}),
     create:(r,x)=>writes.push({update:{name:docName(r.path),fields:fields(x)},currentDocument:{exists:false}}),
     delete:r=>writes.push({delete:docName(r.path)})});
   await rest(':commit',{method:'POST',data:{transaction,writes}});return out;
  }catch(e){try{await rest(':rollback',{method:'POST',data:{transaction}})}catch{}throw e}
 }
 return {doc,collection,collectionGroup:path=>Object.assign(collection(path),{group:true}),runTransaction};
}
// Identity Toolkit verifies the signed Firebase token and supplies the bound UID.
// سبب رفض التوكن — بيتسجل في اللوج كود بس، من غير أي توكن أو بيانات شخصية
function authReject(why){ try{ console.log(JSON.stringify({ev:'auth-reject',why:why})) }catch{} }
export async function verifiedFirebaseUid(project,webKey,req,send=fetch){
 const auth=req.headers.get('authorization')||'';
 const token=/^Bearer (\S+)$/.exec(auth)?.[1];
 if(!token||token.length>8000||!webKey){
   authReject(!auth?'no-header':(!token?'bad-header-format':(token.length>8000?'token-too-long':'no-web-key')));
   return null;
 }
 let claims;try{claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))}catch{ authReject('payload-undecodable'); return null }
 if(claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project||typeof claims.sub!=='string'||!(/^[-_a-zA-Z0-9]{1,128}$/.test(claims.sub))){
   authReject(claims.aud!==project?'aud-mismatch':(claims.iss!=='https://securetoken.google.com/'+project?'iss-mismatch':'bad-sub'));
   return null;
 }
 const check=await send('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+enc(webKey),{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
 if(!check.ok){ authReject('lookup-http-'+check.status); return null }
 const j=await check.json();
 if(j.users?.[0]?.localId===claims.sub)return claims.sub;
 authReject('lookup-uid-mismatch');
 return null;
}
