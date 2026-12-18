// اختبارات النصف الكتابي: مفيش كتابة من جملة واحدة، والصلاحية بتتحقق تاني قبل الكتابة.
import {isConfirm,isCancel,looksLikeChange,looksLikeNotify,validateChange,renderProposal,renderApplied,applyChange,buildChangeRequest,readChange} from './monitor-write.mjs';
import {renderAudit} from './monitor-data.mjs';
import {createWorker} from './worker.mjs';
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,300))};
const eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});

// ---- كلمات التأكيد ----
eq('confirm word',isConfirm('نفّذ'),true);
eq('confirm bare',isConfirm('نفذ'),true);
eq('tamam is not confirm',isConfirm('تمام'),false);
eq('ok-word is not confirm',isConfirm('ماشي'),false);
eq('cancel word',isCancel('بلاش'),true);
eq('looks like change',looksLikeChange('خلي قالب الفجر كذا'),true);
eq('plain question is not change',looksLikeChange('مين سجل النهاردة'),false);

// ---- التحقق ----
const groups=[{id:'g1',name:'جروب ١١ سنة',label:'G1'},{id:'g2',name:'سبع سنوات',label:'G2'}];
const labelToGid={G1:'g1',G2:'g2'};
const base={action:'templates',group:'G1',summary:'قالب الفجر',prayers:[{key:'fajr',items:['حان وقت الفجر']}]};
eq('valid templates',validateChange({raw:base,groups:groups,labelToGid:labelToGid}).ok,true);
eq('unknown group label',validateChange({raw:{...base,group:'G9'},groups:groups,labelToGid:labelToGid}).error,'group-unknown');
eq('group not allowed',validateChange({raw:{...base,group:'G1'},groups:[groups[1]],labelToGid:labelToGid}).error,'group-not-allowed');
eq('bad prayer key',validateChange({raw:{...base,prayers:[{key:'tahajjud',items:['x']}]},groups:groups,labelToGid:labelToGid}).error,'prayer-key');
eq('link rejected',validateChange({raw:{...base,prayers:[{key:'fajr',items:['شوف https://x.com']}]},groups:groups,labelToGid:labelToGid}).error,'templates-items');
eq('empty templates',validateChange({raw:{...base,prayers:[]},groups:groups,labelToGid:labelToGid}).error,'templates-empty');
eq('bless on empty rejected',validateChange({raw:{action:'bless',group:'G1',summary:'x',blessOn:true,blessTexts:[]},groups:groups,labelToGid:labelToGid}).error,'bless-texts-empty');
eq('bless off ok',validateChange({raw:{action:'bless',group:'G1',summary:'x',blessOn:false,blessTexts:[]},groups:groups,labelToGid:labelToGid}).ok,true);
eq('criteria short',validateChange({raw:{action:'criteria',group:'G1',summary:'x',criteria:'قصير'},groups:groups,labelToGid:labelToGid}).error,'criteria-too-short');
eq('criteria with link',validateChange({raw:{action:'criteria',group:'G1',summary:'x',criteria:'الطفل يسجل الصلوات الخمس https://x.com'},groups:groups,labelToGid:labelToGid}).error,'criteria-has-link');
eq('action none',validateChange({raw:{action:'none',group:'G1',summary:'x'},groups:groups,labelToGid:labelToGid}).error,'not-a-change');
eq('unknown action',validateChange({raw:{action:'rename',group:'G1',summary:'x'},groups:groups,labelToGid:labelToGid}).error,'action-unknown');

// ---- نص الاقتراح ----
const prop=renderProposal({kind:'templates',gid:'g1',templates:{fajr:['حان وقت الفجر']},summary:'x'},groups,null);
ok('proposal names the group',prop.includes('جروب ١١ سنة'));
ok('proposal says nothing written yet',prop.includes('مفيش أي حاجة اتكتبت'));
ok('proposal asks for the confirm word',prop.includes('نفّذ'));

