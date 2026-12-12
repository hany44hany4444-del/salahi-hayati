const { makeEnv } = require('./fb-mock.js');
const env = makeEnv();
global.window = global;
global.FIREBASE_CONFIG = { projectId:'demo-salahi', apiKey:'x' };
global.firebase = { apps: [{}], initializeApp(){}, firestore: () => env.db, auth: () => env.auth };
global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
const CALLS = [];
global.fetch = function(url, opts){
  CALLS.push({ url: String(url), body: opts && opts.body ? String(opts.body) : '' });
  if (String(url).indexOf('aladhan') >= 0){
    return Promise.resolve({ ok:true, json: () => Promise.resolve({ data:{ timings:{ Fajr:'00:01', Sunrise:'23:57', Dhuhr:'11:47', Asr:'14:37', Maghrib:'16:55', Isha:'18:18' } } }) });
  }
  if (String(url).indexOf('groq.com') >= 0){
    const b = JSON.parse(opts.body);
    const sys = b.messages[0].content, usr = b.messages[1].content;
    let content = '{}';
    if (/rows/.test(sys)){
      // الموديل بيرجّع نفس الصفوف بنفس الـplaceholders
      const lines = usr.split('\n').slice(2).filter(l => l.trim());
      const rows = lines.map(l => { const p = l.split('|').map(s => s.trim());
        return { child:p[0], prayer:p[1], time:p[2], status:p[3], note:'ملاحظة' }; });
      content = JSON.stringify({ rows, summary:'أحسن طفل النهاردة طفل 1' });
    } else if (/reply/.test(sys)) content = JSON.stringify({ reply:'بارك الله فيك يا {name}' });
    else content = JSON.stringify({ prayed:'yes' });
    return Promise.resolve({ ok:true, json: () => Promise.resolve({ choices:[{ message:{ content } }] }) });
  }
  return Promise.resolve({ ok:false, json: () => Promise.resolve({}) });
};
require(require('path').join(__dirname,'..','cloud.js'));
const Cloud = global.Cloud;
const store = env.store;
const today = new Date();
const TK = today.getFullYear()+'-'+('0'+(today.getMonth()+1)).slice(-2)+'-'+('0'+today.getDate()).slice(-2);

function seed(){
  store.clear(); CALLS.length = 0;
  store.set('members/u_mgr', { role:'manager', name:'مدير' });
  store.set('members/u_owner', { role:'owner', name:'هاني' });
  store.set('members/u_sup', { role:'supervisor', name:'مشرف', groupIds:['g1'] });
  store.set('members/u_kid', { role:'child', name:'يوسف', groupId:'g1' });
  store.set('groups/g1', { name:'جروب ١١ سنة', isTest:true });
  store.set('groups/g2', { name:'جروب تاني' });
  store.set('groups/g1/children/c1', { name:'يوسف', uid:'u_kid' });
  store.set('groups/g1/children/c2', { name:'مريم', uid:'u_kid2' });
  store.set('groups/g1/log/u_kid_'+TK+'_dhuhr', { uid:'u_kid', childId:'c1', name:'يوسف', prayer:'dhuhr', time:'11:50', status:'ontime', date:TK, createdAt:Date.now() });
  store.set('groups/g1/log/u_kid_'+TK+'_asr', { uid:'u_kid', childId:'c1', name:'يوسف', prayer:'asr', time:'15:10', status:'ontime', date:TK, createdAt:Date.now() });
  store.set('groups/g1/chat/bot1', { uid:'app', bot:true, kind:'bless', text:'بارك الله فيك', time:'11:50' });
  store.set('groups/g1/chat/human1', { uid:'u_kid', kind:'text', text:'السلام عليكم', time:'11:51' });
  store.set('groups/g2/log/x1', { uid:'z', prayer:'fajr', date:TK, status:'ontime' });
  store.set('groups/g2/chat/botz', { uid:'app', bot:true, text:'x' });
  store.set('config/transcribe', { key:'gsk_test' });
}

let pass=0, fail=0;
function ok(name, cond, extra){ if (cond){ pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra===undefined?'':JSON.stringify(extra).slice(0,300)) } }
function err(e){ return String((e && e.message) || e) }

