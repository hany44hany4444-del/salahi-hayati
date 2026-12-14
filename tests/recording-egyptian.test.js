const {esaFixture,cairoDay}=require('./esa-fixture');
// تسجيل الصلوات بالمصري: أشكال أسماء الصلوات، النفي/الفعل لكل مقطع، والفواصل.
// القاعدة: أي مقطع فيه اسم صلاة من غير فعل ماضٍ صريح ما يكتبش سطر.
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv(), store=env.store;
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x)).slice(0,320))} };

// ساعة متحركة: بنغيّر الوقت عشان نختبر صلاة الوقت الحالية
let FAKE = new Date('2026-12-10T16:10:00+02:00');
const RealDate = Date;
function FakeDate(){ if (!arguments.length) return new RealDate(FAKE.getTime()); return new RealDate(...arguments) }
FakeDate.now = ()=>FAKE.getTime();
FakeDate.parse=RealDate.parse;
FakeDate.prototype = RealDate.prototype;
global.Date = FakeDate;
const at = (h,m)=>{ FAKE = new RealDate(RealDate.UTC(2026,11,10,h-2,m,0)) };

const T={Fajr:'05:06',Sunrise:'06:39',Dhuhr:'11:47',Asr:'14:37',Maghrib:'16:55',Isha:'18:18'};
// موديل وهمي بيصنّف زي الحقيقي (بيقرا نص الرسالة من body النداء)
global.fetch=function(url, opt){
  url=String(url||'');
  if (url.indexOf('esa-prayer-times.json')>-1) return Promise.resolve(esaFixture(url,T));
  if (url.indexOf('api.groq.com')>-1){
    var body=''; try{ body=String((opt&&opt.body)||'') }catch(e){}
    // موديل بيكذب عن قصد: بنجبره يقول حاجة تخالف النص عشان نتأكد إن النص هو اللي بيحكم
    if (global.__MODEL_FORCE) return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:JSON.stringify({intent:global.__MODEL_FORCE,prayer:''})}}]})});
    var m=/صليت|خلصت/.test(body) ? (/مصليتش|ما صليت|مش صليت|لسه/.test(body) ? 'not_prayed' : 'prayed') : 'other';
    return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:JSON.stringify({intent:m,prayer:''})}}]})});
  }
  return Promise.reject(new Error('host'));
};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud;

function seed(){
  store.clear();
  store.set('members/u_kid',{role:'child',name:'زياد',groupId:'g1',childId:'c1'});
  store.set('groups/g1',{name:'جروب',templates:{},bless:{on:false}});
  store.set('groups/g1/children/c1',{name:'زياد',code:'111111',used:true,uid:'u_kid'});
  store.set('config/transcribe',{key:'k'});
  env.setUser({uid:'u_kid'});
}
function rows(){ var a=[]; store.forEach(function(v,k){ if (k.indexOf('groups/g1/log/')===0) a.push(v) }); return a }
function statusOf(key){ var r=rows().filter(function(x){ return x.prayer===key }); return r.length ? r[0].status : null }
async function say(text){ seed(); const r=await Cloud.ask({token:'u_kid', text:text}); return {r:r, rows:rows()} }

