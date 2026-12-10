// مراقب: الموديل يصنّف النية بس، والإجابة كلها من بيانات التطبيق (مواعيد/سجل/ترتيب)
const { makeEnv } = require('./fb-mock.js');
const fs = require('fs');
const path = require('path');

const env = makeEnv();
const store = env.store;

let pass=0, fail=0;
const ok = (n,c,x) => { if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x===undefined?null:x)).slice(0,300))} };

// ---------- مواعيد وهمية ثابتة (زي ما aladhan بترجّع) ----------
const TODAY = {Fajr:'05:06', Sunrise:'06:39', Dhuhr:'11:47', Asr:'14:37', Maghrib:'16:55', Isha:'18:18'};
const TOMORROW = {Fajr:'05:10', Sunrise:'06:42', Dhuhr:'11:47', Asr:'14:36', Maghrib:'16:54', Isha:'18:17'};
let MODE = { times:'fail', tomorrow:'fail', groq:null };   // بنبدأ والشبكة واقعة (لاختبار البديل)
let GROQ_CALLS = 0, GROQ_LAST = null;

function aladhan(t){
  return { ok:true, json: () => Promise.resolve({ data: { timings: t } }) };
}
global.fetch = function(url, opt){
  url = String(url||'');
  if (url.indexOf('api.aladhan.com') > -1){
    var isTom = url.indexOf('date=') > -1;
    if (isTom){
      if (MODE.tomorrow === 'fail') return Promise.reject(new Error('net'));
      return Promise.resolve(aladhan(TOMORROW));
    }
    if (MODE.times === 'fail') return Promise.reject(new Error('net'));
    return Promise.resolve(aladhan(TODAY));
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

// تواريخ زي logRangeDates بالظبط
const d2s = (d) => d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);
const NOW = new Date();
const TODAY_KEY = d2s(NOW);
const WEEK_FROM = d2s(new Date(NOW.getTime()-6*86400000));
const MONTH_FROM = d2s(new Date(NOW.getFullYear(), NOW.getMonth(), 1));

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
  const bots = (gid) => chatDocs(gid).filter(x=>x.v && x.v.bot).map(x=>x.v.text||x.v.answer||'');
  const run = async (label, text, kind, cls, mode) => {
    MODE = mode;
    const before = bots('g1').length;
    let r, err=null;
    try { r = await Cloud.ask({ token:'u_kid', text, groupId:'g1', kind:kind||'text', cls:cls||undefined }) }
    catch(e){ err = String(e&&e.message||e) }
    const after = bots('g1').length;
    console.log('--- '+label);
    console.log('    msg: '+text+'  kind='+(kind||'text')+'  mode='+JSON.stringify(mode.groq)+' times='+mode.times);
    console.log('    result: '+JSON.stringify(r)+(err?('  THREW '+err):''));
    console.log('    bot msgs posted: '+(after-before)+(after>before?('  -> '+JSON.stringify(bots('g1').slice(-1)[0])):''));
  };
  const OK_OTHER = { times:'ok', tomorrow:'ok', groq:{ intent:'other', prayer:'', qkind:'', day:'today' } };
  const OK_PRAYED = { times:'ok', tomorrow:'ok', groq:{ intent:'prayed', prayer:'dhuhr', qkind:'', day:'today' } };
  const GROQ_DOWN = { times:'ok', tomorrow:'ok', groq:'fail' };
  const TIMES_DOWN = { times:'fail', tomorrow:'fail', groq:{ intent:'other' } };
  await run('A1 مناداة بالاسم - موديل شغال', 'مراقب', 'text', null, OK_OTHER);
  await run('A2 سؤال مواعيد - موديل شغال', 'متي صلاة الظهر', 'text', null, OK_OTHER);
  await run('A3 تسجيل صلاة - موديل شغال', 'صليت الظهر', 'text', null, OK_PRAYED);
  await run('B1 مناداة بالاسم - الموديل واقع', 'مراقب', 'text', null, GROQ_DOWN);
  await run('B2 سؤال مواعيد - الموديل واقع', 'متي صلاة الظهر', 'text', null, GROQ_DOWN);
  await run('B3 تسجيل صلاة - الموديل واقع', 'صليت الظهر', 'text', null, GROQ_DOWN);
  await run('B4 كلام عادي - الموديل واقع', 'انا زهقان', 'text', null, GROQ_DOWN);
  await run('C1 مناداة بالاسم - مواقيت واقعة', 'مراقب', 'text', null, TIMES_DOWN);
  await run('C2 سؤال مواعيد - مواقيت واقعة', 'متي صلاة الظهر', 'text', null, TIMES_DOWN);
  await run('D1 فويس سؤال + تصنيف من الموديل', 'امتى المغرب', 'voice', {ok:true,intent:'time_question',prayer:'maghrib',qkind:'at',day:'today'}, GROQ_DOWN);
  await run('D2 فويس تسجيل صلاة', 'صليت الظهر', 'voice', {ok:true,intent:'prayed',prayer:'dhuhr'}, OK_PRAYED);
  console.log('\n== done ==');
})().catch(e => { console.log('CRASH', e && e.stack || e); process.exit(2) });
