// اختبارات Worker معايير الشيت: مين مسموح، وإيه اللي بيتبعت للموديل، والرفض عند أي شكل غلط.
import {createWorker,clearFeedCache} from './worker.mjs';
import {checkCriteria,readModelJson,buildRequest} from './convert.mjs';
import {checkChildText,readUnderstandJson,buildUnderstandRequest} from './understand.mjs';
import {checkUpload,buildFileRequest} from './fileconvert.mjs';
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,300))};
const eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});

const validModel=JSON.stringify({prayers:[['fajr','الفجر'],['dhuhr','الظهر'],['asr','العصر'],['maghrib','المغرب'],['isha','العشاء']].map(([key,label])=>({key,label,synonyms:[label,'صلاة '+label]})),doneWords:['صليت','سجلت'],lateWords:['متأخر'],excusedWords:['مريض'],rules:{requirePrayerName:true,allowFuture:false}});
const modelPayload=(text)=>({candidates:[{content:{parts:[{text}]}}]});

eq('reject short criteria',checkCriteria('قصير').ok,false);
eq('reject long criteria',checkCriteria('ا'.repeat(2001)).ok,false);
eq('reject link',checkCriteria('شوف الرابط https://x.com').ok,false);
eq('accept normal',checkCriteria('الطفل يسجل الصلوات الخمس والتأخير يتحسب').ok,true);
const req=buildRequest('معايير','k');
eq('model request has no child fields',/children|childName|messages/.test(req.init.body),false);
eq('request sends criteria only',JSON.parse(req.init.body).contents[0].parts[0].text.includes('معايير'),true);
eq('model json parsed',readModelJson(modelPayload(validModel)).ok,true);
eq('model non-json rejected',readModelJson(modelPayload('تمام')).error,'model-not-json');
eq('model bad shape rejected',readModelJson(modelPayload('{"prayers":[]}')).ok,false);
eq('model missing prayer rejected',readModelJson(modelPayload(JSON.stringify({...JSON.parse(validModel),prayers:JSON.parse(validModel).prayers.slice(0,4)}))).ok,false);
eq('empty output rejected',readModelJson({}).error,'empty-model-output');

const env={ENABLE_SHEET_SETTINGS:'true',FIRESTORE_PROJECT:'salahi-hayati-321e7',FIREBASE_WEB_KEY:'k',GEMINI_API_KEY:'g',CLIENT_ORIGINS:'https://localhost'};
const PATH='/sheetSettingsFromCriteria';
const mk=({member={role:'supervisor',groupIds:['g1']},uidv='sup',conv}={})=>createWorker({
  token:async()=>'t',
  connect:()=>({doc:()=>({get:async()=>({exists:!!member,data:()=>member})})}),
  uid:async()=>uidv,
  convertFn:conv||(async()=>({ok:true,settings:JSON.parse(validModel),criteria:'معايير المشرف',model:'gemini-2.5-flash'}))
}).fetch;
const call=async(fetch,{body,method='POST',origin='https://localhost'}={})=>{
  const r=await fetch(new Request('https://w.example'+PATH,{method,headers:origin?{Origin:origin,'content-type':'application/json'}:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env);
  let j=null;try{j=await r.json()}catch{}
  return {status:r.status,result:j&&j.result};
};
const good={data:{groupId:'g1',criteria:'الطفل يسجل الصلوات الخمس، والتأخير يتحسب'}};

let out=await call(mk(),{body:good});
eq('supervisor ok',[out.status,out.result.ok,out.result.settings.prayers.length],[200,true,5]);
out=await call(mk({uidv:null}),{body:good});
eq('no token 401',out.status,401);
out=await call(mk({member:{role:'child',groupId:'g1'}}),{body:good});
eq('child 403',out.status,403);
out=await call(mk({member:null}),{body:good});
eq('unknown member 403',out.status,403);
out=await call(mk({member:{role:'supervisor',groupIds:['g2']}}),{body:good});
eq('other group 403',out.status,403);
out=await call(mk(),{body:{data:{groupId:'g1',criteria:'x',extra:1}}});
eq('extra field 400',out.status,400);
out=await call(mk(),{body:{data:{groupId:'g1'}}});
eq('missing criteria 400',out.status,400);
out=await call(mk(),{body:good,origin:'https://evil.example'});
eq('bad origin 404',out.status,404);
out=await call(mk(),{method:'GET'});
eq('get 405',out.status,405);
out=await call(mk({conv:async()=>({ok:false,error:'model-shape-invalid',errors:['prayer-missing:asr']})}),{body:good});
eq('model failure reported',[out.result.ok,out.result.error],[false,'model-shape-invalid']);
const envOff={...env,ENABLE_SHEET_SETTINGS:'false'};
const r=await mk()(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify(good)}),envOff);
eq('disabled 503',r.status,503);

