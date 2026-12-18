// اختبارات مسار /monitorChatReply: مين بيطلب، ومين بيتكتب باسمه، والحدود.
import {createWorker} from './worker.mjs';
import {checkFile,buildRequest,readReply,SYSTEM,MODEL,fileTalkGuard,FILE_SAFE} from './monitor-chat.mjs';
import {compose} from './monitor-reply.mjs';
import {renderAudit,renderNames} from './monitor-data.mjs';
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
    orderBy(){return this},limit(){return this},select(){return this},where(){return this},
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

// مفيش مجموعات + سؤال بيانات = رد صادق من غير ما ينادي الموديل
store=mkStore({'members/m1':{role:'manager'}});
seedRow(store,'g0',{uid:'m1',role:'manager',kind:'text',text:'كم جروب عندي'});
let called0=0;
out=await call(mk(store,{chat:async()=>{called0++;return {ok:true,text:'x'}}}),{data:{messageId:'g0'}});
ok('no groups -> honest reply and no model call',called0===0 && /مفيش مجموعات مرتبطة بحسابك/.test(String(out.result&&out.result.text)));

// ---- القواعد: تعليم المراقب (v266) ----
const envW={...env,ENABLE_MONITOR_WRITE:'true',ENABLE_CHILD_REPLY:'true'};
const callW=async(fetch,body)=>{
  const r=await fetch(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify(body)}),envW);
  let j=null;try{j=await r.json()}catch{}
  return {status:r.status,result:j&&j.result};
};
const mkRuleStore=()=>mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب ١١ سنة'}});
let rs=mkRuleStore();
seedRow(rs,'r1',{uid:'m1',role:'manager',kind:'text',text:'لو الطالب قال تعبت، رد بـ ربنا يشفيك'});
let ro=await callW(mk(rs,{chat:async()=>({ok:true,text:'الموديل اشتغل'})}),{data:{messageId:'r1'}});
ok('rule proposal asks to confirm',/أأكد/.test(String(ro.result&&ro.result.text)),ro.result);
ok('rule proposal shows trigger and reply',/تعبت/.test(ro.result.text)&&/ربنا يشفيك/.test(ro.result.text));
ok('rule proposal names the group',/جروب ١١ سنة/.test(ro.result.text));
const pend=rs.m.get('monitorPendingRule/m1');
ok('pending rule stored',!!pend&&pend.action==='save');
eq('pending rule group',pend&&pend.gid,'g1');

seedRow(rs,'r2',{uid:'m1',role:'manager',kind:'text',text:'أيوه'});
ro=await callW(mk(rs,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'r2'}});
const savedKey=[...rs.m.keys()].find(k=>k.startsWith('groups/g1/rules/'));
ok('rule saved only after confirmation',!!savedKey,savedKey);
const savedRule=savedKey?rs.m.get(savedKey):null;
eq('saved trigger',savedRule&&savedRule.trigger,'تعبت');
eq('saved reply',savedRule&&savedRule.reply,'ربنا يشفيك');
eq('saved active',savedRule&&savedRule.active,true);
ok('confirmation reply states the rule',/هرد/.test(String(ro.result&&ro.result.text)));

seedRow(rs,'r3',{uid:'m1',role:'manager',kind:'text',text:'قواعدي'});
ro=await callW(mk(rs,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'r3'}});
ok('list shows the saved rule',/تعبت/.test(String(ro.result&&ro.result.text)));

seedRow(rs,'r4',{uid:'m1',role:'manager',kind:'text',text:'امسح قاعدة تعبت'});
ro=await callW(mk(rs,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'r4'}});
ok('delete asks to confirm',/هحذف/.test(String(ro.result&&ro.result.text)));
seedRow(rs,'r5',{uid:'m1',role:'manager',kind:'text',text:'أكد'});
ro=await callW(mk(rs,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'r5'}});
const delRule=rs.m.get(savedKey);
eq('deleted rule is deactivated',delRule&&delRule.active,false);
ok('delete confirmation states it',/اتحذفت/.test(String(ro.result&&ro.result.text)));

