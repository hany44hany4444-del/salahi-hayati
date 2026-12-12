// v254b — اختبارات إصلاحات مراجعة كلود على الفرق
// كل اختبار بيثبت إن الإصلاح موجود ومش ممكن يرجع بالغلط، والتنضيف التجريبي
// ليه اختبار سلوكي حقيقي على fb-mock.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { makeEnv } = require('./fb-mock.js');

const ROOT = path.join(__dirname, '..');
const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const cloud = fs.readFileSync(path.join(ROOT, 'cloud.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');

const MEDIA_RE = String.raw`/^data:(?!text\/html|image\/svg|application\/xhtml)/i`;
const results = [];
function ok(name, fn){ try { fn(); results.push(['pass', name]) } catch(e){ results.push(['FAIL', name + ' — ' + (e && e.message)]) } }
function has(src, needle, name){ ok(name, () => assert.ok(src.indexOf(needle) >= 0, 'ناقص: ' + needle.slice(0, 70))) }

// ١) members create بتقارن groupIds وstaffId مع مستند الكود
has(rules, "request.resource.data.get('groupIds', []) == get(/databases/$(db)/documents/codes/$(request.resource.data.code)).data.get('groupIds', [])", 'R1 members create groupIds');
has(rules, "request.resource.data.get('staffId', null) == get(/databases/$(db)/documents/codes/$(request.resource.data.code)).data.get('staffId', null)", 'R1 members create staffId');
// قاعدة تعليم الكود مستخدم مابقاش فيها groupIds
ok('R1 codes update hasOnly مافيهاش groupIds', () => {
  assert.ok(rules.indexOf("hasOnly(['used','usedBy','usedAt','groupIds'])") < 0, 'لسه فيها groupIds');
});

// ٢) members update: المدير على مشرف/طفل بس، وgroupIds مفتوحة (assignSupervisor)
ok('R2 members update manager مش بيقفل groupIds', () => {
  const i = rules.indexOf("// v254b: المدير يعدّل مشرف/طفل بس");
  assert.ok(i > 0, 'الشرط الجديد مش موجود');
  const seg = rules.slice(i, i + 400);
  assert.ok(/in \['supervisor','child'\]/.test(seg), 'مافيش قيد على الدور المستهدف');
  assert.ok(seg.indexOf("get('groupIds', []) ==") < 0, 'لسه بيقفل groupIds');
});

// ٣) log create: childId + معرّف السطر
has(rules, "logId == request.auth.uid + '_' + request.resource.data.get('date', '') + '_' + request.resource.data.get('prayer', '')", 'R3 log create logId');
has(rules, "request.resource.data.get('childId', '') == (role() == 'child' ? me().get('childId', '') : '')", 'R3 log create childId');

// ٤) children update بتقبل uid:null
has(rules, "(resource.data.get('uid', null) == null || resource.data.uid == request.auth.uid)", 'R4 children update uid null');

// ٥) submitPrayer بترجّع kept على missed
has(cloud, "if (ex && ex.status !== 'missed') return {ok:true, time:ex.time||time, kept:true};", 'C1 submitPrayer missed');
has(cloud, "createdAt:(ex && ex.createdAt) || Date.now()", 'C1 submitPrayer createdAt');

// ٦) سقف ts في الكود والقواعد
has(cloud, "last <= Date.now()+3600000", 'C2 chatList ts cap');
has(rules, "request.resource.data.get('ts', 0) <= request.time.toMillis() + 3600000", 'R6 chat ts cap');

// ٧) newChildCode بتحذف الكود القديم لو التحديث اترفض
ok('C3 newChildCode delete fallback', () => {
  const i = cloud.indexOf("usedBy:'replaced'");
  assert.ok(i > 0, 'مفيش تعليم للكود القديم');
  const seg = cloud.slice(i, i + 400);
  assert.ok(seg.indexOf('.delete()') > 0, 'مافيش حذف بديل');
});

// ٨) الملفات (PDF/مستندات) بتتفتح تاني
ok('A1 msgHtml file allowlist', () => {
  assert.ok(app.indexOf("kind==='file') body = mediaOk(m.media)") > 0, 'msgHtml مش بيستخدم mediaOk');
  assert.ok(app.indexOf("var safeMedia = mediaOk(m.media)") > 0, 'safeMedia مش بيستخدم mediaOk');
  assert.ok(app.indexOf('function mediaOk(x){') > 0, 'mediaOk مش موجودة');
});

// ٩) avInner وaudioSrc بنفس الفحص
ok('A3 avInner صورة بس ومن غير svg', () => {
  assert.ok(app.indexOf('&& /^data:image\\/(?!svg)/i.test(String(PHOTOS[uid])') > 0, 'فحص الصورة مش متظبط');
});
ok('A4 audioSrc من غير https', () => {
  assert.ok(app.indexOf("if (/^https:\\/\\//i.test(s)) return s;") < 0, 'لسه بيرجّع https');
  assert.ok(app.indexOf('if (mediaOk(s)) return s;') > 0, 'audioSrc مش بيستخدم mediaOk');
});

// ١٠) obAdd/obFlush
has(app, "if (v===null){ try{ toast('التسجيل اتحفظ من غير الصوت", 'A5 obAdd lastErr');
has(app, "if (!item.text){ obRemove(item.id); next(); return }", 'A6 obFlush نص بدل الصوت الضايع');

// ١٧) orderBy رجع في التلات استعلامات
ok('C4 orderBy رجع في التلات استعلامات على الأقل', () => {
  // v254f: ميزة المراقب في غرفة المشرفين زوّدت استعلام رابع بنفس الـorderBy،
  // فالتأكيد بقى «٣ على الأقل» + الشرط الأهم تحت: مفيش limit من غير orderBy.
  const n = (cloud.match(/\.orderBy\('date','desc'\)/g) || []).length;
  assert.ok(n >= 3, 'عدد orderBy = ' + n);
  const bad = (cloud.match(/\.where\('date','>=',[a-z.]+\)\.limit\(2000\)/g) || []).length;
  assert.strictEqual(bad, 0, 'لسه فيه limit من غير orderBy: ' + bad);
});

// ---------- سلوكي: التنضيف التجريبي بيرفض جروب مش تجريبي ----------
(async function(){
  const env = makeEnv();
  global.window = global;
  global.FIREBASE_CONFIG = { projectId:'demo-salahi', apiKey:'x' };
  global.firebase = { apps: [{}], initializeApp(){}, firestore: () => env.db, auth: () => env.auth };
  global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
  global.fetch = function(){ return Promise.resolve({ ok:false, json: () => Promise.resolve({}) }) };
  require(path.join(ROOT, 'cloud.js'));
  const Cloud = global.Cloud, store = env.store;
  const TK = '2026-12-11';
  store.set('members/u_mgr', { role:'manager', name:'مدير' });
  store.set('groups/g_real', { name:'جروب حقيقي' });            // مش تجريبي
  store.set('groups/g_test', { name:'جروب تجريبي', isTest:true });
  env.setUser({ uid:'u_mgr' });
  store.set('groups/g_real/log/u_kid_'+TK+'_dhuhr', { uid:'u_kid', childId:'c1', name:'يوسف', prayer:'dhuhr', time:'11:50', status:'ontime', date:TK });
  store.set('groups/g_test/log/u_kid_'+TK+'_dhuhr', { uid:'u_kid', childId:'c1', name:'يوسف', prayer:'dhuhr', time:'11:50', status:'ontime', date:TK });

  let err = null;
  try { await Cloud.cleanTest({ token:'u_mgr', groupId:'g_real', confirm:true }) } catch(e){ err = e }
  ok('T1 cleanTest بيرفض جروب مش تجريبي', () => assert.ok(err && /isTest/.test(err.message), 'مارفضش: ' + (err && err.message)));
  ok('T1 سجلات الجروب الحقيقي مالمستش', () => assert.ok(store.get('groups/g_real/log/u_kid_'+TK+'_dhuhr'), 'السطر اتمسح'));

  const r = await Cloud.cleanTest({ token:'u_mgr', groupId:'g_test', confirm:true });
  ok('T2 cleanTest بيمسح الجروب التجريبي', () => assert.ok(r && r.ok && r.deleted === 1, 'deleted=' + (r && r.deleted)));
  ok('T2 سطر الجروب التجريبي اتمسح', () => assert.ok(!store.get('groups/g_test/log/u_kid_'+TK+'_dhuhr'), 'لسه موجود'));

  const bad = results.filter(x => x[0] !== 'pass');
  results.forEach(x => console.log((x[0] === 'pass' ? 'ok   ' : 'FAIL ') + x[1]));
  console.log('\n' + (results.length - bad.length) + '/' + results.length + ' passed');
  if (bad.length) process.exit(1);
})();