// ---- الكتابة ----
const mkDb=(docs={})=>{
  const m=new Map(Object.entries(docs));
  const db={
    doc:path=>({path,get:async()=>({exists:m.has(path),data:()=>m.get(path)}),set:async v=>{m.set(path,v)}}),
    collection:path=>({orderBy(){return this},limit(){return this},where(){return this},startAfter(){return this},select(){return this},
      get:async()=>{const rows=[];for(const [k,v] of m)if(k.startsWith(path+'/'))rows.push({id:k.slice(path.length+1),data:()=>v});
        return {forEach:f=>rows.forEach(f),size:rows.length}}})
  };
  return {m,db};
};
const s1=mkDb({'groups/g1':{templates:{fajr:['قديم'],dhuhr:['ظهر']}}});
const r1=await applyChange({db:s1.db,change:{kind:'templates',gid:'g1',templates:{fajr:['حان وقت الفجر']}},uid:'m1',now:1,convertFn:async()=>({ok:true})});
eq('templates applied',r1.ok,true);
eq('merge keeps other prayers',s1.m.get('groups/g1').templates.dhuhr,['ظهر']);
eq('fajr replaced',s1.m.get('groups/g1').templates.fajr,['حان وقت الفجر']);
eq('adhanOk recomputed',s1.m.get('groups/g1').adhanOk,['حان وقت الفجر','ظهر']);
const s2=mkDb({'groups/g1':{}});
const r2=await applyChange({db:s2.db,change:{kind:'bless',gid:'g1',bless:{on:true,texts:['بارك الله فيك']}},uid:'m1',now:1,convertFn:async()=>({ok:true})});
eq('bless applied',s2.m.get('groups/g1').bless,{on:true,texts:['بارك الله فيك']});
const goodSettings={version:1,prayers:[{key:'fajr',label:'الفجر',synonyms:['فجر']},{key:'dhuhr',label:'الظهر',synonyms:['ظهر']},{key:'asr',label:'العصر',synonyms:['عصر']},{key:'maghrib',label:'المغرب',synonyms:['مغرب']},{key:'isha',label:'العشاء',synonyms:['عشاء']}],doneWords:['صليت'],lateWords:['متأخر'],excusedWords:['مريض'],rules:{requirePrayerName:true,allowFuture:false}};
const s3=mkDb({'groups/g1':{}});
const r3=await applyChange({db:s3.db,change:{kind:'criteria',gid:'g1',criteria:'الطفل يسجل الصلوات الخمس'},uid:'m1',now:99,convertFn:async()=>({ok:true,settings:goodSettings})});
eq('criteria applied',r3.ok,true);
const doc3=s3.m.get('groups/g1/sheetSettings/active');
eq('criteria doc path+by',[doc3.by,doc3.version,doc3.sourceText],['m1',1,'الطفل يسجل الصلوات الخمس']);
eq('criteria rules stored',doc3.rules,{requirePrayerName:true,allowFuture:false});
const r4=await applyChange({db:s3.db,change:{kind:'criteria',gid:'g1',criteria:'الطفل يسجل الصلوات الخمس'},uid:'m1',now:99,convertFn:async()=>({ok:false,error:'model-shape-invalid'})});
eq('failed convert writes nothing',r4.ok,false);