// حارس: قاعدة فيها رقم تواصل مرفوضة قبل الحفظ
const rs2=mkRuleStore();
seedRow(rs2,'q1',{uid:'m1',role:'manager',kind:'text',text:'لو الطالب قال تعبت، رد بـ كلمني 01012345678'});
ro=await callW(mk(rs2,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'q1'}});
ok('phone in rule refused',/ممنوع/.test(String(ro.result&&ro.result.text)));
ok('no pending rule written for refused text',!rs2.m.get('monitorPendingRule/m1'));

// ---- رد المراقب على رسالة طفل: قواعد محفوظة بس، من غير موديل (v267) ----
const callC=async(fetch,body)=>{
  const r=await fetch(new Request('https://w.example/childReply',{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify(body)}),envW);
  let j=null;try{j=await r.json()}catch{}
  return {status:r.status,result:j&&j.result};
};
const mkChildStore=(extra={})=>mkStore(Object.assign({
  'members/c1':{role:'child',groupId:'g1'},
  'members/m1':{role:'manager',groupIds:['g1']},
  'groups/g1':{name:'جروب ١١ سنة'},
  'groups/g1/rules/r1':{trigger:'تعبت',reply:'ربنا يشفيك',active:true},
  'groups/g1/chat/msgA':{uid:'c1',kind:'text',ts:Date.now(),text:'انا تعبت اوي النهاردة'}
},extra));
let cs=mkChildStore();
let co=await callC(mk(cs,{uidv:'c1'}),{data:{groupId:'g1',messageId:'msgA'}});
eq('child reply ok',[co.status,co.result&&co.result.ok],[200,true]);
eq('child reply text is the manager rule',co.result&&co.result.text,'ربنا يشفيك');
const childWrites=[...cs.m.entries()].filter(([k,v])=>k.startsWith('groups/g1/chat/chr_'));
eq('one reply written',childWrites.length,1);
eq('reply points at the child message',childWrites[0][1].replyTo,'msgA');
eq('reply is a bot row',[childWrites[0][1].bot,childWrites[0][1].uid],[true,'app']);
ok('no model call for child reply',childWrites[0][1].source==='rule');

// مفيش قاعدة مطابقة = سكوت
cs=mkChildStore({'groups/g1/chat/msgB':{uid:'c1',kind:'text',ts:Date.now(),text:'الحمد لله'}});
co=await callC(mk(cs,{uidv:'c1'}),{data:{groupId:'g1',messageId:'msgB'}});
eq('no rule means silence',[co.status,co.result&&co.result.skipped],[200,'no-rule']);
eq('nothing written when no rule',[...cs.m.keys()].filter(k=>k.startsWith('groups/g1/chat/chr_')).length,0);

// مش طفل = مرفوض
cs=mkChildStore();
co=await callC(mk(cs,{uidv:'m1'}),{data:{groupId:'g1',messageId:'msgA'}});
eq('adult cannot use the child path',co.status,403);

// مجموعة تانية = مرفوض
cs=mkChildStore({'members/c2':{role:'child',groupId:'g2'}});
co=await callC(mk(cs,{uidv:'c2'}),{data:{groupId:'g1',messageId:'msgA'}});
eq('other group refused',co.status,403);

// رسالة مش بتاعته = مرفوض
cs=mkChildStore({'groups/g1/chat/msgC':{uid:'someoneelse',kind:'text',ts:Date.now(),text:'انا تعبت'}});
co=await callC(mk(cs,{uidv:'c1'}),{data:{groupId:'g1',messageId:'msgC'}});
eq('message must be his own',co.status,403);

