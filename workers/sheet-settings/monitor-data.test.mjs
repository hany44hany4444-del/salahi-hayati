// اختبارات بيانات المراقب: قراءة ضيقة، أسماء تفضل هنا، ومجموعات المدير بس.
import {planQuestion,shiftDay,makeLabels,buildFacts,sanitizeNames,restoreNames,scrubGroupLabels,guardGroupNames,BOGUS_REPLY,loadScope,scopeGroups,readKids,readDay,isReportRequest,renderReport,isExportRequest,isExportFollowUp,isNamesQuestion,renderNames,MAX_PAIRS,MAX_KIDS,FACTS_MAX} from './monitor-data.mjs';
import {createWorker} from './worker.mjs';
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,300))};
const eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});

// ---- الأيام ----
eq('shift back over month',shiftDay('2026-12-01',-1),'2026-11-30');
eq('shift forward over year',shiftDay('2026-12-31',1),'2027-01-01');
eq('shift same day',shiftDay('2026-12-17',0),'2026-12-17');

// ---- تصنيف السؤال ----
eq('greeting has no data plan',planQuestion('صباح الخير','2026-12-17').kind,'none');
eq('today plan',planQuestion('مين سجل صلوات النهاردة','2026-12-17').days,['2026-12-17']);
eq('yesterday plan',planQuestion('امبارح مين ما سجلش','2026-12-17').days,['2026-12-16']);
eq('week plan length',planQuestion('تقرير الأسبوع','2026-12-17').days.length,7);
eq('week plan first day',planQuestion('تقرير الأسبوع','2026-12-17').days[0],'2026-12-17');
eq('explicit date',planQuestion('سجل 2026-12-10','2026-12-17').days,['2026-12-10']);

eq('members question flagged',planQuestion('مين في المجموعة','2026-12-17').wantMembers,true);
eq('log question not members',planQuestion('مين سجل النهاردة','2026-12-17').wantMembers,false);

// ---- قاعدة بيانات وهمية ----
const mkDb=({docs={},cols={}})=>{
  const doc=path=>({path,get:async()=>({exists:Object.prototype.hasOwnProperty.call(docs,path),data:()=>docs[path]})});
  const collection=path=>{
    const q={path,_w:null,_sel:null,_n:100,
      where(k,o,v){q._w=[k,o,v];return q},
      select(){q._sel=Array.prototype.slice.call(arguments);return q},
      limit(n){q._n=n;return q},
      startAfter(v){q._after=v;return q},
      orderBy(){return q},
      get:async()=>{
        let all=(cols[path]||[]).filter(r=>{
          if(!q._w) return true;
          const k=q._w[0], o=q._w[1], v=q._w[2], rv=r[k];
          if(o==='>=') return rv>=v;
          if(o==='<=') return rv<=v;
          if(o==='>') return rv>v;
          if(o==='<') return rv<v;
          return rv===v;
        });
        if(q._after){const at=all.findIndex(r=>r.id===q._after); if(at>=0) all=all.slice(at+1)}
        const rows=all.slice(0,q._n);
        const out=rows.map(r=>{const id=r.id;return {id:id,data:()=>{const o={};Object.keys(r).forEach(k=>{if(k!=='id')o[k]=r[k]});
          if(q._sel){const s={};q._sel.forEach(f=>{if(f in o)s[f]=o[f]});return s}return o}}});
        return {forEach:f=>out.forEach(f),size:out.length}
      }};
    return q;
  };
  return {doc,collection};
};

// ---- نطاق المدير ----
const member={role:'manager',groupIds:['g1','bad/../id']};
const db1=mkDb({docs:{'groups/g1':{name:'جروب ١١ سنة'}},cols:{}});
const scoped=await scopeGroups(db1,member);
eq('manager sees only his valid group',scoped.map(g=>g.id),['g1']);
eq('group name read',scoped[0].name,'جروب ١١ سنة');
const db2=mkDb({docs:{},cols:{}});
eq('missing group doc is skipped',(await scopeGroups(db2,member)).length,0);
const db3=mkDb({docs:{},cols:{'groups':[{id:'gA',name:'أ'},{id:'gB',name:'ب'}]}});
eq('owner sees all groups',(await scopeGroups(db3,{role:'owner',groupIds:[]})).map(g=>g.id),['gA','gB']);

