// v263: إصلاح اختفاء رسايل المراقب + شات غرفة المراقب (بدون حساب مراقب).
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const {makeEnv}=require('./fb-mock');
const env=makeEnv(), db=env.store;
for(const [uid,role,name] of [['m1','manager','مدير اختبار'],['m2','manager','مدير تاني'],['o1','owner','المالك'],['bot','monitor','المراقب'],['s1','supervisor','مشرف'],['p1','child','طالب']])
  db.set('members/'+uid,{role,name});
db.set('monitorSettings/active',{monitorId:'monitor',permissions:{kids:false,supervisors:false}});
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'dummy'};
global.firebase={apps:[{}],firestore:()=>env.db,auth:()=>env.auth};
let SEQ=1000;
firebase.firestore.FieldValue={serverTimestamp:()=>++SEQ, arrayUnion:(v)=>({__union:v})};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
require('../cloud');
const login=uid=>{env.setUser({uid});return {token:uid}};
const as=uid=>login(uid);
const step=(name,fn)=>fn().then(()=>console.log('ok  -',name)).catch(e=>{console.log('FAIL-',name,e&&e.message);process.exitCode=1});

(async()=>{
  await step('شات: المدير والمالك يكتبوا', async()=>{
    assert.equal((await Cloud.monitorChatSend({...as('m1'),kind:'text',text:'ابدأ من بكرة'})).ok,true);
    assert.equal((await Cloud.monitorChatSend({...as('o1'),kind:'text',text:'تمام'})).ok,true);
  });
  await step('شات: المشرف والطالب وحساب المراقب ممنوعين', async()=>{
    for(const uid of ['s1','p1','bot']){
      assert.equal((await Cloud.monitorChatSend({...as(uid),kind:'text',text:'x'})).ok,false);
      assert.equal((await Cloud.monitorChatList({...as(uid)})).ok,false);
    }
  });
  await step('شات: رفض النص الفاضي/الطويل/النوع الغلط/الملف الكبير', async()=>{
    assert.equal((await Cloud.monitorChatSend({...as('m1'),kind:'text',text:'   '})).ok,false);
    assert.equal((await Cloud.monitorChatSend({...as('m1'),kind:'text',text:'ا'.repeat(2001)})).ok,false);
    assert.equal((await Cloud.monitorChatSend({...as('m1'),kind:'bless',text:'x'})).ok,false);
    assert.equal((await Cloud.monitorChatSend({...as('m1'),kind:'file',media:'x'.repeat(900001)})).ok,false);
    assert.equal((await Cloud.monitorChatSend({...as('m1'),kind:'file',media:''})).ok,false);
  });
  await step('شات: القراءة والجديد بـafter', async()=>{
    const first=await Cloud.monitorChatList({...as('m1')});
    assert.equal(first.ok,true); assert.ok(first.rows.length>=2);
    const add=await Cloud.monitorChatSend({...as('m1'),kind:'text',text:'رسالة جديدة'});
    const delta=await Cloud.monitorChatList({...as('m1'),after:first.last});
    assert.equal(delta.ok,true); assert.equal(delta.rows.length,1); assert.equal(delta.rows[0].id,add.id);
  });
  await step('شات: تعليم مقروء', async()=>{
    const list=await Cloud.monitorChatList({...as('m1')});
    assert.equal((await Cloud.monitorChatSeen({...as('m1'),ids:list.rows.map(x=>x.id)})).ok,true);
  });
  await step('رد المراقب: بيروح للوركر مش بيتكتب من العميل', async()=>{
    // مفيش endpoint متظبط في الاختبار → بيرجع خطأ مفهوم، ومابيكتبش أي صف
    const before=Array.from(db.keys()).filter(k=>k.startsWith('monitorChat')).length;
    const r=await Cloud.monitorChatAsk({...as('m1'),messageId:'abc123'});
    assert.equal(r.ok,false);
    const after=Array.from(db.keys()).filter(k=>k.startsWith('monitorChat')).length;
    assert.equal(after,before,'العميل كتب صف بنفسه');
  });
  await step('تعليمات: ترقيم 25+5 بدل قطع القائمة عند 50', async()=>{
    for(let i=0;i<30;i++) db.set('monitorInbox/app/instructions/i'+String(i).padStart(2,'0'),{senderUid:'m1',text:'تعليمة '+i,createdAt:100+i});
    const p1=await Cloud.readMonitorInstructions({...as('m1')});
    assert.equal(p1.ok,true); assert.equal(p1.instructions.length,25); assert.equal(p1.hasMore,true);
    const p2=await Cloud.readMonitorInstructions({...as('m1'),before:p1.nextCursor});
    assert.equal(p2.ok,true); assert.equal(p2.instructions.length,5); assert.equal(p2.hasMore,false);
    const ids=new Set(p1.instructions.map(x=>x.id));
    assert.equal(p2.instructions.some(x=>ids.has(x.id)),false,'الصفحتين بيتكرروا');
  });
  await step('ترحيل: بيقرا مسار الغرفة القديمة من إعدادات المراقب مش من تخمين', async()=>{
    // monitorSettings/active.uid = 'bot' (حساب المراقب القديم) → التعليمات في monitorInbox/bot
    db.set('monitorSettings/active',{monitorId:'monitor',uid:'bot',permissions:{kids:false,supervisors:false}});
    db.set('monitorInbox/bot/instructions/legacy1',{senderUid:'m1',text:'يا مراقب، تعليمة في المسار الصح',createdAt:900});
    const r=await Cloud.monitorChatMigrate({...as('m1')});
    assert.equal(r.ok,true);
    assert.equal(!!db.get('monitorChat/mig_legacy1'),true,'مارحّلش من مسار المراقب القديم');
    const read=await Cloud.readMonitorInstructions({...as('m1')});
    assert.equal(read.ok,true);
    assert.equal(read.instructions.some(x=>x.id==='legacy1'),true);
  });
  await step('كود: مفيش قراءة واحدة بـlimit(50) تقطع التعليمات', async()=>{
    const c=fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');
    assert.equal(/orderBy\('createdAt','desc'\)\.limit\(50\)/.test(c),false);
    assert.ok(/before>0/.test(c));
  });
  await step('كود: فشل القراءة مش بيمسح الشاشة، والصدى بيفضل بتعليم الفشل', async()=>{
    const a=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
    assert.ok(/m\.stale=!!\(m\.rows && m\.rows\.length\)/.test(a),'مفيش حماية من مسح الشاشة');
    assert.ok(/local\.err=\(r&&r\.error\)\|\|'مبعتتش'/.test(a),'صدى الرسالة مش بيتعلم فشل');
    assert.ok(/monCacheSave\(m\)/.test(a),'مفيش كاش محلي');
    assert.ok(/MON_POLL=setInterval/.test(a),'مفيش متابعة حية');
    assert.ok(/data-mon-retry/.test(a),'مفيش إعادة إرسال');
  });
  await step('كود: مفيش أي مسار دخول للمراقب في الواجهة', async()=>{
    const a=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
    for (const gone of ['monitorEmail','monitorPassword','doMonitorLogin',"roleBtn('monitor'",'monitorSignIn','monitorCatalog','monitorGroupRead','sendMonitorInstruction'])
      assert.equal(a.indexOf(gone),-1, gone+' لسه موجود');
  });
  await step('كود: صف المراقب بيترسم من المسار (mon_) مش من الاسم', async()=>{
    const a=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
    assert.ok(/isMonitorRow = \(r\.role==='monitor' && r\.bot===true && \/\^mon_\/\.test/.test(a));
  });
  await step('قواعد: monitorChat للمالك/المدير، ومفيش كتابة بدور المراقب', async()=>{
    const r=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
    assert.ok(/match \/monitorChat\/\{msgId\}/.test(r));
    assert.ok(/function monitorChatWriter\(\)/.test(r));
    assert.ok(/d\.get\('role',''\) != 'monitor' && d\.get\('uid',''\) != 'monitor'/.test(r));
    assert.ok(/!\.\.\.|! \('bot' in d\)|!\('bot' in d\)/.test(r) || /!\('bot' in d\)/.test(r));
    assert.ok(/hasOnly\(\['seen'\]\)/.test(r));
    assert.equal(/configuredMonitor|monitorPermission/.test(r),false,'مساعدات حساب المراقب لازم تتشال');
  });
  await step('نصوص: «الهيئة المصرية العامة للمساحة» اختفت من كل نص ظاهر', async()=>{
    for(const f of ['cloud.js','monitor-replies.js','app.html']){
      const s=fs.readFileSync(path.join(__dirname,'..',f),'utf8');
      assert.equal(s.indexOf('الهيئة المصرية العامة للمساحة'),-1,f+' لسه فيه الاسم');
    }
  });
  console.log(process.exitCode?'FAILED':'monitor chat v263 checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
