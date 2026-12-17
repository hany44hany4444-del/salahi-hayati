// اختبارات مسار /monitorChatReply: مين بيطلب، ومين بيتكتب باسمه، والحدود.
import {createWorker} from './worker.mjs';
import {checkFile,buildRequest,readReply,SYSTEM} from './monitor-chat.mjs';
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,300))};
const eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});

// ---- وحدة التركيب ----
eq('file type rejected',checkFile({mimeType:'text/plain',dataBase64:'AAAA'}).error,'file-type-not-allowed');
eq('file too large',checkFile({mimeType:'application/pdf',dataBase64:'A'.repeat(1300000)}).error,'file-too-large');
eq('file pdf ok',checkFile({mimeType:'application/pdf',dataBase64:'QUJDRA=='}).ok,true);
const req=buildRequest({facts:'اليوم 2026-12-15',history:[{role:'manager',text:'مرحبا'}],text:'اقتراح',file:null,key:'k'});
ok('system prompt present',req.body.contents[0].parts[0].text.includes('المراقب'));
ok('facts included',req.body.contents[0].parts[0].text.includes('2026-12-15'));
ok('history included',req.body.contents[0].parts[0].text.includes('مرحبا'));
ok('key in header not body',req.headers['x-goog-api-key']==='k' && !JSON.stringify(req.body).includes('"k"'));
eq('reply parsed',readReply({candidates:[{content:{parts:[{text:' تمام '}]}}]}),'تمام');

// ---- المسار ----
const mkStore=(seed={})=>{
  const m=new Map(Object.entries(seed));
  const doc=path=>({
    path,
    get:async()=>({exists:m.has(path),data:()=>m.get(path)}),
    set:async v=>{m.set(path,v)}
  });
  const col=path=>({
    orderBy(){return this},limit(){return this},
    get:async()=>{const rows=[];for(const [k,v] of m)if(k.startsWith(path+'/'))rows.push({id:k.slice(path.length+1),data:()=>v});
      return {forEach:f=>rows.forEach(f),size:rows.length}}
  });
  const runTransaction=async fn=>fn({get:async r=>(r&&r.get)?r.get():doc(typeof r==='string'?r:r.path).get(),set:(r,v)=>doc(typeof r==='string'?r:r.path).set(v)});
  return {m,db:{doc,collection:col,runTransaction}};
};
const env={ENABLE_SHEET_SETTINGS:'true',FIRESTORE_PROJECT:'p',FIREBASE_WEB_KEY:'k',GEMINI_API_KEY:'g',CLIENT_ORIGINS:'https://localhost'};
const PATH='/monitorChatReply';
const call=async(fetch,body,origin='https://localhost')=>{
  const r=await fetch(new Request('https://w.example'+PATH,{method:'POST',headers:origin?{Origin:origin,'content-type':'application/json'}:{'content-type':'application/json'},body:JSON.stringify(body)}),env);
  let j=null;try{j=await r.json()}catch{}
  return {status:r.status,result:j&&j.result};
};
const seedRow=(store,id,row)=>store.m.set('monitorChat/'+id,row);
const mk=(store,{role='manager',uidv='m1',chat}={})=>createWorker({
  token:async()=>'t', connect:()=>store.db, uid:async()=>uidv,
  chatFn:chat||(async()=>({ok:true,text:'رد المراقب',model:'gemini-3.5-flash-lite'}))
}).fetch;

let store=mkStore({'members/m1':{role:'manager'}});
seedRow(store,'msg1',{uid:'m1',role:'manager',kind:'text',text:'اقتراح جديد'});
let out=await call(mk(store),{data:{messageId:'msg1'}});
eq('manager ok',[out.status,out.result.ok,out.result.text],[200,true,'رد المراقب']);
const written=[...store.m.entries()].filter(([k])=>k.startsWith('monitorChat/mon_'));
eq('one monitor row written',written.length,1);
const row=written[0][1];
eq('row identity',[row.uid,row.role,row.bot,row.verified,row.source],[ 'monitor','monitor',true,true,'worker']);
eq('row name fixed','المراقب',row.name);
eq('row replyTo',row.replyTo,'msg1');