// ===== مسار فهم كلام الطفل (قرار هاني ٩:٤٠ص) =====
eq('child text empty rejected',checkChildText('  ').error,'text-empty');
eq('child text too long rejected',checkChildText('ا'.repeat(301)).error,'text-too-long');
eq('child text with link rejected',checkChildText('شوف https://x.com').error,'text-has-link');
eq('child text ok',checkChildText('العصر').ok,true);
const ur=buildUnderstandRequest({text:'صليت العصر',criteria:'معايير المشرف',key:'k'});
const urBody=JSON.parse(ur.init.body);
eq('understand sends text + criteria only',urBody.contents[0].parts[0].text.includes('صليت العصر')&&urBody.contents[0].parts[0].text.includes('معايير المشرف'),true);
eq('understand request has no identity fields',/uid|childId|groupId|phone/.test(ur.init.body),false);
eq('understand json ok',readUnderstandJson(modelPayload(JSON.stringify({prayer:'asr',kind:'done',needsConfirm:false}))).decision,{prayer:'asr',kind:'done',needsConfirm:false});
eq('understand none -> needs confirm',readUnderstandJson(modelPayload(JSON.stringify({prayer:'none',kind:'none',needsConfirm:false}))).decision.needsConfirm,true);
eq('understand bad prayer rejected',readUnderstandJson(modelPayload(JSON.stringify({prayer:'fajr2',kind:'done',needsConfirm:false}))).error,'model-bad-prayer');
eq('understand bad kind rejected',readUnderstandJson(modelPayload(JSON.stringify({prayer:'fajr',kind:'x',needsConfirm:false}))).error,'model-bad-kind');
eq('understand non-bool confirm rejected',readUnderstandJson(modelPayload(JSON.stringify({prayer:'fajr',kind:'done',needsConfirm:'yes'}))).error,'model-bad-confirm');
eq('understand non-json rejected',readUnderstandJson(modelPayload('تمام')).error,'model-not-json');

const mkU=({member={role:'child',groupId:'g1'},uidv='kid',und}={})=>createWorker({
  token:async()=>'t',
  connect:()=>({doc:(path)=>({get:async()=>path.includes('sheetSettings')
      ? {exists:true,data:()=>({sourceText:'معايير المشرف'})}
      : {exists:!!member,data:()=>member}})}),
  uid:async()=>uidv,
  understandFn:und||(async()=>({ok:true,decision:{prayer:'asr',kind:'done',needsConfirm:false},model:'gemini-3.5-flash-lite'}))
}).fetch;
const UPATH='/understandChildMessage';
const ucall=async(fetch,body)=>{
  const r=await fetch(new Request('https://w.example'+UPATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify(body)}),env);
  let j=null;try{j=await r.json()}catch{}
  return {status:r.status,result:j&&j.result};
};
let u1=await ucall(mkU(),{data:{groupId:'g1',text:'العصر'}});
eq('child understand ok',[u1.status,u1.result.ok,u1.result.decision.prayer],[200,true,'asr']);
u1=await ucall(mkU(),{data:{groupId:'g1',text:'العصر',childId:'c1'}});
eq('understand rejects extra fields',u1.status,400);
u1=await ucall(mkU({member:{role:'child',groupId:'g2'}}),{data:{groupId:'g1',text:'العصر'}});
eq('other group child 403',u1.status,403);
u1=await ucall(mkU({member:{role:'supervisor',groupIds:['g1']}}),{data:{groupId:'g1',text:'العصر'}});
eq('supervisor cannot use understand',u1.status,403);
u1=await ucall(mkU({und:async()=>({ok:false,error:'model-http-500'})}),{data:{groupId:'g1',text:'العصر'}});
eq('model failure surfaces',[u1.result.ok,u1.result.error],[false,'model-http-500']);

