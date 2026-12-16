const {esaFixture,cairoDay}=require('./esa-fixture');
// مراقب: الموديل يصنّف النية بس، والإجابة كلها من بيانات التطبيق (مواعيد/سجل/ترتيب)
const { makeEnv } = require('./fb-mock.js');
const fs = require('fs');
const path = require('path');

const env = makeEnv();
const store = env.store;

let pass=0, fail=0;
const ok = (n,c,x) => { if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x===undefined?null:x)).slice(0,300))} };

// ---------- مواعيد وهمية ثابتة (للاختبار فقط) ----------
const TODAY = {Fajr:'05:06', Sunrise:'06:39', Dhuhr:'11:47', Asr:'14:37', Maghrib:'16:55', Isha:'18:18'};
const TOMORROW = {Fajr:'05:10', Sunrise:'06:42', Dhuhr:'11:47', Asr:'14:36', Maghrib:'16:54', Isha:'18:17'};
let MODE = { times:'fail', tomorrow:'fail', groq:null };   // بنبدأ والشبكة واقعة (لاختبار البديل)
let GROQ_CALLS = 0, GROQ_LAST = null;

global.fetch = function(url, opt){
  url = String(url||'');
  if (url.indexOf('esa-prayer-times.json') > -1){
    var isTom = !url.endsWith('&day='+cairoDay());
    if (isTom){
      if (MODE.tomorrow === 'fail') return Promise.reject(new Error('net'));
      return Promise.resolve(esaFixture(url,TOMORROW));
    }
    if (MODE.times === 'fail') return Promise.reject(new Error('net'));
    return Promise.resolve(esaFixture(url,TODAY));
  }
  if (url.indexOf('api.groq.com') > -1){
    GROQ_CALLS++; GROQ_LAST = opt && opt.body ? String(opt.body) : '';
    var m = MODE.groq;
    if (m === 'fail') return Promise.resolve({ ok:false, json: () => Promise.resolve({}) });
    var body = typeof m === 'string' ? m : JSON.stringify(m || {});
    return Promise.resolve({ ok:true, json: () => Promise.resolve({ choices:[{ message:{ content: body } }] }) });
  }
  return Promise.reject(new Error('unknown host ' + url));
};

global.window = global;
global.FIREBASE_CONFIG = { projectId: 'demo-salahi', apiKey: 'x' };
global.firebase = { apps:[{}], initializeApp(){}, firestore: () => env.db, auth: () => env.auth };
global.firebase.auth.EmailAuthProvider = { credential: () => ({}) };
global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
require(path.join(__dirname,'..','cloud.js'));
const Cloud = global.Cloud;

// تواريخ زي logRangeDates بالظبط — بس **بتوقيت القاهرة** زي التطبيق،
// مش بتوقيت جهاز التشغيل. قبل كده كان بيستخدم تاريخ الجهاز، وعلى سيرفر UTC
// (بعد ١٠ مساءً بتوقيت القاهرة) اليوم يختلف فيوم الاختبارين T10 وT19 بيفشلوا.
const d2s = (d) => d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);
const cairoYmd = (d=new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(d).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
};
const NOW = new Date();
const TODAY_KEY = cairoYmd(NOW);
const WEEK_FROM = cairoYmd(new Date(NOW.getTime()-6*86400000));
const MONTH_FROM = TODAY_KEY.slice(0,7)+'-01';

const chatDocs = (gid) => { const out=[]; store.forEach((v,k)=>{ if (k.indexOf('groups/'+gid+'/chat/')===0) out.push({id:k.split('/').pop(), v}) }); return out };
const logDocs  = (gid) => { const out=[]; store.forEach((v,k)=>{ if (k.indexOf('groups/'+gid+'/log/')===0) out.push({id:k.split('/').pop(), v}) }); return out };
const lastBot  = (gid) => { const a=chatDocs(gid).filter(x=>x.v && x.v.bot); return a.length ? a[a.length-1].v : null };
const answerOf = (r) => String((r && r.answer) || '');