// قاعدة فيها رقم تواصل ما بتتبعتش للطفل
cs=mkChildStore({'groups/g1/rules/r1':{trigger:'تعبت',reply:'كلمني 01012345678',active:true}});
co=await callC(mk(cs,{uidv:'c1'}),{data:{groupId:'g1',messageId:'msgA'}});
eq('unsafe rule never reaches the child',[co.status,co.result&&co.result.skipped],[200,'rule-refused']);
eq('nothing written for unsafe rule',[...cs.m.keys()].filter(k=>k.startsWith('groups/g1/chat/chr_')).length,0);

// ---- طلب ملف (v268): الملف بيتعمل من السجلات، والرفض بيتصلّح ----
const mkExpStore=()=>mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب ١١ سنة'},
  'groups/g1/children/c1':{name:'أحمد',uid:'u1'},
  'groups/g1/people/p1':{name:'هاني',role:'supervisor'},
  'groups/g1/log/r1':{date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'05:20',status:'ontime'}});
let es=mkExpStore();
seedRow(es,'e1',{uid:'m1',role:'manager',kind:'text',text:'عاوز السجل في ملف بي دي اف'});
let eo=await callW(mk(es,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'e1',ver:'269'}});
ok('export request answers with a file payload',!!(eo.result&&eo.result.export),eo.result&&eo.result.text);
const ex=eo.result&&eo.result.export;
eq('export day',ex&&ex.from,new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date()));
eq('export has the real group name',ex&&ex.groups[0].name,'جروب ١١ سنة');
eq('export counts supervisors',ex&&ex.groups[0].counts.supervisors,1);
eq('export carries the child row',ex&&ex.groups[0].kids[0].name,'أحمد');
eq('export total rows',ex&&ex.totals.rows,1);
eq('export never claims a file before it exists',String((eo.result&&eo.result.text)||''),'');
ok('no monitor row written for a bare export',![...es.m.keys()].some(function(k){return /^monitorChat\/mon_/.test(k)}));

// الرفض بيتصلّح: الحقائق موجودة والموديل قال «البيانات دي مش عندي»
const rs3=mkExpStore();
seedRow(rs3,'r9',{uid:'m1',role:'manager',kind:'text',text:'مين سجل النهاردة'});
let ro9=await callW(mk(rs3,{chat:async()=>({ok:true,text:'البيانات دي مش عندي'})}),{data:{messageId:'r9'}});
ok('refusal replaced with the real report',!/البيانات دي مش عندي/.test(String(ro9.result&&ro9.result.text)),ro9.result&&ro9.result.text);
ok('report names the group',/جروب ١١ سنة/.test(String(ro9.result&&ro9.result.text)));

// ---- فويس من غير تفريغ: الحقيقة بدل سؤال فاضي ----
const vs=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'}});
seedRow(vs,'v1',{uid:'m1',role:'manager',kind:'voice',text:'',media:'data:audio/webm;base64,AAA'});
let vo=await callW(mk(vs,{chat:async()=>({ok:true,text:'رد الموديل'})}),{data:{messageId:'v1'}});
ok('voice without transcript gets an honest line',/مش قادر أفرّغه/.test(String(vo.result&&vo.result.text)),vo.result&&vo.result.text);
eq('no model call for an empty voice',String(vo.result&&vo.result.text).indexOf('رد الموديل'),-1);

// ---- رد صوتي (v268) ----
const mkVoice=(tts)=>({
  ...{},
});
const vs2=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'},'monitorVoicePref/m1':{on:true}});
seedRow(vs2,'vv1',{uid:'m1',role:'manager',kind:'text',text:'رد عليا بصوت'});
const w1=createWorker({token:async()=>'t',connect:()=>vs2.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'عندك ٣ مجموعات',model:'m'}),
  ttsFn:async()=>({ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:3})}).fetch;