// ---- الإشعارات ----
eq('notify intent',looksLikeNotify('ابعت للمشرفين رسالة'),true);
eq('plain chat is not notify',looksLikeNotify('صباح الخير'),false);
const memberByLabel={'#1':{uid:'s1',name:'محمد المشرف',gid:'g1',role:'supervisor'},'#2':{uid:'s2',name:'سامي المشرف',gid:'g2',role:'supervisor'}};
const nBase={action:'notify',group:'G1',summary:'إشعار',notifyScope:'people',targets:['#1'],notifyText:'الاجتماع بكرة ٧'};
const nOk=validateChange({raw:nBase,groups:groups,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:'m1'}});
eq('notify to one member ok',nOk.ok,true);
eq('notify keeps the real name',nOk.change.targets[0].name,'محمد المشرف');
eq('notify other group member rejected',validateChange({raw:{...nBase,targets:['#2']},groups:groups,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:'m1'}}).error,'target-other-group');
eq('notify unknown label rejected',validateChange({raw:{...nBase,targets:['#9']},groups:groups,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:'m1'}}).error,'target-unknown');
eq('notify to self rejected',validateChange({raw:{...nBase,targets:['#1']},groups:groups,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:'s1'}}).error,'target-is-sender');
eq('notify empty text rejected',validateChange({raw:{...nBase,notifyText:''},groups:groups,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:'m1'}}).error,'notify-text-short');
eq('notify link rejected',validateChange({raw:{...nBase,notifyText:'شوف https://x.com'},groups:groups,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:'m1'}}).error,'notify-has-link');
eq('notify group scope ok',validateChange({raw:{action:'notify',group:'G1',summary:'x',notifyScope:'group',notifyText:'تذكير'},groups:groups,labelToGid:labelToGid,sender:{uid:'m1'}}).ok,true);
const nProp=renderProposal({kind:'notify',gid:'g1',scope:'people',targets:[{uid:'s1',name:'محمد المشرف'}],text:'الاجتماع بكرة ٧'},groups,null);
ok('proposal names the recipient',nProp.includes('محمد المشرف'));
ok('proposal shows the exact text',nProp.includes('الاجتماع بكرة ٧'));
ok('proposal says nothing sent yet',nProp.includes('مفيش أي حاجة اتبعتت'));
const sn=mkDb({'groups/g1':{}});
const rn=await applyChange({db:sn.db,change:{kind:'notify',gid:'g1',scope:'people',targets:[{uid:'s1',name:'محمد المشرف'}],text:'الاجتماع بكرة ٧'},uid:'m1',sender:{uid:'m1',name:'هاني',role:'manager'},now:1796900000000,convertFn:async()=>({ok:true})});
eq('notify applied',[rn.ok,rn.delivered],[true,1]);
const pairKey='m1__s1';
eq('dm created',sn.m.get('dms/'+pairKey).members,['m1','s1']);
const dmMsgs=[...sn.m.keys()].filter(k=>k.startsWith('dms/'+pairKey+'/msgs/'));
eq('one dm message',dmMsgs.length,1);
eq('dm message text',sn.m.get(dmMsgs[0]).text,'الاجتماع بكرة ٧');
const inboxItems=[...sn.m.keys()].filter(k=>k.startsWith('inbox/s1/items/'));
eq('inbox badge for the recipient',inboxItems.length,1);
eq('inbox pair',sn.m.get(inboxItems[0]).pair,pairKey);
const sg=mkDb({'groups/g1':{}});
const rg=await applyChange({db:sg.db,change:{kind:'notify',gid:'g1',scope:'group',targets:[],text:'تذكير لكل المجموعة'},uid:'m1',sender:{uid:'m1',name:'هاني'},now:1796900000000,convertFn:async()=>({ok:true})});
eq('group notify applied',rg.wrote,'notify-group');
const chatKeys=[...sg.m.keys()].filter(k=>k.startsWith('groups/g1/chat/'));
eq('one group chat row',chatKeys.length,1);
eq('group chat row is a bot row',[sg.m.get(chatKeys[0]).bot,sg.m.get(chatKeys[0]).uid],[true,'app']);

// ---- المسار الكامل ----
const mkStore=(seed={})=>{
  const m=new Map(Object.entries(seed));
  const doc=path=>({path,get:async()=>({exists:m.has(path),data:()=>m.get(path)}),set:async v=>{m.set(path,v)}});
  const col=path=>({orderBy(){return this},limit(){return this},where(){return this},startAfter(){return this},select(){return this},
    get:async()=>{const rows=[];for(const [k,v] of m)if(k.startsWith(path+'/'))rows.push({id:k.slice(path.length+1),data:()=>v});
      return {forEach:f=>rows.forEach(f),size:rows.length}}});
  const runTransaction=async fn=>fn({get:async r=>(r&&r.get)?r.get():doc(typeof r==='string'?r:r.path).get(),set:(r,v)=>doc(typeof r==='string'?r:r.path).set(v)});
  return {m,db:{doc,collection:col,runTransaction}};
};
const seed=()=>({
  'members/m1':{role:'manager',name:'هاني',groupIds:['g1']},
  'groups/g1':{name:'جروب ١١ سنة',templates:{}},
  'monitorChat/msg1':{uid:'m1',role:'manager',text:'خلي قالب الفجر: حان وقت الفجر',kind:'text',ts:1}
});
const envOn={ENABLE_SHEET_SETTINGS:'true',ENABLE_MONITOR_WRITE:'true',FIRESTORE_PROJECT:'p',FIREBASE_WEB_KEY:'k',GEMINI_API_KEY:'g',CLIENT_ORIGINS:'https://localhost'};
const envOff={...envOn,ENABLE_MONITOR_WRITE:'false'};
const call=async(fetchH,body,env)=>fetchH(new Request('https://w.example/monitorChatReply',{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify(body)}),env);
const realFetch=globalThis.fetch;
const fakeModel=(payload)=>{ globalThis.fetch=async()=>({ok:true,status:200,json:async()=>payload}) };
const changePayload=(obj)=>({candidates:[{content:{parts:[{text:JSON.stringify(obj)}]}}]});

// مفتاح مقفول: مفيش اقتراح ومفيش كتابة
let store=mkStore(seed());
let chatCalls=0;
let f=createWorker({token:async()=>'t',connect:()=>store.db,uid:async()=>'m1',chatFn:async()=>{chatCalls++;return {ok:true,text:'رد عادي',model:'m'}}}).fetch;
fakeModel(changePayload({}));
let r=await call(f,{data:{messageId:'msg1'}},envOff);
globalThis.fetch=realFetch;
eq('flag off: normal chat',(await r.json()).result.text,'رد عادي');
eq('flag off: no pending written',store.m.has('monitorPendingChange/m1'),false);
eq('flag off: group untouched',store.m.get('groups/g1').templates,{});

