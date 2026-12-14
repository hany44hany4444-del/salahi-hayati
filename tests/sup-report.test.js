const {esaFixture,cairoDay}=require('./esa-fixture');
// ميزة المراقب في غرفة مشرفين الجروب: نسخة السجل / الغياب.
// بيانات وهمية بس. بيغطي: الصلاحية على المجموعة (كل طلب)، حصر الغرفة، صيغة/نوع مدعوم،
// تعريف الغياب زي شيت التطبيق، إن مفيش صفوف من مجموعة تانية، وإن رسالة التأكيد مالهاش أسماء ولا روابط.
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv(), store=env.store;
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x===undefined?null:x)).slice(0,300))} };

const T={Fajr:'05:00',Sunrise:'06:30',Dhuhr:'12:00',Asr:'15:30',Maghrib:'18:00',Isha:'19:30'};
let FAKE = new Date(2026, 11, 12, 20, 0, 0);   // ٨ بالليل: كل الصلوات خلصت ما عدا العشاء (١٩:٣٠ خلص كمان)
const RealDate = Date;
function FakeDate(){ if(!arguments.length) return new RealDate(FAKE.getTime()); return new RealDate(...arguments) }
FakeDate.now = ()=>FAKE.getTime();
FakeDate.parse=RealDate.parse;
FakeDate.prototype = RealDate.prototype;
global.Date = FakeDate;

global.fetch=function(url){
  url=String(url||'');
  if (url.indexOf('esa-prayer-times.json')>-1) return Promise.resolve(esaFixture(url,T));
  return Promise.reject(new Error('host'));
};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud;
const APP=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
const RULES=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
const CLOUD=fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');

function seed(){
  store.clear();
  store.set('members/u_owner',{role:'owner',name:'هاني'});
  store.set('members/u_mgr',{role:'manager',name:'مدير'});
  store.set('members/u_sup1',{role:'supervisor',name:'مشرفة ١',groupIds:['g1']});
  store.set('members/u_sup2',{role:'supervisor',name:'مشرفة ٢',groupIds:['g2']});
  store.set('members/u_supOld',{role:'supervisor',name:'مشرفة قديمة',groupIds:[]});   // اتشالت من الإشراف
  store.set('members/u_kid',{role:'child',name:'زياد',groupId:'g1',childId:'c1'});
  store.set('groups/g1',{name:'جروب ١'});
  store.set('groups/g2',{name:'جروب ٢'});
  store.set('groups/g1/children/c1',{name:'زياد',code:'111111',used:true,uid:'u_kid'});
  store.set('groups/g1/children/c2',{name:'سلمى',code:'222222',used:true,uid:'u_kid2'});
  store.set('groups/g2/children/c9',{name:'طفل جروب تاني',code:'999999',used:true,uid:'u_kid9'});
  store.set('groups/g2/log/u_kid9_2026-12-12_fajr',{uid:'u_kid9',childId:'c9',name:'طفل جروب تاني',groupId:'g2',prayer:'fajr',time:'05:05',date:'2026-12-12',status:'ontime'});
  env.setUser({uid:'u_sup1'});
}
const rep=(arg)=>Cloud.supReport(Object.assign({token:'u_sup1', groupId:'g1', kind:'log', format:'csv', range:'day'}, arg||{}));