let vo1=await w1(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv1'}})}),envW);
ok('voice reply written',[...vs2.m.entries()].some(([k,v])=>k.startsWith('monitorChat/mon_')&&v.kind==='voice'&&/^data:audio\/wav/.test(v.media||'')));
ok('voice reply keeps the text',[...vs2.m.entries()].some(([k,v])=>v.kind==='voice'&&/عندك ٣ مجموعات/.test(v.text||'')));
ok('text reply still written',[...vs2.m.entries()].some(([k,v])=>v.kind==='text'&&/عندك ٣ مجموعات/.test(v.text||'')));

// فشل الصوت: النص بس، من غير رسالة صوتية فاضية
const vs3=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'},'monitorVoicePref/m1':{on:true}});
seedRow(vs3,'vv2',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي'});
const w2=createWorker({token:async()=>'t',connect:()=>vs3.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'رد نصي',model:'m'}),
  ttsFn:async()=>({ok:false,error:'http-429'})}).fetch;
await w2(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv2'}})}),envW);
ok('failed tts writes no voice row',![...vs3.m.entries()].some(([k,v])=>v.kind==='voice'));
ok('failed tts still leaves the text',[...vs3.m.entries()].some(([k,v])=>v.kind==='text'&&/رد نصي/.test(v.text||'')));

// طلب الصوت بيتخزن كتفضيل
const vs4=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'}});
seedRow(vs4,'vv3',{uid:'m1',role:'manager',kind:'text',text:'من دلوقتي رد عليا بصوت'});
const w3=createWorker({token:async()=>'t',connect:()=>vs4.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'تمام',model:'m'}),ttsFn:async()=>({ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2})}).fetch;
await w3(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv3'}})}),envW);
// الطلب الصريح للصوت بيرد صوت + نص، ومفيش تفضيل دايم يتخزن
ok('explicit voice ask gets a voice row',[...vs4.m.entries()].filter(([k])=>k.startsWith('monitorChat/mon_')).some(([k,v])=>v.kind==='voice'), [...vs4.m.keys()]);
ok('voice ask also keeps the text',[...vs4.m.entries()].some(([k,v])=>v.kind==='text'));
eq('no sticky voice pref',(vs4.m.get('monitorVoicePref/m1')||{}).on,undefined);
// رسالة فويس من غير طلب صوت = رد نصي بس
const vsV=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'}});
seedRow(vsV,'vv5',{uid:'m1',role:'manager',kind:'voice',text:'سجل صلاة الفجر النهاردة',media:'data:audio/wav;base64,QUJD',dur:3});
const wV=createWorker({token:async()=>'t',connect:()=>vsV.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'تم',model:'m'}),ttsFn:async()=>({ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2})}).fetch;
await wV(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv5'}})}),envW);
ok('voice message without a voice ask gets text only',![...vsV.m.entries()].filter(([k])=>k.startsWith('monitorChat/mon_')).some(([k,v])=>v.kind==='voice'), [...vsV.m.keys()]);

// ---- v269: النص بيتكتب قبل الصوت، واللي بيروح لجوجل بالعلامات ----
const vs5=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب',kids:[]},'monitorVoicePref/m1':{on:true}});
seedRow(vs5,'vv4',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي'});
let sawTextFirst=false, sentToTts='';
const w4=createWorker({token:async()=>'t',connect:()=>vs5.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'أحمد سجل 2/5',model:'m'}),
  ttsFn:async({text})=>{ sentToTts=text;
    sawTextFirst=[...vs5.m.entries()].some(([k,v])=>v.kind==='text'&&/أحمد سجل/.test(v.text||''));
    return {ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2} } }).fetch;
await w4(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv4'}})}),envW);
ok('text row exists before tts is called',sawTextFirst);
ok('voice row after text',[...vs5.m.entries()].some(([k,v])=>v.kind==='voice'));
ok('tts got the reply text',/أحمد سجل/.test(sentToTts));

// السقف اليومي: بعد ما يخلص، مفيش صوت ورسالة واحدة بتقول ليه
const vs6=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'},'monitorVoicePref/m1':{on:true}});
const cairoDay=(()=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const g=t=>p.find(x=>x.type===t).value;return g('year')+'-'+g('month')+'-'+g('day')})();
const qk='monitorVoiceQuota/m1_'+cairoDay;
vs6.m.set(qk,{n:20,told:false});
seedRow(vs6,'vv5',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي'});
let ttsCalled=false;
const w5=createWorker({token:async()=>'t',connect:()=>vs6.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'رد',model:'m'}),
  ttsFn:async()=>{ ttsCalled=true; return {ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2} } }).fetch;