// ===== ملف المشرف (صورة/PDF) =====
const PNG='AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
eq('upload png ok',checkUpload({fileName:'a.png',mimeType:'image/png',dataBase64:PNG}).ok,true);
eq('upload exe rejected',checkUpload({fileName:'a.exe',mimeType:'',dataBase64:PNG}).error,'file-type-not-allowed');
eq('upload empty rejected',checkUpload({fileName:'a.png',mimeType:'image/png',dataBase64:''}).error,'file-empty');
eq('upload not base64 rejected',checkUpload({fileName:'a.png',mimeType:'image/png',dataBase64:'!!!'}).error,'file-not-base64');
eq('upload too large rejected',checkUpload({fileName:'a.pdf',mimeType:'application/pdf',dataBase64:'A'.repeat(6*1024*1024)}).error,'file-too-large');
eq('upload with link rejected',checkUpload({fileName:'a.pdf',mimeType:'application/pdf',dataBase64:Buffer.from('see https://x.com now').toString('base64')}).error,'file-has-link');
eq('upload email rejected',checkUpload({fileName:'a.pdf',mimeType:'application/pdf',dataBase64:Buffer.from('please mail me at a@b.com thanks').toString('base64')}).error,'file-has-link');
const fr=JSON.parse(buildFileRequest({mimeType:'image/png',dataBase64:PNG,key:'k'}).init.body);
eq('file request carries inline data',!!fr.contents[0].parts[0].inlineData,true);
eq('file request has no identity fields',/uid|childId|phone|group/.test(JSON.stringify(fr)),false);

const F_PATH='/sheetSettingsFromFile';
const mkF=({member={role:'supervisor',groupIds:['g1']},uidv='s1',file}={})=>createWorker({
  token:async()=>'t',
  connect:()=>({doc:()=>({get:async()=>({exists:!!member,data:()=>member})})}),
  uid:async()=>uidv,
  fileFn:file||(async()=>({ok:true,settings:JSON.parse(validModel),model:'gemini-3.5-flash-lite'}))
}).fetch;
const fcall=async(fetch,body)=>{
  const r=await fetch(new Request('https://w.example'+F_PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify(body)}),env);
  let j=null;try{j=await r.json()}catch{}
  return {status:r.status,result:j&&j.result};
};
const fbody={data:{groupId:'g1',fileName:'a.png',mimeType:'image/png',dataBase64:PNG}};
let f1=await fcall(mkF(),fbody);
eq('supervisor file ok',[f1.status,f1.result.ok,f1.result.settings.prayers.length],[200,true,5]);
f1=await fcall(mkF({member:{role:'child',groupId:'g1'}}),fbody);
eq('child file 403',f1.status,403);
f1=await fcall(mkF({member:{role:'supervisor',groupIds:['g2']}}),fbody);
eq('other group file 403',f1.status,403);
f1=await fcall(mkF(),{data:{...fbody.data,extra:1}});
eq('file extra field 400',f1.status,400);
f1=await fcall(mkF({file:async()=>({ok:false,error:'file-has-link'})}),fbody);
eq('file model failure surfaces',[f1.result.ok,f1.result.error],[false,'file-has-link']);

console.log('pass',pass,'fail',fail);
if(fail)process.exit(1);

/* ---- v256: تركيب رد المراقب على السيرفر ---- */
import {compose} from './monitor-reply.mjs';
{
  const c1=compose({mode:'confirm',prayer:'asr',name:'يوسف',dayNum:20261214,texts:['تقبل الله منك يا {name}']});
  if(!c1.ok||c1.text!=='تقبل الله منك يا يوسف') throw Error('confirm compose: '+JSON.stringify(c1));
  const c2=compose({mode:'confirm',prayer:'fajr',name:'يوسف',dayNum:0,texts:[]});
  if(!c2.ok||c2.text.indexOf('{name}')>=0) throw Error('default text: '+JSON.stringify(c2));
  // v259: المواعيد بقت محلية — الوركر بيقبل confirm بس، ومفيش وقت من العميل
  for(const bad of [{mode:'before',prayer:'asr',hm:'14:37',minutes:3},{mode:'after',prayer:'asr',hm:'14:37'},
                    {mode:'passed',prayer:'asr',hm:'14:37'},{mode:'plain',prayer:'asr',text:'نص'},
                    {mode:'confirm',prayer:'nope'},{mode:'confirm',prayer:'a/b'}]){
    if(compose(bad).ok) throw Error('must reject: '+JSON.stringify(bad));
  }
  console.log('monitor reply compose: ok');
}