// مفتاح مفتوح: اقتراح بس، مفيش كتابة
store=mkStore(seed());
f=createWorker({token:async()=>'t',connect:()=>store.db,uid:async()=>'m1',chatFn:async()=>({ok:true,text:'رد عادي',model:'m'})}).fetch;
fakeModel(changePayload({action:'templates',group:'G1',summary:'قالب الفجر',prayers:[{key:'fajr',items:['حان وقت الفجر']}]}));
r=await call(f,{data:{messageId:'msg1'}},envOn);
globalThis.fetch=realFetch;
let j=await r.json();
ok('proposal posted',/هعدّل في/.test(j.result.text)&&/نفّذ/.test(j.result.text));
eq('nothing written yet',store.m.get('groups/g1').templates,{});
ok('pending stored',!!store.m.get('monitorPendingChange/m1'));

// تأكيد: كتابة مرة واحدة
store.m.set('monitorChat/msg2',{uid:'m1',role:'manager',text:'نفّذ',kind:'text',ts:2});
r=await call(f,{data:{messageId:'msg2'}},envOn);
j=await r.json();
ok('applied message',/اتحفظ/.test(j.result.text));
eq('templates written once',store.m.get('groups/g1').templates,{fajr:['حان وقت الفجر']});
eq('pending cleared',store.m.get('monitorPendingChange/m1').at,0);
ok('audit log written',[...store.m.keys()].some(k=>k.startsWith('monitorSettingsLog/')));

// تأكيد تاني من غير اقتراح: مفيش كتابة تانية
store.m.set('groups/g1',{name:'جروب ١١ سنة',templates:{fajr:['حان وقت الفجر']}});
store.m.set('monitorChat/msg3',{uid:'m1',role:'manager',text:'نفّذ',kind:'text',ts:3});
const before=JSON.stringify(store.m.get('groups/g1'));
r=await call(f,{data:{messageId:'msg3'}},envOn);
j=await r.json();
eq('second confirm writes nothing',JSON.stringify(store.m.get('groups/g1')),before);

// مجموعة مش في صلاحيته
store=mkStore({...seed(),'groups/g9':{name:'تانية',templates:{}}});
f=createWorker({token:async()=>'t',connect:()=>store.db,uid:async()=>'m1',chatFn:async()=>({ok:true,text:'رد',model:'m'})}).fetch;
fakeModel(changePayload({action:'templates',group:'G9',summary:'x',prayers:[{key:'fajr',items:['x']}]}));
r=await call(f,{data:{messageId:'msg1'}},envOn);
globalThis.fetch=realFetch;
j=await r.json();
ok('foreign group refused',/مش هقدر|مش قادر/.test(j.result.text));
eq('foreign group untouched',store.m.get('groups/g9').templates,{});

// ---- إشعار من المسار الكامل ----
const nstore=mkStore({
  'members/m1':{role:'manager',name:'هاني',groupIds:['g1']},
  'groups/g1':{name:'جروب ١١ سنة',templates:{}},
  'groups/g1/people/p1':{name:'محمد المشرف',role:'supervisor'},
  'monitorChat/n1':{uid:'m1',role:'manager',text:'ابعت لمحمد المشرف رسالة: الاجتماع بكرة ٧',kind:'text',ts:1}
});
const nf=createWorker({token:async()=>'t',connect:()=>nstore.db,uid:async()=>'m1',chatFn:async()=>({ok:true,text:'رد',model:'m'})}).fetch;
fakeModel(changePayload({action:'notify',group:'G1',summary:'إشعار',notifyScope:'people',targets:['#1'],notifyText:'الاجتماع بكرة ٧'}));
let nr=await call(nf,{data:{messageId:'n1'}},envOn);
globalThis.fetch=realFetch;
let nj=await nr.json();
ok('notify proposal names the person',nj.result.text.includes('محمد المشرف'));
ok('notify proposal has the text',nj.result.text.includes('الاجتماع بكرة ٧'));
eq('nothing sent yet',[...nstore.m.keys()].filter(k=>k.startsWith('dms/')).length,0);
nstore.m.set('monitorChat/n2',{uid:'m1',role:'manager',text:'نفّذ',kind:'text',ts:2});
nr=await call(nf,{data:{messageId:'n2'}},envOn);
nj=await nr.json();
ok('send confirmed',/اتبعتت/.test(nj.result.text));
eq('dm written',[...nstore.m.keys()].filter(k=>k.startsWith('dms/m1__p1/msgs/')).length,1);
eq('inbox written',[...nstore.m.keys()].filter(k=>k.startsWith('inbox/p1/items/')).length,1);
const logged=[...nstore.m.keys()].filter(k=>k.startsWith('monitorSettingsLog/m1/items/'));
eq('send logged once',logged.length,1);
eq('log names the recipient',nstore.m.get(logged[0]).targets[0].name,'محمد المشرف');