(async function(){
  // ---------- T1: cleanTest بيعرض قبل أي مسح ----------
  seed();
  env.setUser({ uid:'u_mgr' });
  let r = await Cloud.cleanTest({ token:'u_mgr', groupId:'g1' });
  ok('T1 list only', r.ok && r.logCount===2 && r.botCount===1 && r.total===3 && store.has('groups/g1/log/u_kid_'+TK+'_dhuhr') && store.has('groups/g1/chat/bot1'), r);

  // ---------- T2: المسح بعد التأكيد، وفي الجروب دي بس ----------
  let r2 = await Cloud.cleanTest({ token:'u_mgr', groupId:'g1', confirm:true });
  ok('T2 deletes', r2.ok && r2.deleted===3, r2);
  ok('T2 log gone', !store.has('groups/g1/log/u_kid_'+TK+'_dhuhr') && !store.has('groups/g1/log/u_kid_'+TK+'_asr'));
  ok('T2 bot gone', !store.has('groups/g1/chat/bot1'));
  ok('T2 human kept', store.has('groups/g1/chat/human1'));
  ok('T2 other group untouched', store.has('groups/g2/log/x1') && store.has('groups/g2/chat/botz'));
  ok('T2 children untouched', store.has('groups/g1/children/c1') && store.has('groups/g1/children/c2'));

  // ---------- T3/T4: المشرف والطفل مرفوضين ----------
  seed();
  env.setUser({ uid:'u_sup' });
  let e3 = null; try { await Cloud.cleanTest({ token:'u_sup', groupId:'g1' }) } catch(x){ e3 = x }
  ok('T3 supervisor refused', !!e3 && /تنضيف التجارب/.test(err(e3)), err(e3));
  env.setUser({ uid:'u_kid' });
  let e4 = null; try { await Cloud.cleanTest({ token:'u_kid', groupId:'g1', confirm:true }) } catch(x){ e4 = x }
  ok('T4 child refused', !!e4 && /تنضيف التجارب/.test(err(e4)), err(e4));
  ok('T4 nothing deleted', store.has('groups/g1/log/u_kid_'+TK+'_dhuhr'));

  // ---------- T5: ملخص الشيت — مفيش أسماء أطفال لجروك ----------
  seed();
  env.setUser({ uid:'u_mgr' });
  CALLS.length = 0;
  let s = await Cloud.sheetSummary({ token:'u_mgr', groupId:'g1' });
  const groq = CALLS.filter(c => c.url.indexOf('groq.com') >= 0);
  const body = groq.map(c => c.body).join('\n');
  ok('T5 groq called', groq.length === 1, groq.length);
  ok('T5 no child names to groq', body.indexOf('يوسف') < 0 && body.indexOf('مريم') < 0, body.slice(0,400));
  ok('T5 no uid to groq', body.indexOf('u_kid') < 0 && body.indexOf('c1') < 0);
  ok('T5 placeholders sent', /طفل 1/.test(body), body.slice(0,400));
  ok('T5 rows mapped back', s.ok && s.rows.some(x => x.child === 'يوسف') && s.rows.some(x => x.child === 'مريم'), s.rows && s.rows.slice(0,3));
  ok('T5 summary mapped back', String(s.summary||'').indexOf('يوسف') >= 0, s.summary);

  // ---------- T6: رد المساعد — الاسم مش بيطلع لجروك، وبيتحط في الرسالة ----------
  seed();
  env.setUser({ uid:'u_kid' });
  CALLS.length = 0;
  let vr = await Cloud.voiceReport({ token:'u_kid', prayer:'fajr', text:'صليت', heard:'fajr' });
  const g2 = CALLS.filter(c => c.url.indexOf('groq.com') >= 0).map(c => c.body).join('\n');
  const bless = [...store.keys()].filter(k => k.indexOf('groups/g1/chat/bless_') === 0).map(k => store.get(k));
  ok('T6 voiceReport ok', vr && vr.ok, vr);
  ok('T6 no name to groq', g2.indexOf('يوسف') < 0 && g2.indexOf('u_kid') < 0, g2.slice(0,400));
  ok('T6 bless posted with name', bless.length === 1 && String(bless[0].text).indexOf('يوسف') >= 0 && String(bless[0].text).indexOf('{name}') < 0, bless);
  ok('T6 transcript went to groq', g2.indexOf('صليت') >= 0);

  console.log('\n== v198: ' + pass + ' passed, ' + fail + ' failed ==');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', e && e.stack || e); process.exit(2) });
