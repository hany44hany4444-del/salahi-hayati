const {esaFixture,cairoDay}=require('./esa-fixture');
// باج v237: فويس سؤال عن المغرب اتسجل في سجل صلاة الظهر.
// القاعدة: السؤال عمره ما يبقى تسجيل، والتسجيل لازم يبدأ بفعل تسجيل صريح.
const { makeEnv } = require('./fb-mock.js');
const fs = require('fs'), path = require('path');
const env = makeEnv(); const store = env.store;
let pass=0, fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x===undefined?null:x)).slice(0,300))} };

const TODAY = {Fajr:'05:06', Sunrise:'06:39', Dhuhr:'11:47', Asr:'14:37', Maghrib:'16:55', Isha:'18:18'};
const TOMORROW = {Fajr:'05:10', Sunrise:'06:42', Dhuhr:'11:47', Asr:'14:36', Maghrib:'16:54', Isha:'18:17'};
let GROQ = { intent:'other' };
global.fetch = function(url){
  url = String(url||'');
  if (url.indexOf('esa-prayer-times.json') > -1){
    const t = !url.endsWith('&day='+cairoDay()) ? TOMORROW : TODAY;
    return Promise.resolve(esaFixture(url,t));
  }
  if (url.indexOf('api.groq.com') > -1){
    return Promise.resolve({ ok:true, json:()=>Promise.resolve({ choices:[{ message:{ content: JSON.stringify(GROQ) } }] }) });
  }
  return Promise.reject(new Error('unknown host '+url));
};
global.window = global;
global.FIREBASE_CONFIG = { projectId:'demo-salahi', apiKey:'x' };
global.firebase = { apps:[{}], initializeApp(){}, firestore:()=>env.db, auth:()=>env.auth };
global.firebase.auth.EmailAuthProvider = { credential:()=>({}) };
global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
require(path.join(__dirname,'..','cloud.js'));
const Cloud = global.Cloud;