// ---- سؤال السجل ----
const auditText=renderAudit([{kind:'notify',scope:'people',targets:[{name:'محمد المشرف'}],text:'الاجتماع بكرة ٧',groupName:'جروب ١١ سنة',at:1796900000000}]);
ok('audit names who and what',auditText.includes('محمد المشرف')&&auditText.includes('الاجتماع بكرة ٧'));
ok('empty audit never sounds like the data is gone',/مفيش إجراءات مسجلة من الغرفة/.test(renderAudit([])));
ok('empty audit gives the owner no instructions',!/قول «|اطلب/.test(renderAudit([])), renderAudit([]));

// ---- إصلاحات مراجعة Copilot ----
eq('explicit confirm word only',isConfirm('نفّذ'),true);
eq('yes is not enough',isConfirm('yes'),false);
eq('موافق is not enough',isConfirm('موافق'),false);
eq('notify without scope rejected',validateChange({raw:{action:'notify',group:'G1',summary:'x',notifyText:'تذكير'},groups:groups,labelToGid:labelToGid,sender:{uid:'m1'}}).error,'notify-scope-missing');
// الكتابة على المجموعة لازم تكون merge (updateMask) مش استبدال للمستند
let mergeArgs=null;
const sMerge={m:new Map(),db:{doc:path=>({path,get:async()=>({exists:false,data:()=>undefined}),set:async(v,opt)=>{mergeArgs=opt; sMerge.m.set(path,v)}}),collection:()=>({orderBy(){return this},limit(){return this},where(){return this},startAfter(){return this},select(){return this},get:async()=>({forEach(){},size:0})})}};
await applyChange({db:sMerge.db,change:{kind:'templates',gid:'g1',templates:{fajr:['x']}},uid:'m1',now:1,convertFn:async()=>({ok:true})});
eq('group write is a merge',mergeArgs&&mergeArgs.merge,true);
mergeArgs=null;
await applyChange({db:sMerge.db,change:{kind:'bless',gid:'g1',bless:{on:false,texts:[]}},uid:'m1',now:1,convertFn:async()=>({ok:true})});
eq('bless write is a merge',mergeArgs&&mergeArgs.merge,true);

// تأكيد تاني: مفيش تنفيذ مكرر
const dstore=mkStore({
  'members/m1':{role:'manager',name:'هاني',groupIds:['g1']},
  'groups/g1':{name:'جروب',templates:{}},
  'groups/g1/people/p1':{name:'محمد المشرف',role:'supervisor'},
  'monitorChat/c1':{uid:'m1',role:'manager',text:'ابعت لمحمد المشرف: تذكير',kind:'text',ts:1}
});
const df=createWorker({token:async()=>'t',connect:()=>dstore.db,uid:async()=>'m1',chatFn:async()=>({ok:true,text:'رد',model:'m'})}).fetch;
fakeModel(changePayload({action:'notify',group:'G1',summary:'x',notifyScope:'people',targets:['#1'],notifyText:'تذكير'}));
await call(df,{data:{messageId:'c1'}},envOn);
globalThis.fetch=realFetch;
dstore.m.set('monitorChat/c2',{uid:'m1',role:'manager',text:'نفّذ',kind:'text',ts:2});
const first=await (await call(df,{data:{messageId:'c2'}},envOn)).json();
ok('first confirm sends',/اتبعتت/.test(first.result.text));
const sentBefore=[...dstore.m.keys()].filter(k=>k.startsWith('dms/m1__p1/msgs/')).length;
dstore.m.set('monitorChat/c3',{uid:'m1',role:'manager',text:'نفّذ',kind:'text',ts:3});
const second=await (await call(df,{data:{messageId:'c3'}},envOn)).json();
eq('second confirm sends nothing',[...dstore.m.keys()].filter(k=>k.startsWith('dms/m1__p1/msgs/')).length,sentBefore);
ok('second confirm says nothing pending',/مفيش اقتراح معلّق/.test(second.result.text));

console.log(pass+' pass, '+fail+' fail');
if(fail)process.exit(1);