await w5(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv5'}})}),envW);
ok('no tts when cap is used up',!ttsCalled);
ok('one plain message about the cap',[...vs6.m.entries()].some(([k,v])=>v.kind==='text'&&/مش متاح النهاردة/.test(v.text||'')));
// رسالة تانية والسقف خلص: مفيش رسالة تنبيه تانية
seedRow(vs6,'vv6',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي تاني'});
await w5(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv6'}})}),envW);
eq('cap notice only once',[...vs6.m.entries()].filter(([k,v])=>v.kind==='text'&&/مش متاح النهاردة/.test(v.text||'')).length,1);

// فشل الصوت ما بيحرقش السقف
const vs7=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'},'monitorVoicePref/m1':{on:true}});
seedRow(vs7,'vv7',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي'});
const w6=createWorker({token:async()=>'t',connect:()=>vs7.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'رد',model:'m'}),ttsFn:async()=>({ok:false,error:'http-429'})}).fetch;
await w6(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv7'}})}),envW);
const q7=vs7.m.get('monitorVoiceQuota/m1_'+cairoDay)||{};
eq('failed tts refunds the quota',Number(q7.n||0),0);

// ---- v269: الاسم الحقيقي ما بيروحش لجوجل في مسار الصوت ----
const vs8=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب ١١ سنة'},
  'groups/g1/children/c1':{name:'أحمد',uid:'u1'},
  'groups/g1/log/r1':{date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'05:20',status:'ontime'},
  'monitorVoicePref/m1':{on:true}});
seedRow(vs8,'vv8',{uid:'m1',role:'manager',kind:'text',text:'مين صلى النهاردة؟ رد صوتي'});
let ttsIn='';
const w8=createWorker({token:async()=>'t',connect:()=>vs8.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'#1 صلى الفجر في الوقت',model:'m'}),
  ttsFn:async({text})=>{ ttsIn=text; return {ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2} } }).fetch;
await w8(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv8'}})}),envW);
ok('tts text has no real child name',ttsIn.indexOf('أحمد')<0,ttsIn);
ok('tts text keeps the label',/#1/.test(ttsIn),ttsIn);
ok('bubble text has the real name',[...vs8.m.entries()].some(([k,v])=>v.kind==='voice'&&/أحمد/.test(v.text||'')));

// ---- v269: خطأ عابر في السقف مش معناه «خلص السقف» ----
const vs9=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'},'monitorVoicePref/m1':{on:true}});
vs9.db.runTransaction=async()=>{ throw new Error('network') };
seedRow(vs9,'vv9',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي'});
const w9=createWorker({token:async()=>'t',connect:()=>vs9.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'رد',model:'m'}),ttsFn:async()=>({ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2})}).fetch;
await w9(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv9'}})}),envW);
ok('transient quota error writes no "not available" notice',![...vs9.m.entries()].some(([k,v])=>v.kind==='text'&&/مش متاح النهاردة/.test(v.text||'')));
const rows9=[...vs9.m.entries()].filter(([k,v])=>v.kind==='text').map(([k,v])=>v.text);
ok('transient quota error leaves the text reply',rows9.some(x=>String(x).includes('رد')),JSON.stringify(rows9).slice(0,120));

// ---- v269: مسار التقرير الجاهز بيتقنّع كمان ----
const vs10=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب ١١ سنة'},
  'groups/g1/children/c1':{name:'أحمد',uid:'u1'},
  'groups/g1/log/r1':{date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'05:20',status:'ontime'},
  'monitorVoicePref/m1':{on:true}});
