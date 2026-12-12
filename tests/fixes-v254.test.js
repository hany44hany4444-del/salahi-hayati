// اختبارات الإصلاحات الجديدة (v254): كل إصلاح له اختبار بيقول السلوك الصح.
// البنود: ١٣ (التفريغ الفاشل مش نجاح)، ١٤ (تاريخ التسجيل من وقت الكلام)،
// ١٥ (الدوسة التانية ما بتغيّرش الوقت)، ١٦ (missed مش صلاة)،
// ١٩ (ريست الطفل بكود فيه childId)، ٢٠ (كود جديد يبطّل القديم).
const { makeEnv } = require('./fb-mock.js');
const fs = require('fs');
const path = require('path');

const env = makeEnv(), store = env.store;
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS', n) } else { fail++; console.log('FAIL', n, JSON.stringify(x).slice(0, 300)) } };

const T = { Fajr: '05:06', Sunrise: '06:39', Dhuhr: '11:47', Asr: '14:37', Maghrib: '16:55', Isha: '18:18' };
global.fetch = function (url) {
  url = String(url || '');
  if (url.indexOf('api.aladhan.com') > -1) return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: { timings: T } }) });
  return Promise.reject(new Error('host'));
};
global.hasLink = (t) => /(https?:\/\/)/i.test(String(t || ''));
global.window = global; global.FIREBASE_CONFIG = { projectId: 'demo', apiKey: 'x' };
global.firebase = { apps: [{}], initializeApp() {}, firestore: () => env.db, auth: () => env.auth };
global.firebase.auth.EmailAuthProvider = { credential: () => ({}) };
global.localStorage = { _d: {}, getItem(k) { return (k in this._d) ? this._d[k] : null }, setItem(k, v) { this._d[k] = String(v) }, removeItem(k) { delete this._d[k] }, key(i) { return Object.keys(this._d)[i] }, get length() { return Object.keys(this._d).length } };
require(path.join(__dirname, '..', 'cloud.js'));
const Cloud = global.Cloud;