// ---- القراءة الضيقة ----
const kidsCol='groups/g1/children', logCol='groups/g1/log';
const dbK=mkDb({docs:{'groups/g1':{name:'جروب'}},cols:{
  [kidsCol]:[{id:'c1',name:'أحمد',uid:'u1'},{id:'c2',name:'سارة',uid:'u2'}],
  [logCol]:[{id:'r1',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'05:20',status:'ontime',audio:'AAA',text:'صليت'},
            {id:'r2',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'dhuhr',time:'12:40',status:'late'},
            {id:'r3',date:'2026-12-16',childId:'c2',uid:'u2',prayer:'fajr',time:'05:10',status:'ontime'}]
}});
const kids=await readKids(dbK,'g1');
eq('kids read count',kids.length,2);
const day=await readDay(dbK,'g1','2026-12-17');
eq('only that day rows',day.length,2);
eq('audio not read',Object.prototype.hasOwnProperty.call(day[0],'audio'),false);
eq('text not read',Object.prototype.hasOwnProperty.call(day[0],'text'),false);
eq('selected fields kept',[day[0].prayer,day[0].status,day[0].time],['fajr','ontime','05:20']);

// ---- الحقائق: علامات من غير أسماء ----
const scope=await loadScope({db:dbK,member:{role:'manager',groupIds:['g1']},today:'2026-12-17',plan:{kind:'data',days:['2026-12-17']}});
ok('facts have labels',/#1/.test(scope.facts)&&/#2/.test(scope.facts));
ok('facts never carry a name',!/أحمد|سارة/.test(scope.facts));
ok('facts show the on-time cell',/الفجر: في الوقت 05:20/.test(scope.facts));
ok('facts show late cell',/الظهر: متأخر 12:40/.test(scope.facts));
ok('facts show the missing prayers',/ناقص: العصر، المغرب، العشاء/.test(scope.facts));
ok('facts count per child',/2\/5/.test(scope.facts));
ok('facts summarise the silent child',/من غير أي تسجيل: #2/.test(scope.facts));
ok('group name in facts',/«جروب»/.test(scope.facts));
ok('no group label in facts',!/G1/.test(scope.facts));
ok('group count stated plainly',/عدد المجموعات المسجّلة عند المدير اللي بيسأل: 1\./.test(scope.facts));
eq('labels list size',scope.kids.length,2);

// ---- الأعضاء ----
const dbP=mkDb({docs:{'groups/g1':{name:'جروب'}},cols:{
  [kidsCol]:[{id:'c1',name:'أحمد',uid:'u1'}],
  'groups/g1/people':[{id:'p1',name:'محمد المشرف',role:'supervisor'},{id:'p2',name:'سامي المدير',role:'manager'}]
}});
const scopeP=await loadScope({db:dbP,member:{role:'manager',groupIds:['g1']},today:'2026-12-17',plan:{kind:'data',days:[],wantMembers:true}});
ok('roster lists supervisors by name',/المشرفين: محمد المشرف/.test(scopeP.facts));
ok('roster lists managers by name',/المديرين: سامي المدير/.test(scopeP.facts));
ok('supervisor count stated plainly',/عدد المشرفين: 1/.test(scopeP.facts));
ok('manager count stated plainly',/عدد المديرين: 1/.test(scopeP.facts));
ok('child count stated plainly',/عدد الأطفال: 1/.test(scopeP.facts));
ok('totals line present',/إجمالي مجموعاته: 1 · إجمالي الأطفال: 1 · إجمالي المشرفين: 1 · إجمالي المديرين: 1\./.test(scopeP.facts));
eq('count question is a data question',planQuestion('عدد المشرفين','2026-12-17').kind,'data');
eq('count question wants members',planQuestion('عدد المشرفين','2026-12-17').wantMembers,true);
eq('count children question is a data question',planQuestion('عدد الأطفال','2026-12-17').kind,'data');
eq('prayer times still not data',planQuestion('مواعيد الصلاة اليوم','2026-12-17').kind,'none');
ok('child names still hidden in roster',!/أحمد/.test(scopeP.facts)&&/#1/.test(scopeP.facts));
ok('facts stay under the ceiling',scopeP.facts.length<=9000);

// ---- استبدال الأسماء ----
eq('sanitize question',sanitizeNames('أحمد سجل إيه النهاردة؟',scope.kids),'#1 سجل إيه النهاردة؟');
eq('sanitize history',sanitizeNames('سارة ما سجلتش',scope.kids),'#2 ما سجلتش');
eq('restore label',restoreNames('أحمد: #1 سجل 2/5 و#2 ولا حاجة',scope.kids),'أحمد: أحمد سجل 2/5 وسارة ولا حاجة');
eq('unknown label untouched',restoreNames('#9 مش موجود',scope.kids),'#9 مش موجود');
eq('guard keeps real group names',guardGroupNames('عندك «جروب ١١ سنة» و«مجموعة سبع سنوات»',[{name:'جروب ١١ سنة'},{name:'مجموعة سبع سنوات'}]),'عندك «جروب ١١ سنة» و«مجموعة سبع سنوات»');
eq('guard replaces an invented group name',guardGroupNames('عندك «مجموعة أبطال الفجر»',[{name:'جروب ١١ سنة'}]),BOGUS_REPLY);
eq('restoreNames leaves G labels alone',restoreNames('المتاح عندي G1 بس',scope.kids,scope.groups),'المتاح عندي G1 بس');
eq('history labels are scrubbed before the model',scrubGroupLabels('المتاح عندي G1 و G2'),'المتاح عندي «مجموعة» و «مجموعة»');
eq('group label without groups list stays',restoreNames('G1',scope.kids),'G1');

// ---- سقف القراءة ----
const many={};for(let i=0;i<8;i++)many['g'+i]={name:'م'+i};
const kidsCols={};for(let i=0;i<8;i++)kidsCols['groups/g'+i+'/children']=[{id:'k'+i,name:'طفل'+i,uid:'u'+i}];
const dbMany=mkDb({docs:many,cols:Object.assign({groups:Object.keys(many).map((id,i)=>({id:id,name:'م'+i}))},kidsCols)});
const wide=await loadScope({db:dbMany,member:{role:'owner',groupIds:[]},today:'2026-12-17',plan:{kind:'data',days:planQuestion('تقرير الأسبوع','2026-12-17').days}});
eq('owner sees all his groups',wide.groups.length,8);
eq('days reduced when too many pairs',wide.days.length,1);
ok('truncation noted',/المدى اتقصّر/.test(wide.facts));

// ---- التقرير ----
eq('report request detected',isReportRequest('تقرير النهاردة'),true);
eq('plain question not report',isReportRequest('مين سجل النهاردة'),false);
const repDay=renderReport({scope:scope,kind:'day'});
ok('daily report has the group name',repDay.includes('جروب'));
ok('daily report uses real names',repDay.includes('أحمد'));
ok('daily report has no labels',!/#\d/.test(repDay));
ok('daily report has the count',/2\/5/.test(repDay));
ok('daily report has the prayer time',/الظهر 12:40/.test(repDay));
ok('daily report totals',/الإجمالي: 2 تسجيل من 1 طفل/.test(repDay));
const scopeWeek=await loadScope({db:dbK,member:{role:'manager',groupIds:['g1']},today:'2026-12-17',plan:{kind:'data',days:['2026-12-16','2026-12-17']}});
const repWeek=renderReport({scope:scopeWeek,kind:'week'});
ok('weekly header',/تقرير الأسبوع 2026-12-16 → 2026-12-17/.test(repWeek));
ok('weekly per child total',/سارة: 1 تسجيل في 1 يوم/.test(repWeek));
ok('weekly counts days',/في 2 يوم/.test(repWeek));

// ---- المسار الكامل: الأسماء في الرد بس ----
const mkStore=(seed={})=>{
  const m=new Map(Object.entries(seed));
  const doc=path=>({path,get:async()=>({exists:m.has(path),data:()=>m.get(path)}),set:async v=>{m.set(path,v)}});
  const col=path=>({
    orderBy(){return this},limit(){return this},where(){return this},startAfter(){return this},
    select(){return this},
    get:async()=>{const rows=[];for(const [k,v] of m)if(k.startsWith(path+'/'))rows.push({id:k.slice(path.length+1),data:()=>v});
      return {forEach:f=>rows.forEach(f),size:rows.length}}
  });
  const runTransaction=async fn=>fn({get:async r=>(r&&r.get)?r.get():doc(typeof r==='string'?r:r.path).get(),set:(r,v)=>doc(typeof r==='string'?r:r.path).set(v)});
  return {m,db:{doc,collection:col,runTransaction}};
};
const env={ENABLE_SHEET_SETTINGS:'true',FIRESTORE_PROJECT:'p',FIREBASE_WEB_KEY:'k',GEMINI_API_KEY:'g',CLIENT_ORIGINS:'https://localhost'};
const store=mkStore({
  'members/m1':{role:'manager',name:'هاني',groupIds:['g1']},
  'groups/g1':{name:'جروب ١١ سنة'},
  'groups/g1/children/c1':{name:'أحمد',uid:'u1'},
  'groups/g1/log/r1':{date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'05:20',status:'ontime'},
  'monitorChat/msg1':{uid:'m1',role:'manager',text:'أحمد سجل إيه النهاردة؟',kind:'text',ts:1}
});
let seen=null;
const fetchH=createWorker({
  token:async()=>'t', connect:()=>store.db, uid:async()=>'m1',
  chatFn:async a=>{seen=a;return {ok:true,text:'#1 سجل الفجر في الوقت، والباقي لسه.',model:'m'}}
}).fetch;
const r=await fetchH(new Request('https://w.example/monitorChatReply',{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'msg1'}})}),env);
const j=await r.json();
eq('chat ok',r.status,200);
ok('model saw the label not the name',seen.text.includes('#1')&&!seen.text.includes('أحمد'));
ok('model facts had no name',!seen.facts.includes('أحمد'));
eq('stored reply has the real name','أحمد سجل الفجر في الوقت، والباقي لسه.',j.result.text);

// ---- تقرير من المسار الكامل: مفيش موديل ----
const storeR=mkStore({
  'members/m1':{role:'manager',name:'هاني',groupIds:['g1']},
  'groups/g1':{name:'جروب ١١ سنة'},
  'groups/g1/children/c1':{name:'أحمد',uid:'u1'},
  'groups/g1/log/r1':{date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'05:20',status:'ontime'},
  'monitorChat/msgR':{uid:'m1',role:'manager',text:'تقرير صلوات النهاردة',kind:'text',ts:1}
});
let modelCalls=0;
const fetchR=createWorker({token:async()=>'t',connect:()=>storeR.db,uid:async()=>'m1',chatFn:async()=>{modelCalls++;return {ok:true,text:'x',model:'m'}}}).fetch;
const rr=await fetchR(new Request('https://w.example/monitorChatReply',{method:'POST',headers:{Origin:'https://localhost','content-type':'application/json'},body:JSON.stringify({data:{messageId:'msgR'}})}),env);
const jr=await rr.json();
eq('report path skips the model',modelCalls,0);
ok('report posted with the real name',/أحمد/.test(jr.result.text));
ok('report posted with the group',/جروب ١١ سنة/.test(jr.result.text));


// ---- الشكل الحقيقي للـREST wrapper: {docs,size} مش {forEach} ----
const dbRest = {
  doc: p => ({get: async () => ({exists: true, data: () => ({name: 'جروب R'})})}),
  collection: () => ({select(){return this},limit(){return this},orderBy(){return this},where(){return this},
    get: async () => ({docs: [{id:'c1', data: () => ({name:'طفل', uid:'u1'})}], size: 1})})
};
const scRest = await loadScope({db:dbRest, member:{role:'owner', groupIds:['g1']}, today:'2026-12-17', plan:{kind:'data', days:['2026-12-17']}});
ok('loadScope accepts the REST snapshot shape', scRest.groups.length===1 && (scRest.kidsByGroup['g1']||[]).length===1 && scRest.facts.length>0);

// ---- صف «مش مسجل» مش تسجيل، والإعدادات بقائمة سماح ----
const dbM=mkDb({docs:{'groups/g1':{name:'جروب',inviteCode:'SECRET123',grace:'15'}},cols:{
  [kidsCol]:[{id:'c1',name:'أحمد',uid:'u1'}],
  [logCol]:[{id:'m1',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'fajr',time:'',status:'missed'},
            {id:'m2',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'dhuhr',time:'',status:'missed'},
            {id:'m3',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'asr',time:'',status:'missed'},
            {id:'m4',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'maghrib',time:'',status:'missed'},
            {id:'m5',date:'2026-12-17',childId:'c1',uid:'u1',prayer:'isha',time:'',status:'missed'}]
}});
const scopeM=await loadScope({db:dbM,member:{role:'manager',groupIds:['g1']},today:'2026-12-17',plan:{kind:'data',days:['2026-12-17']}});
ok('all-missed child is not "completed the five"',!/كمّلوا الخمسة/.test(scopeM.facts));
ok('all-missed child shows as needing follow-up',/محتاجين متابعة/.test(scopeM.facts));
ok('group settings never carry unknown keys',!/SECRET123/.test(scopeM.facts));
ok('group settings keep the known keys',/سماح التأخير: 15/.test(scopeM.facts));
// ---- العدّاد المقطوع بيتكتب بعلامة + ----
const kids60=[]; for(let i=0;i<MAX_KIDS;i++) kids60.push({id:'k'+i,name:'طفل '+i,uid:'u'+i});
const dbCap=mkDb({docs:{'groups/g1':{name:'جروب'}},cols:{[kidsCol]:kids60}});
const scopeCap=await loadScope({db:dbCap,member:{role:'manager',groupIds:['g1']},today:'2026-12-17',plan:{kind:'data',days:['2026-12-17']}});
ok('capped kid count is marked',/عدد الأطفال: 60\+/.test(scopeCap.facts), scopeCap.facts.slice(0,120));
ok('capped facts warn the model',/مقصوصة عند حد القراءة/.test(scopeCap.facts));
// ---- اعتراض طلب الملف بكل الصيغ (v272) ----
ok('هات ... ملف is an export request',isExportRequest('هات سجل اليوم في ملف'));
ok('اعمل ملف is an export request',isExportRequest('اعمل ملف للاسبوع'));
ok('طلع لي ملف is an export request',isExportRequest('طلع لي ملف اكسل'));
ok('جهّز ملف is an export request',isExportRequest('جهّز ملف الشهر'));
ok('اكتب تقرير في ملف is an export request',isExportRequest('اكتب تقرير في ملف'));
ok('greeting is not an export request',!isExportRequest('السلام عليكم'));
ok('فين الملف is a follow-up',isExportFollowUp('فين الملف'));
// ---- أسئلة الأسماء: بتتقرا وبتترد من السجل محليًا (v273) ----
ok('اسمائهم is a data question', planQuestion('اسمائهم','2026-12-18').kind==='data');
ok('اسمائهم wants members', planQuestion('اسمائهم','2026-12-18').wantMembers===true);
ok('اسمه ايه is a names question', isNamesQuestion('اسمه ايه'));
ok('اسماء المشرفين is a names question', isNamesQuestion('قولي اسماء المشرفين'));
ok('times question is not names', !isNamesQuestion('مواعيد الصلاة النهارده'));
ok('file request is not names', !isNamesQuestion('هات سجل اليوم في ملف'));
const namesScope={groups:[{id:'g1',name:'مجموعة النور'}],kidsByGroup:{g1:[{id:'k1',name:'يوسف'},{id:'k2',name:'مريم'}]},peopleByGroup:{g1:[{role:'supervisor',name:'أ. سامي'},{role:'manager',name:'هاني'}]},truncated:false};
const namesTxt=renderNames({scope:namesScope});
ok('names reply has kids', namesTxt.includes('يوسف')&&namesTxt.includes('مريم'), namesTxt);
ok('names reply has supervisor', namesTxt.includes('أ. سامي'), namesTxt);
ok('names reply has group', namesTxt.includes('مجموعة النور'), namesTxt);
ok('no groups says so', /مفيش مجموعات/.test(renderNames({scope:{groups:[]}})));
// ---- أي صيغة طلب سجل بتطلع ملف، وسؤال «مين سجل» بيفضل سؤال (v276) ----
ok('سجل اليوم is an export request', isExportRequest('سجل اليوم'));
ok('سجل الاسبوع is an export request', isExportRequest('سجل الاسبوع'));
ok('سجل الشهر is an export request', isExportRequest('سجل الشهر'));
ok('هات سجل is an export request', isExportRequest('هات سجل'));
ok('who recorded today stays a question', !isExportRequest('مين سجل النهاردة'));
ok('how many recorded stays a question', !isExportRequest('كام سجل'));
ok('plain report stays a chat report', !isExportRequest('تقرير صلوات النهاردة'));
console.log(pass+' pass, '+fail+' fail');
if(fail)process.exit(1);