seedRow(vs10,'vv10',{uid:'m1',role:'manager',kind:'text',text:'مين صلى؟ رد صوتي'});
let ttsIn10='';
const w10=createWorker({token:async()=>'t',connect:()=>vs10.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'البيانات دي مش عندي',model:'m'}),
  ttsFn:async({text})=>{ ttsIn10=text; return {ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2} } }).fetch;
await w10(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv10'}})}),envW);
ok('report path tts has no real child name',ttsIn10.length>0 && ttsIn10.indexOf('أحمد')<0,ttsIn10.slice(0,120));

// ---- v269: النسخ القديمة (v268) لسه بتاخد رد نصي زي الأول ----
const es2=mkExpStore();
seedRow(es2,'e2',{uid:'m1',role:'manager',kind:'text',text:'عاوز السجل في ملف بي دي اف'});
const eo2=await callW(mk(es2,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'e2'}});
ok('old client gets a text reply',!!(eo2.result&&String(eo2.result.text||'').length>3),JSON.stringify(eo2.result&&eo2.result.text).slice(0,80));
ok('old client text carries the real numbers',/1 مجموعة/.test(String((eo2.result||{}).text||'')),String((eo2.result||{}).text||'').slice(0,60));
ok('old client never gets the false "I prepared a file" claim',!/جهزتلك/.test(String((eo2.result||{}).text||'')));
ok('old client still gets the export payload',!!(eo2.result&&eo2.result.export));
ok('old client gets a room row it can render',[...es2.m.keys()].some(k=>/^monitorChat\/mon_/.test(k))&&String((eo2.result||{}).id||'').length>3);
const es3=mkExpStore();
seedRow(es3,'e3',{uid:'m1',role:'manager',kind:'text',text:'عاوز السجل في ملف'});
const eo3=await callW(mk(es3,{chat:async()=>({ok:true,text:'x'})}),{data:{messageId:'e3',ver:'268'}});
ok('explicit v268 also gets text',String((eo3.result||{}).text||'').length>3);

// ---- v269: الصوت بيتم في الخلفية، والرد بيرجع قبل ما يخلص ----
const vs11=mkStore({'members/m1':{role:'manager',groupIds:['g1']},'groups/g1':{name:'جروب'},'monitorVoicePref/m1':{on:true}});
seedRow(vs11,'vv11',{uid:'m1',role:'manager',kind:'text',text:'رد صوتي'});
let voiceDone=false;
const w11=createWorker({token:async()=>'t',connect:()=>vs11.db,uid:async()=>'m1',
  chatFn:async()=>({ok:true,text:'رد',model:'m'}),
  ttsFn:async()=>{ await new Promise(r=>setTimeout(r,150)); voiceDone=true; return {ok:true,dataUrl:'data:audio/wav;base64,QUJD',sec:2} } }).fetch;
const pending=[];
const ctx11={waitUntil:p=>{pending.push(p)}};
const t0=Date.now();
const res11=await w11(new Request('https://w.example'+PATH,{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'vv11'}})}),envW,ctx11);
const ms=Date.now()-t0;
ok('response returns without waiting for the voice',ms<120&&pending.length===1,'ms='+ms+' pending='+pending.length);
await Promise.all(pending);
ok('voice ran in the background',voiceDone&&[...vs11.m.entries()].some(([k,v])=>v.kind==='voice'));

// ---- الموديل وحارس كلام الملفات (v272) ----
eq('room model is the stable free one',MODEL,'gemini-3.5-flash-lite');
eq('invented file talk replaced',fileTalkGuard('هات سجل اليوم في ملف','الملف بيخرج لوحده من التطبيق، راجع واجهة الإدارة عندك عشان تحمله.'),FILE_SAFE);
eq('normal talk untouched',fileTalkGuard('عامل ايه يا مراقب','الحمد لله كله تمام.'),'الحمد لله كله تمام.');
eq('file word absent means no guard',fileTalkGuard('عامل ايه','الملف جاهز عندك'),'الملف جاهز عندك');
eq('honest file line kept',fileTalkGuard('عايز ملف','مفيش ملف جاهز دلوقتي.'),'مفيش ملف جاهز دلوقتي.');