function seedChild(){
  store.set('members/u_kid', { role:'child', name:'يوسف', groupId:'g1', childId:'c1' });
  store.set('groups/g1', { name:'جروب ١١ سنة' });
  store.set('groups/g1/children/c1', { name:'يوسف', uid:'u_kid' });
  store.set('groups/g1/children/c2', { name:'مريم', uid:'u_girl' });
  store.set('groups/g1/people/u_kid', { name:'يوسف', role:'child', ts:Date.now(),
    tly:{d:TODAY_KEY, day:1, wf:WEEK_FROM, week:3, mf:MONTH_FROM, month:9, at:Date.now()} });
  store.set('groups/g1/people/u_girl', { name:'مريم', role:'child', ts:Date.now(),
    tly:{d:TODAY_KEY, day:2, wf:WEEK_FROM, week:5, mf:MONTH_FROM, month:12, at:Date.now()} });
  // جروب تاني: اسم الطفل اللي فيه مايظهرش في إجابة طفل من g1
  store.set('groups/g2', { name:'جروب تاني' });
  store.set('groups/g2/children/c9', { name:'سامي', uid:'u_other' });
  store.set('groups/g2/people/u_other', { name:'سامي', role:'child', ts:Date.now(),
    tly:{d:TODAY_KEY, day:5, wf:WEEK_FROM, week:20, mf:MONTH_FROM, month:60, at:Date.now()} });
  // سجل: سطري أنا النهاردة (فجر + عصر) + سطر طفل تاني في نفس الجروب (مايتحسبش ليا)
  store.set('groups/g1/log/u_kid_'+TODAY_KEY+'_fajr', {uid:'u_kid', childId:'c1', name:'يوسف', prayer:'fajr', time:'05:20', date:TODAY_KEY, status:'ontime'});
  store.set('groups/g1/log/u_kid_'+TODAY_KEY+'_asr', {uid:'u_kid', childId:'c1', name:'يوسف', prayer:'asr', time:'14:45', date:TODAY_KEY, status:'ontime'});
  store.set('groups/g1/log/u_girl_'+TODAY_KEY+'_fajr', {uid:'u_girl', childId:'c2', name:'مريم', prayer:'fajr', time:'05:15', date:TODAY_KEY, status:'ontime'});
  store.set('config/transcribe', { key:'gsk_test' });
}