const d2s = d => d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);
// يوم القاهرة مش يوم جهاز التشغيل (سيرفر UTC بعد ١٠ مساءً = يوم مختلف)
const cairoYmd = (d=new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(d).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
};
const cairoWeekday = () => ({Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6})[
  new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',weekday:'short'}).format(new Date())];
const TODAY_KEY = cairoYmd(new Date());
const logDocs = gid => { const out=[]; store.forEach((v,k)=>{ if (k.indexOf('groups/'+gid+'/log/')===0) out.push({id:k.split('/').pop(), v}) }); return out };
const reset = () => { logDocs('g1').forEach(x=>store.delete('groups/g1/log/'+x.id)) };

function seed(){
  store.set('members/u_kid', { role:'child', name:'يوسف', groupId:'g1', childId:'c1' });
  store.set('groups/g1', { name:'جروب ١١ سنة' });
  store.set('groups/g1/children/c1', { name:'يوسف', uid:'u_kid' });
  store.set('config/transcribe', { key:'gsk_test' });
}

// الحالات اللي المراجع المستقل قال إنها اتسجلت — كلها أسئلة، ومفيش ولا واحدة المفروض تتسجل
const QUESTIONS = [
  'أنا صليت الظهر ولا لأ',
  'مش فاكر صليت ولا لأ',
  'هو انا صليت ولا نسيت',
  'الظهر صليته ولا لسه',
  'لسه ما صليت الظهر؟',
  'هو انا صليت الظهر صح',
  'سجلي النهاردة',
  'ترتيبي كام',
  'امتى المغرب',
  'صليت الظهر ولا لا',
  'هو المغرب اتأذن؟',
  'امتى صلاة المغرب؟',
  // الجمل التلاتة اللي فلتت في مراجعة 0906da5
  'صليت الظهر مش متأكد',
  'صليت الظهر مش عارف',
  // «خلصت» لوحدها أو مع حاجة مش صلاة: مش تسجيل
  'خلصت',
  'خلصت الواجب',
  'خلصت المذاكرة والعصر جاي',
  // مستقبل مش تسجيل
  'هصلي الظهر',
  // يوم فات: التسجيل لليوم بس
  'صليت الظهر امبارح',
  'صليت الظهر امس'
];

// جمل تسجيل حقيقية — لازم تتسجل
const RECORDS = [
  'صليت',
  'صليت الظهر',
  // «سجلت» في النص مش معناها سؤال: دي تقرير تسجيل ولازم يتسجل
  'صليت وسجلت الظهر',
  // «خلصت» لازم معاها اسم صلاة
  'خلصت الظهر',
  // «صح» بعد فعل تسجيل مباشرة تقرير مش سؤال
  'صليت صح',
  // كلمة تمهيد واحدة مسموحة
  'أنا صليت الظهر',
  'الحمد لله صليت الظهر',
  'تمام صليت',
  'خلصت صلاة الظهر',
  // «خلصت» من غير اسم صلاة بعدها، بس اسم الصلاة في النص
  'خلصت الصلاة',
  'خلصت الواجب وصليت الظهر',
  // «وقت» جوّه الكلام مش معناها سؤال مواعيد
  'دلوقتي صليت الظهر',
  'صليت الظهر في وقتها',
  // تمهيدين مسموحين
  'أنا الحمد لله صليت الظهر',
  // «امس» جوّه كلمة تانية مش يوم فات
  'صليت الخامس'
];
// النفي لازم يطلع missed مهما قال الموديل
const NEGATIVES = ['مصليتش', 'ما صليتش', 'مش صليت', 'لسه ما صليت'];

(async function(){
  seed();
  env.setUser({ uid:'u_kid', email:'kid@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });
  Cloud.__testNow('12:30');   // جوه وقت الظهر

  // ===== ١) كل أسئلة المراجع عن طريق ask، والموديل بيقول «صلّى الظهر» (أسوأ حالة) =====
  for (const q of QUESTIONS){
    reset();
    GROQ = { intent:'prayed', prayer:'dhuhr' };
    const r = await Cloud.ask({ token:'u_kid', text:q, groupId:'g1' });
    ok('ask سؤال مايتسجلش: '+q, logDocs('g1').length===0, {q, logs:logDocs('g1'), r});
    ok('ask سؤال مايرجعش logged: '+q, !(r && r.logged), r);
  }

  // ===== ٢) نفس الأسئلة صوت (audio) =====
  reset();
  GROQ = { intent:'prayed', prayer:'dhuhr' };
  await Cloud.ask({ token:'u_kid', text:'أنا صليت الظهر ولا لأ', groupId:'g1', audio:'AAAA', mime:'audio/webm' });
  ok('ask صوت سؤال مايتسجلش', logDocs('g1').length===0, logDocs('g1'));

  // ===== ٣) نفس الأسئلة عن طريق voiceReport (الباب التاني) =====
  for (const q of QUESTIONS){
    reset();
    GROQ = { intent:'prayed', prayer:'dhuhr' };
    const r = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:q, groupId:'g1', audio:'AAAA', mime:'audio/webm' });
    ok('voiceReport سؤال مايتسجلش: '+q, logDocs('g1').length===0, {q, logs:logDocs('g1'), r});
  }

  // ===== ٤) عناصر الطابور القديمة (نصها فاضي) مايتحولش لسطر =====
  reset();
  let r = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:'', groupId:'g1', audio:'AAAA', mime:'audio/webm' });
  ok('عنصر طابور قديم من غير نص مايتسجلش', logDocs('g1').length===0, {logs:logDocs('g1'), r});

  // ===== ٥) تسجيل حقيقي لسه شغال =====
  for (const q of RECORDS){
    reset();
    // أسوأ حالة: الموديل بيقول صلاة تانية غير اللي في النص — النص هو اللي يكسب
    const namesPrayer = /الظهر/.test(q);
    GROQ = { intent:'prayed', prayer: namesPrayer ? 'maghrib' : '' };
    const rr = await Cloud.ask({ token:'u_kid', text:q, groupId:'g1' });
    const d = logDocs('g1');
    ok('تسجيل حقيقي بيتسجل: '+q, d.length===1 && d[0].v.prayer==='dhuhr', {q, logs:d, rr});
    if (d.length===1)
      ok('حالة التسجيل ontime/late: '+q, d[0].v.status==='ontime'||d[0].v.status==='late', d[0].v.status);
  }

  // ===== ٥ب) النفي من النص بيكسب الموديل =====
  for (const q of NEGATIVES){
    reset();
    GROQ = { intent:'prayed', prayer:'' };   // الموديل غلط بيقول صلّى
    const rr = await Cloud.ask({ token:'u_kid', text:q, groupId:'g1' });
    const d = logDocs('g1');
    ok('نفي من النص بيتسجل missed مهما قال الموديل: '+q, d.length===1 && d[0].v.status==='missed', {q, logs:d, rr});
  }
  // voiceReport كمان بيسجل التسجيل الصريح
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  r = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:'صليت', groupId:'g1' });
  ok('voiceReport تسجيل صريح بيتسجل', logDocs('g1').length===1, {logs:logDocs('g1'), r});

  // ===== ٦) صلاة غير صلاة الوقت مايتكتبش على صلاة الوقت =====
  reset();
  GROQ = { intent:'prayed', prayer:'maghrib' };
  r = await Cloud.ask({ token:'u_kid', text:'صليت المغرب', groupId:'g1' });
  ok('«صليت المغرب» في وقت الظهر مايتسجلش على الظهر', logDocs('g1').length===0, logDocs('g1'));
  ok('وفيه توضيح للطفل', /الظهر/.test(String((r&&r.answer)||'')), r);

  // ===== ٧) سؤال بعد التسجيل مايلمسش السطر =====
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  await Cloud.ask({ token:'u_kid', text:'صليت', groupId:'g1' });
  const before = JSON.stringify(logDocs('g1'));
  GROQ = { intent:'prayed', prayer:'maghrib' };
  await Cloud.ask({ token:'u_kid', text:'أنا صليت الظهر ولا لأ', groupId:'g1', audio:'BBBB', mime:'audio/webm' });
  ok('سؤال بعد التسجيل مايغيّرش سطر السجل', JSON.stringify(logDocs('g1'))===before, {before, after:JSON.stringify(logDocs('g1'))});

  // ===== ٧ب) مفيش سكوت: جملة فيها فعل تسجيل ومفهومتش لازم تاخد رد قصير =====
  for (const q of ['بص صليت الظهر', 'طب انا صليت', 'يعني صليت الظهر كده']){
    reset();
    GROQ = { intent:'other' };
    const rr = await Cloud.ask({ token:'u_kid', text:q, groupId:'g1' });
    ok('رد قصير بدل السكوت: '+q, !!(rr && rr.answer) && String(rr.answer).indexOf('قول')>-1, rr);
    ok('والرد مش تسجيل: '+q, logDocs('g1').length===0, logDocs('g1'));
  }
  reset();
  GROQ = { intent:'other' };
  let rq = await Cloud.ask({ token:'u_kid', text:'هو انا صليت الظهر ولا لأ', groupId:'g1' });
  ok('سؤال مش مفهوم بياخد رد قصير', !!(rq && rq.answer) && logDocs('g1').length===0, rq);
  reset();
  GROQ = { intent:'other' };
  rq = await Cloud.ask({ token:'u_kid', text:'الجو حر النهاردة', groupId:'g1' });
  ok('كلام عادي مالوش علاقة: سكوت', !(rq && rq.answer) && !(rq && rq.handled), rq);

  // ===== ٧ج) النفي والعلم بيتوزعوا صح على أكتر من صلاة في جملة =====
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  let rm = await Cloud.ask({ token:'u_kid', text:'الحمد لله صليت الظهر ومصليتش العصر', groupId:'g1' });
  let dm = logDocs('g1');
  ok('صليت الظهر ومصليتش العصر: الظهر ontime مش missed', dm.length===1 && dm[0].v.status!=='missed', {logs:dm, rm});

  // ترتيب الصلاة بحسب موضعها في الكلام، مش ترتيب QA_KEYS
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rm = await Cloud.ask({ token:'u_kid', text:'صليت المغرب والعصر', groupId:'g1' });
  ok('«صليت المغرب والعصر» بتتحسب مغرب (أول المذكور)', /المغرب/.test(String((rm&&rm.answer)||'')) && logDocs('g1').length===0, rm);

  // «هصلي المغرب» نية مستقبل: مفيش تسجيل، وفيه رد قصير
  reset();
  GROQ = { intent:'prayed', prayer:'maghrib' };
  rm = await Cloud.ask({ token:'u_kid', text:'هصلي المغرب', groupId:'g1' });
  ok('«هصلي المغرب» مايتسجلش', logDocs('g1').length===0, logDocs('g1'));
  ok('«هصلي المغرب» بياخد رد قصير', !!(rm && rm.answer), rm);

  // ===== ٧د) ترتيب معكوس ومختلط: صلاة الوقت الموجبة بتتسجل مهما كان الترتيب =====
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  let rv = await Cloud.ask({ token:'u_kid', text:'مصليتش العصر وصليت الظهر', groupId:'g1' });
  let dv = logDocs('g1');
  ok('«مصليتش العصر وصليت الظهر» بيسجل الظهر ontime', dv.length===1 && dv[0].v.prayer==='dhuhr' && dv[0].v.status!=='missed', {logs:dv, rv});

  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'صليت العصر ومصليتش الظهر', groupId:'g1' });
  dv = logDocs('g1');
  ok('«صليت العصر ومصليتش الظهر» بيسجل الظهر missed', dv.length===1 && dv[0].v.prayer==='dhuhr' && dv[0].v.status==='missed', {logs:dv, rv});

  // نفيين في جملة واحدة مايقلبوش لصلّى
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'مصليتش العصر ومصليتش المغرب', groupId:'g1' });
  ok('نفيين في جملة مايتسجلوش صلّى', logDocs('g1').every(x=>x.v.status==='missed'), {logs:logDocs('g1'), rv});

  // تناقض بـ«بس»: مفيش كتابة وفيه رد
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'مصليتش العصر بس صليت الظهر', groupId:'g1' });
  ok('«مصليتش العصر بس صليت الظهر» مايتسجلش', logDocs('g1').length===0, {logs:logDocs('g1'), rv});
  ok('والمتناقض بياخد رد', !!(rv && rv.answer), rv);

  // «خلصت» متكررة في الجملة
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'خلصت الدرس وخلصت الصلاة', groupId:'g1' });
  ok('«خلصت الدرس وخلصت الصلاة» بيتسجل', logDocs('g1').length===1, {logs:logDocs('g1'), rv});

  // أي يوم في الأسبوع غير النهاردة مايتسجلش
  const DAYS = ['الأحد','الاتنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const otherDay = DAYS.filter((d,i)=>i!==cairoWeekday())[0];
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'صليت الظهر '+otherDay, groupId:'g1' });
  ok('صلاة يوم تاني ('+otherDay+') مايتسجلش', logDocs('g1').length===0, {logs:logDocs('g1'), rv});
  const todayDay = DAYS[cairoWeekday()];
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'صليت الظهر '+todayDay, groupId:'g1' });
  ok('صلاة النهاردة ('+todayDay+') بتتسجل', logDocs('g1').length===1, {logs:logDocs('g1'), rv});

  // سؤال تأكيد بيترد من السجل، مش «معلش مفهمتش»
  reset();
  GROQ = { intent:'prayed', prayer:'' };
  await Cloud.ask({ token:'u_kid', text:'صليت', groupId:'g1' });
  const beforeQ = JSON.stringify(logDocs('g1'));
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.ask({ token:'u_kid', text:'صليت الظهر ولا لأ', groupId:'g1' });
  ok('سؤال تأكيد بيترد من السجل مش برد قصير', !!(rv && rv.answer) && String(rv.answer).indexOf('معلش')<0, rv);
  ok('وسؤال التأكيد مايغيّرش السجل', JSON.stringify(logDocs('g1'))===beforeQ, {before:beforeQ, after:JSON.stringify(logDocs('g1'))});

  // الرد القصير في voiceReport كمان
  reset();
  GROQ = { intent:'other' };
  rv = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:'بص صليت الظهر', groupId:'g1' });
  ok('voiceReport بيرد برد قصير مش سكوت', !!(rv && rv.answer) && String(rv.answer).indexOf('قول')>-1, rv);
  ok('voiceReport رد قصير مايسجلش', logDocs('g1').length===0, logDocs('g1'));

  // ===== ٧هـ) نفس منطق النفي لازم يشتغل في voiceReport كمان (مسار الصوت) =====
  for (const q of ['صليت العصر ومصليتش الظهر', 'مصليتش الظهر وصليت العصر']){
    reset();
    GROQ = { intent:'prayed', prayer:'' };   // الموديل بيقول صلّى
    rv = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:q, groupId:'g1' });
    dv = logDocs('g1');
    ok('voiceReport نفي في النص بيكسب الموديل: '+q, dv.length===1 && dv[0].v.prayer==='dhuhr' && dv[0].v.status==='missed', {q, logs:dv, rv});
  }

  // «لأ» في آخر الجملة نفي للصلاة اللي قبلها — في المسارين
  for (const path of ['ask','voiceReport']){
    reset();
    GROQ = { intent:'prayed', prayer:'' };
    const q = 'صليت العصر بس الظهر لأ';
    rv = path==='ask'
      ? await Cloud.ask({ token:'u_kid', text:q, groupId:'g1' })
      : await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:q, groupId:'g1' });
    dv = logDocs('g1');
    ok('«بس الظهر لأ» بيسجل الظهر missed ('+path+')', dv.length===1 && dv[0].v.prayer==='dhuhr' && dv[0].v.status==='missed', {path, logs:dv, rv});
  }

  // ===== ٧و) توريث النفي بين المقاطع + التكافؤ بين ask و voiceReport =====
  const PATHS = ['ask','voiceReport'];
  const runPath = (path, text, prayer) => path==='ask'
    ? Cloud.ask({ token:'u_kid', text, groupId:'g1' })
    : Cloud.voiceReport({ token:'u_kid', prayer:prayer||'dhuhr', confirm:true, text, groupId:'g1' });

  // «ما صليتش الظهر والعصر» والوقت وقت العصر → العصر missed
  for (const path of PATHS){
    Cloud.__testNow('15:00');   // جوه وقت العصر
    reset(); GROQ = { intent:'prayed', prayer:'' };
    rv = await runPath(path, 'ما صليتش الظهر والعصر', 'asr');
    dv = logDocs('g1');
    // قاعدة v252: «العصر» هنا اسم صلاة من غير فعل ماضٍ في مقطعها → مفيش سطر خالص.
    // (قبل كده كان النفي بيورّث من مقطع الظهر ويسجل العصر missed — ده اللي هاني عكسه.)
    ok('«ما صليتش الظهر والعصر» → العصر من غير سطر ('+path+')',
       dv.length===0, {path, logs:dv, rv});
    // تلات صلوات
    reset(); GROQ = { intent:'prayed', prayer:'' };
    rv = await runPath(path, 'ما صليتش الظهر والعصر والمغرب', 'asr');
    dv = logDocs('g1');
    ok('تلات صلوات من غير فعل ماضٍ → مفيش سطور ('+path+')', dv.length===0, {path, logs:dv, rv});
    // ولو قال النفي على صلاة الوقت بنفسها بيتسجل missed
    reset(); GROQ = { intent:'prayed', prayer:'' };
    rv = await runPath(path, 'ما صليتش العصر', 'asr');
    dv = logDocs('g1');
    ok('«ما صليتش العصر» → العصر missed ('+path+')',
       dv.length===1 && dv[0].v.prayer==='asr' && dv[0].v.status==='missed', {path, logs:dv, rv});
    Cloud.__testNow('12:30');
  }

  // «بس» في voiceReport
  reset(); GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:'مصليتش العصر بس صليت الظهر', groupId:'g1' });
  ok('voiceReport «بس» مايتسجلش', logDocs('g1').length===0, {logs:logDocs('g1'), rv});
  ok('voiceReport «بس» بياخد رد', !!(rv && rv.answer), rv);

  // سؤال التأكيد من السجل في voiceReport
  reset(); GROQ = { intent:'prayed', prayer:'' };
  await Cloud.ask({ token:'u_kid', text:'صليت', groupId:'g1' });
  const beforeV = JSON.stringify(logDocs('g1'));
  GROQ = { intent:'prayed', prayer:'' };
  rv = await Cloud.voiceReport({ token:'u_kid', prayer:'dhuhr', confirm:true, text:'صليت الظهر ولا لأ', groupId:'g1' });
  ok('voiceReport سؤال تأكيد بيترد من السجل', !!(rv && rv.answer) && String(rv.answer).indexOf('معلش')<0, rv);
  ok('voiceReport سؤال تأكيد مايغيّرش السجل', JSON.stringify(logDocs('g1'))===beforeV, {before:beforeV, after:JSON.stringify(logDocs('g1'))});

  // «هو أنا صليت الظهر» من غير «ولا لأ» = سؤال تأكيد
  for (const path of PATHS){
    reset(); GROQ = { intent:'prayed', prayer:'' };
    rv = await runPath(path, 'هو أنا صليت الظهر');
    ok('«هو أنا صليت الظهر» سؤال تأكيد مش رد قصير ('+path+')', !!(rv && rv.answer) && String(rv.answer).indexOf('معلش')<0, {path, rv});
    ok('«هو أنا صليت الظهر» مايتسجلش ('+path+')', logDocs('g1').length===0, {path, logs:logDocs('g1')});
  }

  // ===== ٨) مايك الشات مابقاش يحط تسجيل صلاة في الطابور =====
  const html = fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  const calls = (html.match(/obAdd\s*\(/g)||[]).length;
  const defs  = (html.match(/function\s+obAdd\s*\(/g)||[]).length;
  ok('مايك الشات مابقاش ينادي obAdd', calls===defs, {calls, defs});
  ok('micPrayer اتشال من الشات', html.indexOf('micPrayer')<0, 'micPrayer');

  console.log('== voice question not log: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})();