// ---- أسئلة الأسماء بتترد من السجل، مش من الموديل (v273) ----
let chatCallsNames=0;
store=mkStore({'members/m1':{role:'manager',groupIds:['g1']},
  'groups/g1':{name:'مجموعة النور'},
  'groups/g1/children/k1':{name:'يوسف',uid:'u1'},
  'groups/g1/children/k2':{name:'مريم',uid:'u2'},
  'groups/g1/people/s1':{role:'supervisor',name:'أ. سامي',uid:'s1'}});
seedRow(store,'names1',{uid:'m1',role:'manager',kind:'text',text:'اسمائهم'});
const namesWorker=createWorker({token:async()=>'t',connect:()=>store.db,uid:async()=>'m1',
  chatFn:async()=>{chatCallsNames++;return {ok:true,text:'البيانات دي مش عندي',model:'m'}}}).fetch;
const namesOut=await call(namesWorker,{data:{messageId:'names1'}});
ok('names answered at all',namesOut.result && namesOut.result.ok, namesOut.result);
ok('names come from the record',/يوسف/.test(namesOut.result.text)&&/مريم/.test(namesOut.result.text), namesOut.result&&namesOut.result.text);
ok('supervisor name from the record',/أ\. سامي/.test(namesOut.result.text||''), namesOut.result&&namesOut.result.text);
eq('model not called for names',chatCallsNames,0);
// ---- نبرة المراقب (v277): صاحب المكان مالك، ومفيش صيغة أمر للمستخدم ----
ok('system names the owner and the team', /المالك/.test(SYSTEM) && /المشرفين/.test(SYSTEM));
ok('servile phrases stay banned', /«تحت أمرك»/.test(SYSTEM.split('ممنوع تمامًا')[1]||'') && /«أمرك»/.test(SYSTEM.split('ممنوع تمامًا')[1]||''));
ok('politeness is for everyone, not only the owner', /مع أي حد/.test(SYSTEM) && /المديرين/.test(SYSTEM) && /المشرفين/.test(SYSTEM) && /الأطفال/.test(SYSTEM));
ok('no dry tone and no commands to anyone', /من غير جفاف ولا أوامر/.test(SYSTEM));
ok('system keeps the old insults out', /«يا باشا»/.test(SYSTEM));
ok('system forbids telling the user what to say', /ممنوع تملي على المدير كلام/.test(SYSTEM));
ok('file safe line has no instruction', !/اطلب|قول «/.test(FILE_SAFE), FILE_SAFE);
// ---- نفس الأدب مع طفل ومشرف ومدير، ومن غير صيغة أمر (v277) ----
const rudeRe=/يا باشا|سامعك|من عينيا|حاضر يا فندم|اطلب|قول «|اكتب «/;
const toChild=compose({mode:'confirm',name:'أحمد',prayer:'fajr',texts:['تقبل الله منك يا {name}'],dayNum:1}).text;
const toSupervisor=renderAudit([{kind:'notify',scope:'people',targets:[{name:'محمد المشرف'}],text:'الاجتماع بكرة',groupName:'جروب',at:1}]);
const toManager=renderNames({scope:{groups:[{id:'g1',name:'جروب ١١ سنة'}],kidsByGroup:{g1:[{id:'k1',name:'يوسف'}]},peopleByGroup:{g1:[{role:'supervisor',name:'أ. سامي'},{role:'manager',name:'هاني'}]}}});
[['child',toChild],['supervisor',toSupervisor],['manager',toManager]].forEach(function(pair){
  ok('polite to '+pair[0]+' with no command form', !rudeRe.test(String(pair[1]||'')), pair[1]);
});
ok('child reply greets by name', /أحمد/.test(String(toChild||'')), toChild);
console.log(`monitor chat worker: ${pass} passed, ${fail} failed`);
if(fail)process.exitCode=1;