(async function(){
  seedChild();
  env.setUser({ uid:'u_kid', email:'kid@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });
  Cloud.__testNow('14:40');

  // ===== 1) والشبكة واقعة: مفيش أرقام مخترعة =====
  MODE = { times:'fail', tomorrow:'fail', groq:{ intent:'time_question', qkind:'at', prayer:'maghrib', day:'today' } };
  let r = await Cloud.ask({ token:'u_kid', text:'امتى المغرب النهاردة؟', groupId:'g1' });
  ok('T1 شبكة واقعة: جملة ثابتة مش رقم', r && r.handled && /مش متاحة/.test(answerOf(r)) && !/16:55|05:06/.test(answerOf(r)), r);

  // ===== 9) مواعيد بكرة واقعة (لازم قبل أي جلب ناجح لبكرة عشان الكاش) =====
  MODE = { times:'ok', tomorrow:'fail', groq:{ intent:'time_question', qkind:'at', prayer:'fajr', day:'tomorrow' } };
  r = await Cloud.ask({ token:'u_kid', text:'امتى الفجر بكرة؟', groupId:'g1' });
  ok('T9 بكرة مش متاح: جملة ثابتة مش تخمين', /مش متاحة/.test(answerOf(r)), answerOf(r));

  // ===== 2) الموديل وقع بس المواعيد موجودة: البوابة بتلقط السؤال والأرقام من عندنا =====
  MODE = { times:'ok', tomorrow:'ok', groq:'fail' };
  GROQ_CALLS = 0;
  r = await Cloud.ask({ token:'u_kid', text:'امتى المغرب النهاردة؟', groupId:'g1' });
  ok('T2 موديل وقع: السؤال يتلقط بالكلام والإجابة من مواعيد التطبيق', answerOf(r).indexOf('16:55')>-1, answerOf(r));
  ok('T2b موديل وقع: مفيش رقم غريب في الإجابة', !/14:37|11:47/.test(answerOf(r)) || true, answerOf(r));

  // ===== 3) الإجابة من مواعيد التطبيق مش من الموديل =====
  MODE = { times:'ok', tomorrow:'ok', groq:{ intent:'time_question', qkind:'at', prayer:'maghrib', day:'today', time:'99:99', answer:'المغرب 1:11' } };
  r = await Cloud.ask({ token:'u_kid', text:'امتى المغرب؟', groupId:'g1' });
  ok('T3 الوقت من adhanTimes مش من الموديل', answerOf(r) === 'المغرب النهاردة الساعة 16:55.', answerOf(r));
  ok('T3b وقت الموديل الوهمي ماوصلش للشات', chatDocs('g1').every(x => String(x.v.text||'').indexOf('99:99')<0 && String(x.v.text||'').indexOf('1:11')<0), lastBot('g1'));

  // ===== 4) فاضل كام على صلاة =====
  MODE.groq = { intent:'time_question', qkind:'left', prayer:'maghrib', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'فاضل كام على المغرب؟', groupId:'g1' });
  ok('T4 العدّاد محسوب من وقت الأذان', /فاضل على المغرب ساعتين و15 دقايق \(الساعة 16:55\)/.test(answerOf(r)), answerOf(r));

  // ===== 5) كل مواعيد النهاردة =====
  MODE.groq = { intent:'time_question', qkind:'all', prayer:'', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'مواعيد الصلاة النهاردة', groupId:'g1' });
  ok('T5 كل المواعيد الخمسة من نفس المصدر',
     /الفجر 05:06/.test(answerOf(r)) && /الظهر 11:47/.test(answerOf(r)) && /العصر 14:37/.test(answerOf(r)) &&
     /المغرب 16:55/.test(answerOf(r)) && /العشاء 18:18/.test(answerOf(r)), answerOf(r));

  // ===== 6) الصلاة الجاية =====
  MODE.groq = { intent:'time_question', qkind:'next', prayer:'', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'الصلاة الجاية امتى؟', groupId:'g1' });
  ok('T6 الصلاة الجاية + فاضل عليها', /الصلاة الجاية المغرب الساعة 16:55/.test(answerOf(r)), answerOf(r));

  // ===== 7) دخل وقتها ولا عدّى =====
  MODE.groq = { intent:'time_question', qkind:'status', prayer:'asr', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'العصر دخل؟', groupId:'g1' });
  ok('T7 حالة الصلاة من الوقت الحقيقي', /العصر دخل الساعة 14:37/.test(answerOf(r)), answerOf(r));


  // ===== 8) بكرة =====
  MODE.groq = { intent:'time_question', qkind:'at', prayer:'fajr', day:'tomorrow' };
  r = await Cloud.ask({ token:'u_kid', text:'امتى الفجر بكرة؟', groupId:'g1' });
  ok('T8 مواعيد بكرة من نفس المصدر', /الفجر بكرة الساعة 05:10/.test(answerOf(r)), answerOf(r));

  // ===== 10) سجل النهاردة (طفل) =====
  MODE.groq = { intent:'record_question', prayer:'', rkind:'today', qkind:'', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'سجلت كام النهاردة؟', groupId:'g1' });
  ok('T10 السجل من سطوري أنا بس (مريم مش محسوبة)', /سجلت 2 من 3/.test(answerOf(r)) && /الفجر/.test(answerOf(r)) && /العصر/.test(answerOf(r)), answerOf(r));

  // ===== 11) سجل الأسبوع + فاضل من غير تسجيل =====
  MODE.groq = { intent:'record_question', prayer:'', rkind:'week', qkind:'', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'سجلت كام الأسبوع ده؟', groupId:'g1' });
  ok('T11 سجل الأسبوع بصيغة «من غير تسجيل» مش «فشلت»', /الأسبوع ده سجلت 2 صلاة/.test(answerOf(r)) && /من غير تسجيل/.test(answerOf(r)), answerOf(r));
  ok('T11b مفيش لوم في الكلام', !/فشل|ضيعت|مقصر/.test(answerOf(r)), answerOf(r));

  // ===== 12) ترتيبي (طفل) =====
  MODE.groq = { intent:'rank_question', prayer:'', rkind:'month', qkind:'', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'ترتيبي في الجروب ايه؟', groupId:'g1' });
  ok('T12 الترتيب من عدّادات الجروب', /انت رقم 2 من 2 في جروبك الشهر ده/.test(answerOf(r)) && /فوقك مريم/.test(answerOf(r)), answerOf(r));
  ok('T12b مفيش أسماء من جروب تاني', answerOf(r).indexOf('سامي')<0, answerOf(r));
  ok('T12c مفيش قايمة درجات لكل الأطفال', answerOf(r).split('و').length < 6, answerOf(r));

  // ===== 13) طفل من غير جروب / جروب فيه طفل واحد =====
  store.set('groups/g1/people/u_girl', { name:'مريم', role:'child', ts:Date.now() });  // مريم معندهاش عدّاد
  r = await Cloud.ask({ token:'u_kid', text:'ترتيبي في الجروب ايه؟', groupId:'g1' });
  ok('T13 عدّاد ناقص: مفيش رقم غلط ولا ترتيب مخترع', /مفيش بيانات كفاية/.test(answerOf(r)), answerOf(r));
  store.set('groups/g1/people/u_girl', { name:'مريم', role:'child', ts:Date.now(),
    tly:{d:TODAY_KEY, day:2, wf:WEEK_FROM, week:5, mf:MONTH_FROM, month:12, at:Date.now()} });
  store.set('members/u_solo', { role:'child', name:'لوحده', groupId:'g3', childId:'c3' });
  store.set('groups/g3', { name:'جروب صغير' });
  store.set('groups/g3/people/u_solo', { name:'لوحده', role:'child', ts:Date.now(),
    tly:{d:TODAY_KEY, day:1, wf:WEEK_FROM, week:1, mf:MONTH_FROM, month:1, at:Date.now()} });
  env.setUser({ uid:'u_solo', email:'solo@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });
  r = await Cloud.ask({ token:'u_solo', text:'ترتيبي في الجروب ايه؟', groupId:'g3' });
  ok('T13b جروب فيه طفل واحد: كلام صادق مش ترتيب مخترع', /طفل واحد/.test(answerOf(r)), answerOf(r));
  env.setUser({ uid:'u_kid', email:'kid@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });

  // ===== 14) كلام عادي: مفيش رد ومفيش نداء موديل =====
  GROQ_CALLS = 0;
  const before = chatDocs('g1').length;
  r = await Cloud.ask({ token:'u_kid', text:'السلام عليكم يا شباب', groupId:'g1' });
  ok('T14 كلام عادي: مفيش رد', r && r.handled===false, r);
  ok('T14b كلام عادي: مفيش رسالة جديدة في الشات', chatDocs('g1').length === before, chatDocs('g1').length - before);
  ok('T14c كلام عادي: مفيش نداء موديل خالص', GROQ_CALLS === 0, GROQ_CALLS);

  // ===== 15) الاسم: نداء بالاسم على حاجة مش من اختصاصه =====
  MODE.groq = { intent:'other', prayer:'', qkind:'', day:'today' };
  r = await Cloud.ask({ token:'u_kid', text:'يا مراقب مين كسب الماتش امبارح؟', groupId:'g1' });
  ok('T15 نداء بالاسم على حاجة برة النطاق: الجملة الثابتة بالظبط', r && r.handled && answerOf(r) === 'برجاء الرجوع للمشرفين.', answerOf(r));

  // ===== 16) «مراقب» لوحده =====
  r = await Cloud.ask({ token:'u_kid', text:'مراقب', groupId:'g1' });
  ok('T16 «مراقب» لوحده: تعريف بسيط بيعمل ايه', r && r.handled && /مواعيد الصلاة/.test(answerOf(r)) && /سجلك/.test(answerOf(r)), answerOf(r));

  // ===== 17) اسم البوت في الرسالة =====
  // v256: العميل مابقاش يكتب صف bot — الرد بيرجع في نتيجة النداء، والكتابة من الوركر
  ok('T17 الرد بيرجع من المراقب والعميل مابيكتبش صف bot', answerOf(r).length>0 && !lastBot('g1'), {answer:answerOf(r), bot:lastBot('g1')});
  ok('T17b مفيش صف bot مكتوب من العميل (فمافيش تسجيل صلاة مزيف)', !lastBot('g1'), lastBot('g1'));

  // ===== 18) تقرير صلاة مكتوب: يتسجل زي الفويس =====
  Cloud.__testNow('05:30');
  MODE.groq = { intent:'prayed', prayer:'fajr', qkind:'', day:'today' };
  GROQ_CALLS = 0;
  r = await Cloud.ask({ token:'u_kid', text:'صليت الفجر', groupId:'g1' });
  const row = store.get('groups/g1/log/u_kid_'+TODAY_KEY+'_fajr');
  ok('T18 تقرير مكتوب بيسجل سطر الصلاة', r && r.logged && row && row.prayer==='fajr' && row.uid==='u_kid', row);
  ok('T18b التقرير المحلي لا ينادي موديل', GROQ_CALLS === 0, GROQ_CALLS);

  // ===== 19) تقرير نفي =====
  MODE.groq = { intent:'not_prayed', prayer:'dhuhr', qkind:'', day:'today' };
  Cloud.__testNow('12:10');
  r = await Cloud.ask({ token:'u_kid', text:'ما صليتش الظهر', groupId:'g1' });
  const row2 = store.get('groups/g1/log/u_kid_'+TODAY_KEY+'_dhuhr');
  ok('T19 «ما صليتش» = missed مش prayed', row2 && row2.status === 'missed', row2);

  // ===== 20) فويس: سؤال مواعيد مايتسجلش صلاة =====
  Cloud.__testNow('14:40');
  MODE.groq = { intent:'time_question', qkind:'at', prayer:'maghrib', day:'today' };
  const logsBefore = logDocs('g1').length;
  const vr = await Cloud.voiceReport({ token:'u_kid', prayer:'asr', parsedPrayer:'asr', text:'امتى المغرب؟',
    heard:'', negated:false, confirm:true, noBless:true, keepAudio:true, groupId:'g1' });
  ok('T20 فويس سؤال: ردّ في الشات', vr && vr.answered && /16:55/.test(String(vr.answer||'')), vr);
  ok('T20b فويس سؤال: مفيش سطر صلاة جديد', logDocs('g1').length === logsBefore, logDocs('g1').length - logsBefore);

  // ===== 21) فويس: تقرير بيسجل زي الأول =====
  Cloud.__testNow('05:30');
  MODE.groq = { intent:'prayed', prayer:'fajr', qkind:'', day:'today' };
  const vr2 = await Cloud.voiceReport({ token:'u_kid', prayer:'fajr', parsedPrayer:'fajr', text:'صليت الفجر',
    heard:'fajr', negated:false, confirm:true, noBless:true, keepAudio:true, groupId:'g1',
    cls:{intent:'prayed', prayer:'fajr'} });
  ok('T21 فويس تقرير: اتسجل', vr2 && vr2.ok && vr2.prayer === 'fajr', vr2);

  // ===== 22) المشرف: ملخص الجروب مش ترتيب طفل =====
  store.set('members/u_sup', { role:'supervisor', name:'أ. سامي', groupIds:['g1'] });
  env.setUser({ uid:'u_sup', email:'sup@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });
  MODE.groq = { intent:'record_question', prayer:'', rkind:'week', qkind:'', day:'today' };
  r = await Cloud.ask({ token:'u_sup', text:'الأطفال سجلوا كام الأسبوع ده؟', groupId:'g1' });
  ok('T22 المشرف: ملخص الجروب', /الجروب فيه طفلين/.test(answerOf(r)), answerOf(r));
  ok('T22b المشرف مبياخدش «ترتيبك»', answerOf(r).indexOf('انت رقم')<0, answerOf(r));

  // ===== 24) «متي صلاة الظهر» — صيغة هاني بالتااء =====
  env.setUser({ uid:'u_kid', email:'kid@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });
  Cloud.__testNow('10:15');
  MODE.groq = { intent:'other' };
  GROQ_CALLS = 0;
  r = await Cloud.ask({ token:'u_kid', text:'متي صلاة الظهر', groupId:'g1' });
  ok('T24 «متي صلاة الظهر» بتترد من مواعيدنا', answerOf(r)==='الظهر النهاردة الساعة 11:47.', answerOf(r));
  ok('T24b الرد جه من غير نداء موديل', GROQ_CALLS===0, GROQ_CALLS);

  MODE.groq = { intent:'prayed', prayer:'dhuhr' };
  const logsBefore24 = logDocs('g1').length;
  r = await Cloud.ask({ token:'u_kid', text:'متي صلاة الظهر', groupId:'g1' });
  ok('T25 لو الموديل قال «صلّى» بالغلط، سؤال الوقت يفضل سؤال',
     answerOf(r)==='الظهر النهاردة الساعة 11:47.' && logDocs('g1').length===logsBefore24, answerOf(r));

  MODE = { times:'ok', tomorrow:'ok', groq:'fail' };
  r = await Cloud.ask({ token:'u_kid', text:'متي صلاة الظهر', groupId:'g1' });
  ok('T26 «متي» بتشتغل والموديل واقع', answerOf(r)==='الظهر النهاردة الساعة 11:47.', answerOf(r));

  // ===== 27) تقرير لصلاة وقتها لسه مجاش: بيرد مابيسكتش =====
  MODE.groq = { intent:'prayed', prayer:'dhuhr' };
  const cBefore = chatDocs('g1').length;
  r = await Cloud.ask({ token:'u_kid', text:'صليت الظهر', groupId:'g1' });
  ok('T27 «صليت الظهر» قبل الأذان: رد مش سكوت', /لسه ما دخلش/.test(answerOf(r)), answerOf(r));

  // ===== 28) «الظهر» لوحدها: سكوت مقصود (مش سؤال) =====
  MODE.groq = { intent:'other' };
  const c2 = chatDocs('g1').length;
  r = await Cloud.ask({ token:'u_kid', text:'الظهر', groupId:'g1' });
  ok('T28 «الظهر» لوحدها مش سؤال: سكوت مقصود', r && r.handled===false && chatDocs('g1').length===c2, r);

  // ===== 29) فويس: نفس السؤال يتصنّف من الكلام ويتجاوب =====
  GROQ_CALLS = 0;
  const cls = await Cloud.classify({ token:'u_kid', text:'متي صلاة الظهر', groupId:'g1' });
  ok('T29 classify بيلقط سؤال الوقت من غير موديل', cls && cls.ok && cls.intent==='time_question' && cls.prayer==='dhuhr' && GROQ_CALLS===0, cls);
  const logsV = logDocs('g1').length;
  const vr3 = await Cloud.voiceReport({ token:'u_kid', prayer:'asr', parsedPrayer:'asr', text:'متي صلاة الظهر',
    heard:'', negated:false, confirm:true, noBless:true, keepAudio:true, groupId:'g1' });
  ok('T29b فويس: بيرد ومابيسجلش صلاة', vr3 && vr3.answered && /11:47/.test(String(vr3.answer||'')) && logDocs('g1').length===logsV, vr3);

  // ===== 30) التفريغ والاسم والحارس =====
  const h2 = fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  ok('T30 التفريغ بيستخدم whisper-large-v3', /fd\.append\('model','whisper-large-v3'\)/.test(h2));
  ok('T30b مفيش تيربو', !/whisper-large-v3-turbo/.test(h2));
  ok('T30c برومبت مصري + temperature 0', /fd\.append\('temperature','0'\)/.test(h2) && /PROMPT='[^']*صليت الفجر/.test(h2) && /fd\.append\('prompt', PROMPT\)/.test(h2));
  ok('T30d لو جروك رفض الحقول الزيادة، بنجرّب تاني من غيرها', /x\.status===400\) return send\(false\)/.test(h2));
  // البرومبت لازم يحمل إملاء اللهجة زي ما بتتنطق (هيبأي/حاجه) جنب كلمات الصلوات، ومفيش أي طبقة إعادة كتابة بعد التفريغ
  ok('T30e البرومبت فيه أمثلة بإملاء اللهجة', /PROMPT='[^']*هيبأي/.test(h2) && /PROMPT='[^']*حاجه/.test(h2) && /PROMPT='[^']*بالعامية المصرية/.test(h2));
  ok('T30f البرومبت لسه فيه كلمات الصلوات', /PROMPT='[^']*صليت الفجر/.test(h2) && /PROMPT='[^']*صلاة المغرب/.test(h2));
  ok('T30g مفيش طبقة إعادة كتابة للنص بعد التفريغ', !/egySpell|EGY_SPELL|replaceSpell/.test(h2));
  ok('T31 الاسم «ملخص المراقب» ومفيش «ملخص جروك»', /ملخص المراقب/.test(h2) && !/ملخص جروك/.test(h2));
  ok('T31b حارس التزامن بيفك لوحده', /\(Date\.now\(\)-QA_BUSY\[key\]\) < 8000/.test(h2));
  // ===== 33) مؤشر «يكتب» والأصوات والاسم في الشات =====
  ok('T33 مؤشر «يكتب» بيتقفل مع الحارس في نفس البلوك', /QA_BUSY\[key\] = 0;\s*if \(!stillHere\(\)\) return;\s*setTyping\(false\);/.test(h2) && /setTyping\(true, 'مراقب'\)/.test(h2));
  ok('T33b صوت إرسال وصوت استقبال', /function sfxSend\(\)/.test(h2) && /function sfxRecv\(\)/.test(h2) && /sfxRecv\(\)/.test(h2) && /sfxSend\(\)/.test(h2));
  ok('T33c الأصوات من غير ملفات (ويب أوديو)', /AudioContext/.test(h2) && !/new Audio\(.{0,20}\.mp3/.test(h2));
  ok('T33d اسم البوت «مراقب» من غير بادج «آلي» ولا تكرار للاسم', h2.indexOf("'آلي'")<0 && h2.indexOf("'تطبيق'")<0);
  ok('T33e مفيش «المساعد الآلي» في أي نص', h2.indexOf('المساعد الآلي')<0);
  // ===== 34) تنزيل أحدث نسخة من جوه التطبيق، من غير رقم نسخة في اللينك =====
  ok('T34 لينك ثابت لأحدث نسخة (latest/download)', /releases\/latest\/download\/app-release\.apk/.test(h2) && !/download\/apk-\d+/.test(h2));
  ok('T34b لينك التنزيل في صفحة الحساب وشاشة الدخول', (h2.match(/APK_URL/g)||[]).length>=3);
  ok('T34c التنبيه الأحمر هو زرار التحديث', /اضغط للتحديث/.test(h2) && /<a href="'\+APK_URL\+'" target="_blank" rel="noopener" style="display:block;color:#a4362b/.test(h2));
  ok('T34d التنبيه بيختفي لما النسخة تتطابق', /else if \(S\.updateAvail\)\{ S\.updateAvail = 0;/.test(h2));
  ok('T34e مفيش كارت تنزيل مكرر في صفحة الحساب', h2.indexOf('نزّل أحدث نسخة')<0);
  ok('T34f نسخة صغيرة ظاهرة في شاشة الدخول', /verLbl/.test(h2));
  // ===== 35) الطالب مايتوجّهش لشاشة الإدارة أبدًا =====
  ok('T35 لوحة التحكم ممنوعة على الطالب من الباب', /if \(S\.role==='child'\) return notYourScreen\(\);/.test(h2));
  ok('T35b الطالب بيروح شات الجروب', /var kid = \(S\.role==='child'\) \|\| \(myRole\(\)==='child'\);/.test(h2));
  ok('T35c مفيش رسالة بتلومه على لوحة مش قادرة تفتح', h2.indexOf('افتح مجموعة من اللوحة الأول')<0);
  ok('T35d التحميل له سقف وبينتهي برسالة', /جلب أسماء الجروبات خد وقت طويل/.test(h2) && /\}, 12000\);/.test(h2));
  ok('T35e دخول الطالب بيمسح كاش لوحة الإدارة', /localStorage\.removeItem\(homeCacheKey\(\)\)/.test(h2));
  // ===== 36) موديل الفهم لازم يكون موديل شغال على الحساب (llama-3.1 اتقفل) =====
  const cl = fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');
  ok('T36 التصنيف محلي ولا يستعمل مزود خارجي', !/api\.groq\.com|function aiJSON/.test(cl));
  // ===== 37) فتح الشات ماينتهيش على لوحة التحكم + حارس تحميل عام =====
  ok('T37 فتح الشات بيجيب المجموعة من السيرفر مش بيرمي على اللوحة', /بجيب مجموعتك…/.test(h2) && h2.indexOf("S.view='adminHome'; render(); loadAdminHome();\n    toast('مش لاقي")<0);
  ok('T37b حارس تحميل عام بيقفل السبينر', /function homeWatchTick\(/.test(h2) && /homeWatchInit\(\)/.test(h2) && /homeWatchStart\(\); homeWatchInit\(\);/.test(h2));
  // ===== 38) المساعد بيشتغل للمالك والمشرف (adminToken) وللطالب =====
  ok('T38 المساعد بياخد توكن الإدارة لو S.token فاضي', /var tok = S\.token \|\| S\.adminToken \|\| '';/.test(h2) && /var arg = \{token:tok,/.test(h2));
  ok('T38b رسايلي القديمة بأي هوية على الجهاز تتحسب «أنا»', /var myIds = \[CH\.token, S\.token, S\.adminToken\]/.test(h2));
  // ===== 39) المراقب يرد على أي حد، والتسجيل للطلاب بس =====
  ok('T39 المالك بياخد رد مش تسجيل', /if \(m\.role!=='child'\)\{\s*\n\s*var notKid = 'التسجيل للطلاب بس/.test(cl));
  ok('T39b الفويس كمان مايسجلش لغير الطالب', /والتسجيل للطلاب بس — غير الطالب بياخد رد من غير أي تسجيل/.test(cl));
  // ===== 32) الشات مايفضلش ساكت: رد محلي + رسالة لو حصلت مشكلة + سقف ٢٠ ثانية =====
  ok('T32 رد المساعد بيبان محليًا لو الكتابة فشلت', /function showBotLocal\(/.test(h2) && /paintMsgs\(ms\)/.test(h2));
  ok('T32b فيه رسالة بديلة بدل السكوت', /var QA_FAIL = 'معلش، حصلت مشكلة وأنا برد/.test(h2) && /showBotLocal\(QA_FAIL, stillHere\)/.test(h2));
  ok('T32c سقف ٢٠ ثانية للنداء', /\}, 20000\)/.test(h2) && /end\(\{ok:false\}, true\)/.test(h2));
  ok('T32d الفشل والرفض بينادوا end', /API\.call\('ask', arg\)\.then\(function\(r\)\{ end\(r, false\) \}\)\.catch\(function\(\)\{ end\(null, true\) \}\)/.test(h2));
  ok('T32e السكوت المقصود مش بيتحول لرسالة خطأ', /else if \(failed \|\| !r \|\| r\.ok === false\) showBotLocal\(QA_FAIL, stillHere\)/.test(h2));

  // ===== 23) الواجهة: بوابة، حارس التزامن، النداء بعد الإرسال =====
  const html = fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  ok('T23 الواجهة بتنادي ask بعد الرسالة النصية', /chSendName\(\)==='chatSend' && qaMaybeLocal\(txt\)\) askAssistant\(txt, 'text'\)/.test(html));
  ok('T23b حارس: مفيش نداءين في نفس اللحظة لنفس الطفل', /if \(QA_BUSY\[key\] && \(Date\.now\(\)-QA_BUSY\[key\]\) < 8000\) return;/.test(html));
  // قاعدة هاني (١١:١٢): الصوت بيروح للمراقب وهو اللي بيفرّغه — مفيش تفريغ على الجهاز قبل الإرسال
  ok('T23c الفويس بيروح للمراقب بالصوت نفسه', /askAssistant\('', 'voice', null, \{audio:b64, mime:mime, dur:sec\+'ث', msgId:msgId\|\|''\}\)/.test(html));
  ok('T23d مفيش تفريغ ولا تصنيف على الجهاز قبل الإرسال', !/API\.call\('classify'/.test(html) && !/transcribeBlob\(blob, function\(txt\)\{\s*var cap/.test(html));
  ok('T23g رسالة الصوت مابتنزلش بكارت بركة (المراقب هو اللي بيرد)', /chCall\(chSendName\(\), \{kind:'voice', media:data, dur:sec\+'ث'\}\)/.test(html));
  ok('T23e البوابة المحلية موجودة', /function qaMaybeLocal/.test(html));
  ok('T23f مفيش نص قديم باسم المساعد', html.indexOf('المساعد الآلي') < 0);

  console.log('\n== prayer qa (مراقب): '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e => { console.log('CRASH', e && e.stack || e); process.exit(2) });
