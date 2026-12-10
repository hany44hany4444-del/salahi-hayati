// باج v237: فويس سؤال عن المغرب اتسجل في سجل صلاة الظهر.
// القاعدة اللي بنختبرها: السؤال عمره ما يبقى تسجيل، والتسجيل لازم فيه فعل تسجيل صريح.
const { makeEnv } = require('./fb-mock.js');
const fs = require('fs'), path = require('path');
const env = makeEnv(); const store = env.store;
let pass=0, fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x===undefined?null:x)).slice(0,300))} };

const TODAY = {Fajr:'05:06', Sunrise:'06:39', Dhuhr:'11:47', Asr:'14:37', Maghrib:'16:55', Isha:'18:18'};
const TOMORROW = {Fajr:'05:10', Sunrise:'06:42', Dhuhr:'11:47', Asr:'14:36', Maghrib:'16:54', Isha:'18:17'};
let GROQ = { intent:'other' };
let GROQ_CALLS = 0;
global.fetch = function(url){
  url = String(url||'');
  if (url.indexOf('api.aladhan.com') > -1){
    const t = url.indexOf('date=') > -1 ? TOMORROW : TODAY;
    return Promise.resolve({ ok:true, json:()=>Promise.resolve({ data:{ timings:t } }) });
  }
  if (url.indexOf('api.groq.com') > -1){
    GROQ_CALLS++;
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
const TODAY_KEY = d2s(new Date());
const logDocs = gid => { const out=[]; store.forEach((v,k)=>{ if (k.indexOf('groups/'+gid+'/log/')===0) out.push({id:k.split('/').pop(), v}) }); return out };
const logOf = (gid, prayer) => (store.get('groups/'+gid+'/log/u_kid_'+TODAY_KEY+'_'+prayer) || null);

store.set('members/u_kid', { role:'child', name:'يوسف', groupId:'g1', childId:'c1' });
store.set('groups/g1', { name:'جروب ١١ سنة' });
store.set('groups/g1/children/c1', { name:'يوسف', uid:'u_kid' });
store.set('config/transcribe', { key:'gsk_test' });

(async function(){
  env.setUser({ uid:'u_kid', email:'kid@salahi.app', isAnonymous:false, providerData:[{providerId:'password'}] });
  Cloud.__testNow('12:30');   // جوه وقت الظهر (11:47 - 14:37)

  // ===== ١) سؤال فيه اسم صلاة، والموديل غلط وقال «صلّى المغرب» =====
  GROQ = { intent:'prayed', prayer:'maghrib' };
  let r = await Cloud.ask({ token:'u_kid', text:'امتى صلاة المغرب؟', groupId:'g1' });
  ok('T1 سؤال مواعيد مايتسجلش في السجل', logDocs('g1').length===0, logDocs('g1'));
  ok('T1b السؤال اترد عليه من مواعيد التطبيق', String((r&&r.answer)||'').indexOf('16:55')>-1, r);

  // ===== ٢) سؤال مش فيه كلمة «امتى» ولا «كام»: البوابة لازم تمسكه =====
  GROQ = { intent:'prayed', prayer:'maghrib' };
  GROQ_CALLS = 0;
  r = await Cloud.ask({ token:'u_kid', text:'هو المغرب اتأذن؟', groupId:'g1' });
  ok('T2 سؤال بصيغة تانية مايتسجلش', logDocs('g1').length===0, logDocs('g1'));
  ok('T2b السؤال ده مايطلعش تسجيل حتى لو الموديل قال صلّى', !(r && r.logged), r);

  // ===== ٣) «صليت المغرب» في وقت الظهر: مايتسجلش على الظهر =====
  GROQ = { intent:'prayed', prayer:'maghrib' };
  r = await Cloud.ask({ token:'u_kid', text:'صليت المغرب', groupId:'g1' });
  ok('T3 اسم صلاة غير صلاة الوقت مايتكتبش على صلاة الوقت', logOf('g1','dhuhr')===null && logOf('g1','maghrib')===null, logDocs('g1'));
  ok('T3b الطفل اترد عليه بالتوضيح', /الظهر/.test(String((r&&r.answer)||'')), r);

  // ===== ٤) تسجيل حقيقي بكلمة صريحة: بيتسجل عادي =====
  GROQ = { intent:'prayed', prayer:'' };
  r = await Cloud.ask({ token:'u_kid', text:'صليت', groupId:'g1' });
  const d = logOf('g1','dhuhr');
  ok('T4 «صليت» بيسجل الظهر فعلًا', !!d && d.prayer==='dhuhr' && (d.status==='ontime'||d.status==='late'), d);
  ok('T4b الرد بيرجّع logged', !!(r && r.logged), r);

  // ===== ٥) بعد ما الظهر اتسجل، سؤال صوتي مايلمسش السطر =====
  const before = JSON.stringify(logOf('g1','dhuhr'));
  GROQ = { intent:'prayed', prayer:'maghrib' };
  r = await Cloud.ask({ token:'u_kid', text:'هو المغرب اتأذن؟', groupId:'g1', audio:'AAAA', mime:'audio/webm' });
  ok('T5 سؤال بعد التسجيل مايغيّرش سطر السجل', JSON.stringify(logOf('g1','dhuhr'))===before, {before, after: JSON.stringify(logOf('g1','dhuhr'))});

  // ===== ٦) مايك الشات مابقاش يحط تسجيل صلاة في الطابور =====
  const html = fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  const calls = (html.match(/obAdd\s*\(/g)||[]).length;
  const defs  = (html.match(/function\s+obAdd\s*\(/g)||[]).length;
  ok('T6 مايك الشات مابقاش ينادي obAdd', calls===defs, {calls, defs});
  ok('T6b micPrayer اتشال من الشات', html.indexOf('micPrayer')<0, 'micPrayer');

  console.log('== voice question not log: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})();