(async function(){
  // ١) «صليت الضهر» و«صليت العشا» — الاسم المصري لازم يتعرف، وميتسجلش على صلاة الوقت
  at(16,10);   // وقت العصر
  let x=await say('صليت الضهر');
  ok('«صليت الضهر» مش بيتسجل عصر', !x.rows.length, x.rows);
  ok('«صليت الضهر» بيرد بإن وقت العصر', /العصر/.test(String(x.r.answer)) && /الظهر/.test(String(x.r.answer)), x.r.answer);
  x=await say('صليت العشا');
  ok('«صليت العشا» مش بيتسجل عصر', !x.rows.length, x.rows);
  x=await say('صليت الفجر');
  ok('«صليت الفجر» مش بيتسجل عصر', !x.rows.length, x.rows);
  // ولو قال الصلاة اللي في وقتها بالاسم المصري بيتسجل صح
  x=await say('صليت العصر');
  ok('«صليت العصر» بيتسجل عصر', x.rows.length===1 && statusOf('asr')!==null, x.rows);

  // ٢) «صليت الظهر وهصلي العصر» → العصر مش PRAYED
  x=await say('صليت الظهر وهصلي العصر');
  ok('«وهصلي العصر» مش بيتسجل', statusOf('asr')===null, x.rows);

  // ٣) «صليت الظهر والعصر لسه» → العصر مش PRAYED
  x=await say('صليت الظهر والعصر لسه');
  ok('«والعصر لسه» مش بيتسجل', statusOf('asr')===null, x.rows);

  // ٤) «مصليتش الظهر وانا دلوقتي هصلي العصر» → العصر مش MISSED
  x=await say('مصليتش الظهر وانا دلوقتي هصلي العصر');
  ok('«هصلي العصر» مش MISSED', statusOf('asr')===null, x.rows);

  // ٥) «لا» و«ما صليت غير» جوه كلام عادي مش نفي
  x=await say('لا انا صليت العصر');
  ok('«لا انا صليت العصر» = اتسجل مش نفي', statusOf('asr')!==null && statusOf('asr')!=='missed', x.rows);
  x=await say('ما صليت غير العصر');
  ok('«ما صليت غير العصر» = اتسجل مش نفي', statusOf('asr')!==null && statusOf('asr')!=='missed', x.rows);

  // ٦) الفاصلة اللاتينية
  x=await say('صليت الظهر, ومصليتش العصر');
  ok('الفاصلة اللاتينية بتفصل صح', statusOf('asr')==='missed', x.rows);

  // ٧) «وماصليتش» من غير مسافة
  x=await say('صليت الظهر وماصليتش العصر');
  ok('«وماصليتش العصر» = missed', statusOf('asr')==='missed', x.rows);

  // ٨) «لسه مصليتش الظهر» في وقت الظهر → سطر missed
  at(12,30);   // وقت الظهر
  x=await say('لسه مصليتش الظهر');
  ok('«لسه مصليتش الظهر» بيكتب missed', statusOf('dhuhr')==='missed', x.rows);

  // ٩) «مع الأهل» مش سؤال
  at(16,10);
  x=await say('صليت العصر مع الأهل');
  ok('«مع الأهل» مش سؤال — التسجيل بيحصل', statusOf('asr')!==null, x.rows);

  // ١٠) نفس القاعدة على مسار الفويس (voiceReport) — تكافؤ المسارين
  at(16,10);
  seed();
  let rv=await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'صليت الظهر وهصلي العصر', groupId:'g1'});
  ok('voiceReport: «وهصلي العصر» مش بيتسجل', statusOf('asr')===null, rows());
  seed();
  rv=await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'مصليتش الظهر وانا دلوقتي هصلي العصر', groupId:'g1'});
  ok('voiceReport: «هصلي العصر» مش MISSED', statusOf('asr')===null, rows());
  seed();
  rv=await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'صليت الضهر', groupId:'g1'});
  ok('voiceReport: «صليت الضهر» مش بيتسجل عصر', statusOf('asr')===null, rows());

  // ١١) الموديل مايقلبش موجب لـmissed ولا العكس — النص هو الحكم (ask وvoiceReport)
  at(16,10); global.__MODEL_FORCE='not_prayed';
  x=await say('صليت العصر');
  ok('ask: الموديل قال not_prayed وبرضه اتسجل (مش missed)', !!statusOf('asr') && statusOf('asr')!=='missed', x.rows);
  seed();
  await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'صليت العصر', groupId:'g1'});
  ok('voiceReport: الموديل قال not_prayed وبرضه اتسجل (مش missed)', !!statusOf('asr') && statusOf('asr')!=='missed', rows());
  global.__MODEL_FORCE='prayed';
  x=await say('مصليتش العصر');
  ok('ask: الموديل قال prayed وبرضه missed', statusOf('asr')==='missed', x.rows);
  seed();
  await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'مصليتش العصر', groupId:'g1'});
  ok('voiceReport: الموديل قال prayed وبرضه missed', statusOf('asr')==='missed', rows());
  global.__MODEL_FORCE=null;
  // ١٢) اسم صلاة من غير فعل ماضٍ: الموديل مايعملش سطر من العدم
  at(16,10); global.__MODEL_FORCE='prayed';
  x=await say('العصر');
  ok('ask: «العصر» لوحدها مايكتبش سطر حتى لو الموديل قال prayed', x.rows.length===0, x.rows);
  seed();
  const rn=await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'العصر', groupId:'g1'});
  ok('voiceReport: «العصر» لوحدها مايكتبش سطر', rows().length===0, {rows:rows(), r:rn});
  global.__MODEL_FORCE=null;

  // ١٣) الطابور: وقت الكلام مش وقت الرفع
  at(17,20);   // دلوقتي المغرب
  const tsAsr = new RealDate("2026-12-10T14:50:00+02:00").getTime();
  seed();
  await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'صليت العصر', groupId:'g1', at:tsAsr});
  ok('تسجيل اتقال العصر واترفع المغرب بيتكتب عصر', statusOf('asr')!==null && statusOf('maghrib')===null, rows());
  ok('ووقته وقت الكلام (14:50) مش وقت الرفع', rows().length===1 && String(rows()[0].time)==='14:50', rows());
  seed();
  const tsOld = new RealDate("2026-12-09T10:10:00+02:00").getTime();   // أقدم من ٢٤ ساعة → يتجاهل
  await Cloud.voiceReport({token:'u_kid', prayer:'asr', confirm:true, text:'صليت المغرب', groupId:'g1', at:tsOld});
  ok('at أقدم من ٢٤ ساعة بيتجاهل → السطر على المغرب مش الظهر', statusOf('maghrib')!==null && statusOf('dhuhr')===null, rows());

  // ١٤) الطابور في app.html بيبعت وقت التسجيل مع النداء
  const appSrc=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  ok('app.html: الطابور بيبعت at في voiceReport', /voiceReport',\{[\s\S]{0,400}?at:\(item\.at\|\|0\)/.test(appSrc), 'no at');
  ok('app.html: عنصر الطابور بيحفظ وقت التسجيل', /at:Date\.now\(\)\};\s*\n\s*var a=obRead\(\); a\.push\(item\)/.test(appSrc), 'no enqueue time');

  console.log('\n== recording (مصري): '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