/* ---- v257: مسار /monitorReply نفسه (مش compose بس) ---- */
{
  const writes=[]; const store={
    'members/u_kid':{role:'child',name:'يوسف',groupId:'g1',childId:'c1'},
    'groups/g1/children/c1':{name:'يوسف',uid:'u_kid'},
    'groups/g1':{name:'جروب',bless:{texts:['تقبل الله منك يا {name}']}},
  };
  // اليوم بيتحسب من ساعة القاهرة وقت التشغيل — التاريخ الثابت كان بيخلي الاختبار ينفع يوم واحد بس
  const dayNow=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  store['groups/g1/log/u_kid_'+dayNow+'_dhuhr']={prayer:'dhuhr'};
  const kids={docs:[{data:()=>({uid:'u_kid',name:'يوسف'})}]};
  const fakeConnect=()=>({
    doc:(path)=>({
      path,
      get:async()=>({exists:Object.prototype.hasOwnProperty.call(store,path),data:()=>store[path]}),
      set:async(data)=>{writes.push({path,data});store[path]=data}
    }),
    runTransaction:async(fn)=>{
      const tx={get:async(ref)=>({exists:Object.prototype.hasOwnProperty.call(store,ref.path),data:()=>store[ref.path]}),
                set:(ref,data)=>{writes.push({path:ref.path,data});store[ref.path]=data}};
      return fn(tx);
    }
  });
  const env={FIRESTORE_PROJECT:'demo-proj',FIREBASE_WEB_KEY:'k',ENABLE_SHEET_SETTINGS:'true',CLIENT_ORIGINS:'https://app.example'};
  const w=createWorker({uid:async()=>'u_kid',token:async()=>'tok',connect:fakeConnect});
  const call=async(body)=>{
    const req=new Request('https://w.example/monitorReply',{method:'POST',headers:{'Origin':'https://app.example','Content-Type':'application/json'},body:JSON.stringify({data:body})});
    const res=await w.fetch(req,env); const j=await res.json().catch(()=>({})); return {status:res.status,result:j.result};
  };
  const cairoHM=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
  const cairoDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  // وقت ماضي دايمًا: بنحسبه من ساعة القاهرة وقت التشغيل (دقيقتين قبل دلوقتي، وبأقل حد 00:00).
  // التاريخ الثابت كان بيخلي الاختبار ينفع في ساعة واحدة بس من اليوم.
  const _nowMin = Number(cairoHM.slice(0,2))*60 + Number(cairoHM.slice(3,5));
  const _pastMin = _nowMin >= 5 ? _nowMin - 2 : 0;
  const _hm = (m) => String(Math.floor(m/60)).padStart(2,'0') + ':' + String(m%60).padStart(2,'0');
  const FEED_TIME=_hm(_pastMin);
  let feedUp=true;
  globalThis.fetch=async()=>{ if(!feedUp) throw new Error('feed-down'); return {ok:true,json:async()=>({days:{[cairoDay]:{fajr:'05:06',dhuhr:FEED_TIME,asr:'14:37',maghrib:'16:55',isha:'18:18'}}})} };
  const ok=await call({groupId:'g1',mode:'confirm',prayer:'dhuhr'});
  if(ok.status!==200||!ok.result||!ok.result.ok) throw Error('monitorReply confirm failed: '+JSON.stringify(ok));
  if(ok.result.text!=='تقبل الله منك يا يوسف') throw Error('text: '+ok.result.text);
  const chatWrites=writes.filter(w=>w.path.indexOf('/chat/')>0);
  const limWrites=writes.filter(w=>w.path.indexOf('/monitorReplyLimit/')>0);
  if(chatWrites.length!==1||limWrites.length!==1) throw Error('expected chat + limit write, got '+JSON.stringify(writes.map(w=>w.path)));
  const row=chatWrites[0];
  if(limWrites[0].data.n!==1) throw Error('limit counter: '+JSON.stringify(limWrites[0].data));
  if(row.path.indexOf('groups/g1/chat/bless_u_kid_')!==0) throw Error('path: '+row.path);
  if(row.data.uid!=='app'||row.data.bot!==true||row.data.via!=='worker'||row.data.child!=='u_kid') throw Error('row fields: '+JSON.stringify(row.data));
  const noLog=await call({groupId:'g1',mode:'confirm',prayer:'asr'});
  if(noLog.status!==409||chatWrites.length!==1) throw Error('must refuse without a prayer log: '+JSON.stringify(noLog));
  const badMode=await call({groupId:'g1',mode:'plain',prayer:'dhuhr',text:'نص من عندي'});
  if(badMode.status!==400||chatWrites.length!==1) throw Error('must refuse plain text: '+JSON.stringify(badMode));
  // صلاة مش من الخمس، أو مسار متداخل — لازم تترفض قبل أي كتابة
  const badPrayer=await call({groupId:'g1',mode:'adhan',prayer:'nope',at:FEED_TIME});
  if(badPrayer.status!==400||chatWrites.length!==1) throw Error('must refuse bad prayer: '+JSON.stringify(badPrayer));
  const slash=await call({groupId:'g1',mode:'adhan',prayer:'a/b',at:FEED_TIME});
  if(slash.status!==400||chatWrites.length!==1) throw Error('must refuse path prayer: '+JSON.stringify(slash));
  const adhanOk=await call({groupId:'g1',mode:'adhan',prayer:'dhuhr',at:FEED_TIME});
  if(adhanOk.status!==200||!adhanOk.result.ok) throw Error('adhan failed: '+JSON.stringify(adhanOk));
  const adhanRow=writes.filter(w=>w.path.indexOf('/chat/adhan_')>0).pop();
  if(adhanRow.path.indexOf('groups/g1/chat/adhan_dhuhr_')!==0) throw Error('adhan path: '+adhanRow.path);
  if(adhanRow.data.kind!=='adhan'||adhanRow.data.name!=='صلاتي حياتي') throw Error('adhan fields: '+JSON.stringify(adhanRow.data));
  if(adhanRow.data.time!==FEED_TIME) throw Error('adhan time must match the official feed: '+adhanRow.data.time);
  // وقت مخالف للجدول لكنه ماضي: دقيقة قبل FEED_TIME (بنخطيه لو إحنا في أول دقيقة في اليوم)
  if (_pastMin > 0){
    const mismatch=await call({groupId:'g1',mode:'adhan',prayer:'asr',at:_hm(_pastMin-1)});
    if(mismatch.status!==409) throw Error('must refuse a time that does not match the feed: '+JSON.stringify(mismatch));
  }
  feedUp=false;
  clearFeedCache();
  const fallbackOk=await call({groupId:'g1',mode:'adhan',prayer:'asr',at:cairoHM});
  if(fallbackOk.status!==200) throw Error('fallback must accept the current time: '+JSON.stringify(fallbackOk));
  const farTime=await call({groupId:'g1',mode:'adhan',prayer:'isha',at:'03:00'});
  if(farTime.status!==400) throw Error('fallback must refuse a far time: '+JSON.stringify(farTime));
  // صلاة لسه ما جاش وقتها: at بعد ساعة القاهرة الحالية → 400
  const fh=cairoHM.split(':').map(Number); const ft=(fh[0]*60+fh[1]+60)%1440;
  const futureHM=String(Math.floor(ft/60)).padStart(2,'0')+':'+String(ft%60).padStart(2,'0');
  const future=await call({groupId:'g1',mode:'adhan',prayer:'maghrib',at:futureHM});
  if(future.status!==400) throw Error('must refuse a future prayer time: '+JSON.stringify(future));
  feedUp=true;
  const clientShape=await call({groupId:'g1',mode:'confirm',prayer:'dhuhr',dayNum:20261214,hm:'12:00',minutes:3,text:'x'});
  if(clientShape.status!==200||!clientShape.result.ok) throw Error('client-shaped body must pass: '+JSON.stringify(clientShape));
  await call({groupId:'g1',mode:'confirm',prayer:'dhuhr'});
  await call({groupId:'g1',mode:'confirm',prayer:'dhuhr'});
  const fourth=await call({groupId:'g1',mode:'confirm',prayer:'dhuhr'});
  if(fourth.status!==429) throw Error('rate limit must kick in after 3: '+JSON.stringify(fourth));
  console.log('monitor reply route: ok');
}