function todayKeyLocal() {
  const d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function dayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

function seed() {
  store.clear();
  store.set('members/u_owner', { role: 'owner', name: 'هاني' });
  store.set('members/u_kid', { role: 'child', name: 'زياد', groupId: 'g1', childId: 'c1', code: '111111' });
  store.set('groups/g1', { name: 'جروب ١١ سنة', templates: {} });
  store.set('groups/g1/children/c1', { name: 'زياد', code: '111111', uid: '' });
  env.setUser({ uid: 'u_kid', isAnonymous: true });
}

(async function () {
  // ---------- البند ١٥: الدوسة التانية على التسجيل ----------
  seed();
  // v254i: ساعة ثابتة — الاختبار كان بيعتمد على ساعة الجهاز وبيفشل بين ١٢ بالليل و٥:٠٦
  Cloud.__testNow('05:30');
  const p1 = await Cloud.submitPrayer({ token: 'u_kid', groupId: 'g1', prayer: 'fajr' });
  ok('T15-1 أول تسجيل بيكتب سطر', p1 && p1.ok === true && !p1.kept, p1);
  const key = 'groups/g1/log/u_kid_' + todayKeyLocal() + '_fajr';
  const before = JSON.parse(JSON.stringify(store.get(key) || {}));
  const p2 = await Cloud.submitPrayer({ token: 'u_kid', groupId: 'g1', prayer: 'fajr' });
  const after = store.get(key) || {};
  ok('T15-2 الدوسة التانية بترجع kept', p2 && p2.ok === true && p2.kept === true, p2);
  ok('T15-3 الوقت والحالة ما اتغيّروش', before.time === after.time && before.status === after.status, { before, after });

  Cloud.__testNow('');
  // ---------- البند ١٤: تسجيل امبارح يتكتب على امبارح ----------
  seed();
  const yTs = Date.now() - 26 * 3600 * 1000;          // امبارح
  const yDay = dayKey(yTs);
  // صلاة وقت التسجيل نفسه (مش وقت الرفع) — بوابة other-prayer بتقارن بصلاة وقت السطر
  const PKEY_AR = { fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };
  const recHM = (function () { const d = new Date(yTs); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) })();
  let curP = 'fajr';
  if (recHM >= T.Dhuhr) curP = 'dhuhr';
  if (recHM >= T.Asr) curP = 'asr';
  if (recHM >= T.Maghrib) curP = 'maghrib';
  if (recHM >= T.Isha) curP = 'isha';
  const v1 = await Cloud.voiceReport({ token: 'u_kid', groupId: 'g1', prayer: curP, text: 'صليت ' + PKEY_AR[curP], confirm: true, at: yTs });
  const yKey = 'groups/g1/log/u_kid_' + yDay + '_' + curP;
  const todayRow = store.get('groups/g1/log/u_kid_' + todayKeyLocal() + '_' + curP);
  ok('T14-1 السجل اتكتب على يوم التسجيل', v1 && v1.ok === true && !!store.get(yKey), { v1, yDay, curP, recHM });
  ok('T14-2 مفيش سطر اتحط على النهاردة', !todayRow, todayRow);


  // ---------- حالة الأوفلاين اللي الأم شايفاها: فجر ٥ الصبح اترفع ٤ العصر ----------
  seed();
  const fajrTs = (function () { const d = new Date(); d.setHours(5, 10, 0, 0); if (d.getTime() > Date.now()) d.setDate(d.getDate() - 1); return d.getTime() })();
  const fajrDay = dayKey(fajrTs);
  const vf2 = await Cloud.voiceReport({ token: 'u_kid', groupId: 'g1', prayer: 'fajr', text: 'صليت الفجر', confirm: true, at: fajrTs });
  const fajrRow = store.get('groups/g1/log/u_kid_' + fajrDay + '_fajr');
  ok('T14b-1 فجر اتسجل ٥ الصبح واترفع متأخر بيتقبل', vf2 && vf2.ok === true && !!fajrRow, { vf2, fajrDay });
  ok('T14b-2 السطر على يوم الفجر مش النهاردة', !!(fajrRow && fajrRow.date === fajrDay), fajrRow && fajrRow.date);

  // ---------- البند ١٦: missed مش صلاة ----------
  seed();
  const wk = (function () { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) })();
  store.set('groups/g1/log/u_kid_' + wk + '_fajr', { uid: 'u_kid', childId: 'c1', name: 'زياد', groupId: 'g1', prayer: 'fajr', time: '05:10', date: wk, status: 'ontime' });
  store.set('groups/g1/log/u_kid_' + wk + '_dhuhr', { uid: 'u_kid', childId: 'c1', name: 'زياد', groupId: 'g1', prayer: 'dhuhr', time: '13:00', date: wk, status: 'missed' });
  env.setUser({ uid: 'u_owner', isAnonymous: true });
  const gl = await Cloud.groupLog({ token: 'u_owner', groupId: 'g1', range: 'week' });
  const row = (gl && gl.stats || []).find(r => r.id === 'c1' || r.name === 'زياد') || {};
  ok('T16-1 missed مش محسوبة في total', row.total === 1, { row, stats: gl && gl.stats });

  // ---------- البند ١٩: ريست الطفل بكود فيه childId ----------
  seed();
  env.setUser({ uid: 'u_owner', isAnonymous: true });
  const r1 = await Cloud.resetPersonPassword({ token: 'u_owner', uid: 'u_kid' });
  const newCode = r1 && r1.code;
  const codeDoc = newCode ? store.get('codes/' + newCode) : null;
  ok('T19-1 الريست بيرجّع كود', !!(r1 && r1.ok && newCode), r1);
  ok('T19-2 الكود فيه childId وgroupId', !!(codeDoc && codeDoc.childId === 'c1' && codeDoc.groupId === 'g1'), codeDoc);
  ok('T19-3 عضوية الطفل القديمة اتشالت', !store.get('members/u_kid'), store.get('members/u_kid'));

  // ---------- البند ٢٠: كود جديد يبطّل القديم ----------
  seed();
  env.setUser({ uid: 'u_owner', isAnonymous: true });
  store.set('groups/g1/children/c1', { name: 'زياد', code: '111111', uid: 'u_old' });
  store.set('members/u_old', { role: 'child', name: 'زياد', groupId: 'g1', childId: 'c1', code: '111111' });
  store.set('codes/111111', { role: 'child', name: 'زياد', groupId: 'g1', childId: 'c1', used: true, usedBy: 'u_old' });
  const nc = await Cloud.newChildCode({ token: 'u_owner', groupId: 'g1', childId: 'c1' });
  const oldDoc = store.get('codes/111111') || {};
  ok('T20-1 كود جديد اتولد', !!(nc && nc.ok && nc.code), nc);
  ok('T20-2 الكود القديم اتعلّم مستخدم', oldDoc.used === true, oldDoc);
  ok('T20-3 عضوية الجهاز القديم اتشالت', !store.get('members/u_old'), store.get('members/u_old'));


  // ---------- البند ١٧: الترتيب في الكود (من غير orderBy) ----------
  seed();
  env.setUser({ uid: 'u_owner', isAnonymous: true });
  const d1 = new Date(Date.now() - 2 * 24 * 3600 * 1000);
  const d2 = new Date(Date.now() - 1 * 24 * 3600 * 1000);
  const k1 = d1.getFullYear() + '-' + ('0' + (d1.getMonth() + 1)).slice(-2) + '-' + ('0' + d1.getDate()).slice(-2);
  const k2 = d2.getFullYear() + '-' + ('0' + (d2.getMonth() + 1)).slice(-2) + '-' + ('0' + d2.getDate()).slice(-2);
  store.set('groups/g1/log/u_kid_' + k1 + '_fajr', { uid: 'u_kid', childId: 'c1', name: 'زياد', groupId: 'g1', prayer: 'fajr', time: '05:10', date: k1, status: 'ontime' });
  store.set('groups/g1/log/u_kid_' + k2 + '_fajr', { uid: 'u_kid', childId: 'c1', name: 'زياد', groupId: 'g1', prayer: 'fajr', time: '05:20', date: k2, status: 'ontime' });
  const gl2 = await Cloud.groupLog({ token: 'u_owner', groupId: 'g1', range: 'week' });
  const rows2 = (gl2 && gl2.rows) || [];
  ok('T17-1 الأحدث الأول في الصفوف', rows2.length >= 2 && String(rows2[0].date) >= String(rows2[1].date), rows2.map(r => r.date));

  // ---------- البند ١٣: التفريغ الفاشل مش نجاح ----------
  seed();
  const big = 'data:audio/webm;base64,' + Buffer.alloc(9000, 7).toString('base64');
  const vf = await Cloud.voiceReport({ token: 'u_kid', groupId: 'g1', prayer: 'fajr', audio: big, mime: 'audio/webm', confirm: true });
  ok('T13-1 صوت من غير تفريغ مش بيرجّع ok:true', vf && vf.ok === false, vf);
  ok('T13-2 فيها سبب واضح', !!(vf && (vf.skipped === 'empty-voice' || vf.skipped === 'transcribe-failed')), vf);

  console.log('\nRESULT pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL exception', e && e.message); process.exit(1) });