// صلاحيات
store=mkStore({'members/s1':{role:'supervisor'},'members/c1':{role:'child'},'members/m1':{role:'manager'}});
seedRow(store,'msg1',{uid:'s1',role:'supervisor',kind:'text',text:'x'});
eq('supervisor 403',(await call(mk(store,{role:'supervisor',uidv:'s1'}),{data:{messageId:'msg1'}})).status,403);
eq('child 403',(await call(mk(store,{role:'child',uidv:'c1'}),{data:{messageId:'msg1'}})).status,403);
eq('no token 401',(await call(mk(store,{uidv:null}),{data:{messageId:'msg1'}})).status,401);
eq('bad id 400',(await call(mk(store),{data:{messageId:'../../x'}})).status,400);
eq('missing message 404',(await call(mk(store),{data:{messageId:'nope'}})).status,404);

// رسالة حد تاني أو صف مراقب
store=mkStore({'members/m1':{role:'manager'},'members/m2':{role:'manager'}});
seedRow(store,'other',{uid:'m2',role:'manager',kind:'text',text:'x'});
eq('other manager message 403',(await call(mk(store),{data:{messageId:'other'}})).status,403);
seedRow(store,'mon',{uid:'monitor',role:'monitor',bot:true,kind:'text',text:'رد'});
eq('monitor row 403',(await call(mk(store),{data:{messageId:'mon'}})).status,403);

// الحد: ٣ ردود على الرسالة
store=mkStore({'members/m1':{role:'manager'}});
seedRow(store,'msg1',{uid:'m1',role:'manager',kind:'text',text:'اقتراح'});
for(let i=0;i<3;i++) eq('reply '+(i+1)+' ok',(await call(mk(store),{data:{messageId:'msg1'}})).status,200);
eq('4th reply rate-limited',(await call(mk(store),{data:{messageId:'msg1'}})).status,429);

// الملف بيتقرا وبيتحط في السياق
store=mkStore({'members/m1':{role:'manager'}});
seedRow(store,'f1',{uid:'m1',role:'manager',kind:'file',text:'اقرا الملف',media:'data:application/pdf;base64,QUJDRA=='});
let seenFile=null, seenFacts='';
await call(mk(store,{chat:async(a)=>{seenFile=a.file;seenFacts=a.facts;return {ok:true,text:'تمام'}}}),{data:{messageId:'f1'}});
eq('file passed to model',[seenFile&&seenFile.mimeType,seenFile&&seenFile.dataBase64],['application/pdf','QUJDRA==']);
ok('facts has day/time',/اليوم \d{4}-\d{2}-\d{2}/.test(seenFacts) && /الساعة دلوقتي \d{2}:\d{2}/.test(seenFacts));

// فشل الموديل: مفيش صف
store=mkStore({'members/m1':{role:'manager'}});
seedRow(store,'x1',{uid:'m1',role:'manager',kind:'text',text:'x'});
out=await call(mk(store,{chat:async()=>({ok:false,error:'model-failed'})}),{data:{messageId:'x1'}});
eq('model failure 502',out.status,502);
eq('no row on failure',[...store.m.keys()].filter(k=>k.startsWith('monitorChat/mon_')).length,0);

// مفيش نص من العميل بيوصل لصف المراقب
store=mkStore({'members/m1':{role:'manager'}});
seedRow(store,'t1',{uid:'m1',role:'manager',kind:'text',text:'نص المدير'});
await call(mk(store,{chat:async()=>({ok:true,text:'نص الموديل'})}),{data:{messageId:'t1'}});
const r2=[...store.m.entries()].find(([k])=>k.startsWith('monitorChat/mon_'))[1];
eq('text comes from model only','نص الموديل',r2.text);
console.log(`monitor chat worker: ${pass} passed, ${fail} failed`);
if(fail)process.exitCode=1;