(async function(){
  // ---------- تحليل الطلب ----------
  let p=Cloud.supParseRequest('ابعت السجل csv آخر أسبوع');
  ok('تحليل: سجل + csv + أسبوع', p.kind==='log' && p.format==='csv' && p.range==='week', p);
  p=Cloud.supParseRequest('عايز نسخة الغياب');
  ok('تحليل: غياب', p.kind==='absence' && p.format==='csv' && p.range==='day', p);
  p=Cloud.supParseRequest('ابعت تقرير');
  ok('تحليل: «تقرير» لوحدها = نوع مش واضح', p.kind==='', p);
  p=Cloud.supParseRequest('هات السجل والغياب');
  ok('تحليل: الاتنين مع بعض = مش واضح (مفيش تخمين)', p.kind==='', p);
  p=Cloud.supParseRequest('ابعت الغياب pdf');
  ok('تحليل: صيغة pdf بتتحلل عشان نرفضها برسالة', p.kind==='absence' && p.format==='pdf', p);

  // ---------- الصلاحية ----------
  seed();
  let r=await rep({});
  ok('مشرفة المجموعة: مسموح', r && r.ok===true && r.gid==='g1', r && {ok:r.ok, err:r.error});
  env.setUser({uid:'u_sup2'});
  r=await rep({token:'u_sup2'});
  ok('مشرفة مجموعة تانية: مرفوض', r && r.ok===false && /مش تحت إشرافك/.test(String(r.error)), r);
  env.setUser({uid:'u_supOld'});
  r=await rep({});
  ok('مشرفة اتشالت من الإشراف: مرفوض', r && r.ok===false, r);
  env.setUser({uid:'u_kid'});
  r=await rep({});
  ok('طفل: مرفوض', r && r.ok===false, r);
  env.setUser({uid:'u_owner'});
  r=await rep({token:'u_owner'});
  ok('المالك: مسموح', r && r.ok===true, r && {ok:r.ok, err:r.error});
  env.setUser({uid:'u_sup1'});
  r=await rep({groupId:'g2'});
  ok('مشرفة g1 تطلب g2: مرفوض', r && r.ok===false, r);
  r=await rep({groupId:''});
  ok('طلب من غير مجموعة: مرفوض', r && r.ok===false, r);

  seed();
  let warm=await Cloud.groupLog({token:'u_sup1',groupId:'g1',range:'day'});
  ok('initial account can read its own group', warm.ok, warm.ok);
  env.setUser({uid:'u_sup2'});
  let denied=false;
  try{ await Cloud.groupLog({token:'u_sup2',groupId:'g1',range:'day'}); }catch(e){ denied=true; }
  ok('cached group log not reused under new account', denied);
  r=await rep({});
  ok('stale requester session returns no content', r.ok===false && r.error==='session-mismatch' && !r.content,r);
  seed();
  await rep({});
  store.set('members/u_sup1',{role:'supervisor',name:'مشرفة ١',groupIds:[]});
  r=await rep({});
  ok('membership rechecked after revocation without identity change', r.ok===false && !r.content,r);
  seed();
  store.set('groups/g1/log/legacy',{name:'زياد',date:'2026-12-12',prayer:'fajr',status:'ontime'});
  r=await rep({kind:'absence'});
  ok('unique legacy name is matched when row has no ids', r.ok && !r.content.includes('"زياد","2026-12-12","الفجر"'),r.ok);
  store.set('groups/g1/children/c10',{name:'زياد',uid:'different-dummy'});
  r=await rep({kind:'absence'});
  ok('ambiguous legacy name makes absence unavailable', !r.ok && !r.content,r);
  seed();
  for(let i=0;i<2010;i++) store.set('groups/g1/log/row'+i,{name:'زياد',childId:'c1',date:'2026-12-12',prayer:'fajr'});
  r=await rep({kind:'absence'});
  ok('no silent truncation of input rows', !r.ok && !r.content,r);
  seed();
  for(let i=0;i<230;i++) store.set('groups/g1/children/extra'+i,{name:'بيانات اختبار '+i});
  r=await rep({kind:'absence'});
  ok('absence includes all rows past the old 800 row cap', r.ok && r.count>800,r.count);
  seed();

  for (const name of ['مراقب','المراقب','اسم عادي']) {
    seed();
    store.set('members/u_sup1',{role:'supervisor',name,groupIds:['g1']});
    const sent=await Cloud.supChatSend({token:'u_sup1',groupId:'g1',text:'رسالة تجريبية'});
    const saved=[...store].find(([key])=>key.startsWith('groups/g1/supchat/'))?.[1];
    ok('existing account sends with reserved label mapped only in chat', sent.ok && saved?.name===(name==='اسم عادي'?name:'عضو') && saved?.uid==='u_sup1' && store.get('members/u_sup1').name===name);
  }
  seed();

  // ---------- النوع والصيغة ----------
  r=await rep({kind:''});
  ok('نوع فاضي: مرفوض', r && r.ok===false, r);
  r=await rep({kind:'audio'});
  ok('نوع غريب: مرفوض', r && r.ok===false, r);
  r=await rep({format:'pdf'});
  ok('صيغة pdf: مرفوضة', r && r.ok===false && /مش مدعومة/.test(String(r.error)), r);
  r=await rep({format:'exe'});
  ok('صيغة exe: مرفوضة ومفيش محتوى في الرد', r && r.ok===false && !r.content, r);
  r=await rep({format:'txt'});
  ok('صيغة txt: مسموحة', r && r.ok===true && r.format==='txt' && typeof r.content==='string', r && r.ok);

  // ---------- العزل بين المجموعات ----------
  seed();
  r=await rep({});
  const csv = String(r.content||'');
  ok('مفيش أي صف من مجموعة تانية', csv.indexOf('طفل جروب تاني')<0, csv.slice(0,200));
  ok('رد السجل بيقول اسم المجموعة اللي اتطلبت (gid)', r.gid==='g1', r.gid);

  // ---------- الغياب: نفس تعريف شيت التطبيق ----------
  seed();
  // زياد سجل الفجر بس. سلمى ما سجلتش حاجة. الساعة ٨ بالليل: كل الصلوات خلصت (العشاء نهايته 23:59 → لسه).
  store.set('groups/g1/log/u_kid_2026-12-12_fajr',{uid:'u_kid',childId:'c1',name:'زياد',groupId:'g1',prayer:'fajr',time:'05:10',date:'2026-12-12',status:'ontime'});
  r=await rep({kind:'absence'});
  ok('الغياب: مسموح وبيتملى', r && r.ok===true && r.count>0, r && {ok:r.ok, err:r.error, count:r.count});
  let rows = String(r.content||'');
  ok('الغياب: مفيش «زياد» على الفجر (سجله)', rows.indexOf('"زياد","2026-12-12","الفجر"')<0, rows.slice(0,300));
  ok('الغياب: «زياد» موجود على الظهر (ما سجلهوش)', rows.indexOf('"زياد","2026-12-12","الظهر"')>-1, rows.slice(0,400));
  ok('الغياب: سلمى موجودة', rows.indexOf('سلمى')>-1, rows.slice(0,300));
  ok('الغياب: العشاء لسه ما خلصش وقته → مش غياب', rows.indexOf('"العشاء"')<0, rows.slice(-300));
  ok('الغياب: مفيش صفوف من جروب تاني', rows.indexOf('طفل جروب تاني')<0, rows.slice(0,200));

  // الساعة ٦:٤٠ الصبح: الفجر خلص (شروق ٦:٣٠) لكن الظهر لسه → الفجر بس
  FAKE = new RealDate(2026, 11, 12, 6, 40, 0);
  r=await rep({kind:'absence'});
  rows = String(r.content||'');
  ok('الغياب ٦:٤٠: الفجر غياب لسلمى', rows.indexOf('"سلمى","2026-12-12","الفجر"')>-1, rows.slice(0,300));
  ok('الغياب ٦:٤٠: الظهر لسه ما دخلش', rows.indexOf('"الظهر"')<0, rows.slice(0,300));
  FAKE = new RealDate(2026, 11, 12, 20, 0, 0);

  // ---------- رسالة التأكيد: من غير أسماء ولا روابط ----------
  ok('رسالة المراقب محلية ومفيهاش أسماء', /function supNote\(/.test(APP) && !/supBotSay/.test(APP) && !/supNote\([^)]*name/.test(APP), 'bot text');
  const botLine = (APP.match(/النسخة جاهزة عندك[^']*/)||[''])[0];
  ok('نص التأكيد فيه نوع/مدة/صيغة/عدد بس', /النسخة جاهزة عندك/.test(botLine) && !/name|اسم/.test(botLine), botLine);

  // ---------- حصر الغرفة في العميل ----------
  ok('العميل بينادي الميزة من غرفة المشرفين بس', /S\.view==='room' && S\.room===room/.test(APP) && /room\.kind==='sup' && CH\.kind==='sup'/.test(APP) && /sendName==='supChatSend'/.test(APP), 'hook');
  ok('العميل بيرفض الرد لو مش نفس المجموعة', /String\(r\.gid\|\|''\) !== String\(gid\)/.test(APP), 'gid check');

  // ---------- القواعد ----------
  const sup = RULES.slice(RULES.indexOf('match /supchat/{msgId}'), RULES.indexOf('match /people/{puid}'));
  ok('القواعد: الكتابة باسم صاحب الجلسة', /request\.resource\.data\.get\('uid', ''\) == request\.auth\.uid/.test(sup), 'uid check');
  ok('القواعد: مفيش أي مسار كتابة باسم المراقب (uid app)', !/== 'app'/.test(sup), sup.slice(0,400));
  ok('القواعد: مفيش كتابة بحقل bot في الغرفة', !/get\('bot', false\) == true/.test(sup), 'bot branch');
  ok('القواعد: المراقب لا يقرأ مستندات الشات الأصلية', /allow read: if isAdmin\(\) \|\| isSupOf\(gid\);/.test(sup), 'read');
  ok('السيرفر بيرفض أي محاولة كتابة باسم المراقب', /رسالة المراقب محلية/.test(CLOUD), 'server bot');

  // ---------- دفاعي: نسبة الرسائل للمراقب ----------
  const chatSec = RULES.slice(RULES.indexOf('match /chat/{msgId}'), RULES.indexOf('match /supchat/{msgId}'));
  const dmSec = RULES.slice(RULES.indexOf('match /msgs/{msgId}'), RULES.indexOf('match /inbox/{uid}'));
  [['الغرفة', chatSec], ['الخاص', dmSec], ['غرفة المشرفين', sup]].forEach(function(pair){
    const nm = pair[0], sec = pair[1];
    ok('قواعد '+nm+': رسالة مستخدم ممنوعة من علامة bot', /get\('bot', false\) == false/.test(sec), nm);
    ok('قواعد '+nm+': رسالة مستخدم ممنوعة من اسم «مراقب»', /get\('name', ''\) != 'مراقب'/.test(sec), nm);
  });
  ok('الواجهة ما تثقش في علامة bot من مستخدم', /var bot = LOCAL_MONITOR_MESSAGES\.has\(m\)/.test(APP), 'ui bot gate');

  // ---------- دفاعي: CSV injection ----------
  seed();
  store.set('groups/g1/children/c1',{name:'=cmd|calc',code:'111111',used:true,uid:'u_kid'});
  store.set('groups/g1/log/u_kid_2026-12-12_fajr',{uid:'u_kid',childId:'c1',name:'=cmd|calc',groupId:'g1',prayer:'fajr',time:'05:10',date:'2026-12-12',status:'ontime'});
  env.setUser({uid:'u_sup1'});
  r = await rep({});
  ok('CSV: خلية بتبدأ بـ = بتتسبق بـ \' (مش صيغة)', String(r.content||'').indexOf('"\'=cmd|calc"')>-1, String(r.content||'').slice(0,160));

  // حالات دفاعية على مساري التصدير مع بعض: السيرفر (supCsv) والتطبيق (csvCell)
  const CASES = [
    ['=1+1', true], ['  =1+1', true], ['\t=1+1', true], ['\u00a0=1+1', true],
    ['\u200b=1+1', true], ['＝1+1', true], ['＋1', true], ['−1', true], ['—1', true], ['@SUM(A1)', true], ['+1', true],
    ['أحمد', false], ['زياد محمد', false], ['05:10', false], ['12:00', false], ['في الوقت', false], ['', false]
  ];
  // نستخرج csvText/csvCell من app.html ونشغّلها فعليًا (مش فحص نصي)
  const src = APP.slice(APP.indexOf('var CSV_FORMULA_HEAD'), APP.indexOf('function buildLogCsv(){'));
  const appCsv = new Function(src + '; return {csvText: csvText, csvCell: csvCell};')();
  CASES.forEach(function(c){
    const v = c[0], risky = c[1];
    const got = appCsv.csvText(v);
    const okApp = risky ? got.indexOf("'")===0 : got===v;
    ok('CSV التطبيق: ' + JSON.stringify(v) + (risky?' يتعامل كنص':' يفضل زي ما هو'), okApp, got);
  });
  // والسيرفر: نمرّر نفس القيم كأسماء أطفال ونتأكد من نفس السلوك
  for (const c of CASES){
    const v = c[0], risky = c[1];
    if (!v) continue;
    seed();
    store.set('groups/g1/children/c1',{name:v,code:'111111',used:true,uid:'u_kid'});
    store.set('groups/g1/log/u_kid_2026-12-12_fajr',{uid:'u_kid',childId:'c1',name:v,groupId:'g1',prayer:'fajr',time:'05:10',date:'2026-12-12',status:'ontime'});
    env.setUser({uid:'u_sup1'});
    const rr = await rep({});
    const line = String(rr.content||'').split('\r\n')[1] || '';
    const first = line.slice(0, line.indexOf('","')+1);
    const wanted = risky ? '"\'' + v.replace(/"/g,'""') + '"' : '"' + v.replace(/"/g,'""') + '"';
    ok('CSV السيرفر: ' + JSON.stringify(v), first===wanted, {got:first, wanted:wanted});
  }

  // ---------- دفاعي: حد الميديا متطابق ----------
  ok('الميديا: القواعد ترفض من ٨٠٠٠٠٠', /size\(\) < 800000/.test(RULES), 'rules limit');
  ok('الميديا: العميل يرفض من نفس الحد (>=)', /\.length >= 800000/.test(CLOUD) && !/\.length > 800000/.test(CLOUD), 'client limit');

  console.log('\n== sup report (المراقب في غرفة المشرفين): '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
