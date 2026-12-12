// v254f — نص رسالة الأذان: مسموح من نصوص الجروب اللي الإدارة حفظتها، أو الافتراضي.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { makeEnv } = require('./fb-mock.js');
const ROOT = path.join(__dirname, '..');
const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const cloud = fs.readFileSync(path.join(ROOT, 'cloud.js'), 'utf8');

const results = [];
function ok(name, fn){ try { fn(); results.push(['ok', name]) } catch(e){ results.push(['FAIL', name + ' — ' + (e && e.message)]) } }

ok('R16 قاعدة الأذان بتشترط نص من adhanOk أو الافتراضي', () => {
  assert.ok(rules.indexOf("in get(/databases/$(db)/documents/groups/$(gid)).data.get('adhanOk', [])") > 0, 'مافيش شرط adhanOk');
  ['الفجر','الظهر','العصر','المغرب','العشاء'].forEach(ar => {
    assert.ok(rules.indexOf('حان وقت صلاة ' + ar + ' - صلّي وسجّل') > 0, 'ناقص افتراضي ' + ar);
  });
});
ok('C7 saveTemplates بيكتب adhanOk', () => {
  assert.ok(cloud.indexOf('adhanOk:adhanOk') > 0, 'saveTemplates مش بيكتب adhanOk');
});

(async function(){
  const env = makeEnv();
  global.window = global;
  global.FIREBASE_CONFIG = { projectId:'demo-salahi', apiKey:'x' };
  global.firebase = { apps: [{}], initializeApp(){}, firestore: () => env.db, auth: () => env.auth };
  global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
  global.fetch = function(){ return Promise.resolve({ ok:false, json: () => Promise.resolve({}) }) };
  require(path.join(ROOT, 'cloud.js'));
  const Cloud = global.Cloud, store = env.store;
  store.set('members/u_sup', { role:'supervisor', name:'مشرف', groupIds:['g1'] });
  store.set('groups/g1', { name:'جروب ١١ سنة' });
  env.setUser({ uid:'u_sup' });
  const r = await Cloud.saveTemplates({ token:'u_sup', groupId:'g1', templates:{ fajr:['قوم صلّي الفجر','الفجر أحلى'], dhuhr:'وقت الظهر' } });
  ok('saveTemplates نجح', () => assert.ok(r && r.ok, JSON.stringify(r)));
  const g = store.get('groups/g1') || {};
  ok('adhanOk اتكتب بالنصوص', () => {
    assert.ok(Array.isArray(g.adhanOk), 'adhanOk مش مصفوفة: ' + JSON.stringify(g.adhanOk));
    assert.deepStrictEqual(g.adhanOk.slice().sort(), ['الفجر أحلى','قوم صلّي الفجر','وقت الظهر'].sort());
  });


  // v254l: قالب قديم متخزن كنص (مش مصفوفة) — حفظ صلاة تانية مينفعش يرمي TypeError
  store.set('members/u_sup', { role:'supervisor', name:'مشرف', groupIds:['g1','g2'] });
  store.set('groups/g2', { name:'جروب قديم', templates:{ asr:'نص عصر قديم' } });
  const r2 = await Cloud.saveTemplates({ token:'u_sup', groupId:'g2', templates:{ fajr:['فجر جديد'] } });
  ok('saveTemplates مع قالب نصي قديم', () => assert.ok(r2 && r2.ok, JSON.stringify(r2)));
  const g2 = store.get('groups/g2') || {};
  ok('adhanOk فيه النص القديم والجديد', () => {
    assert.ok(Array.isArray(g2.adhanOk), 'مش مصفوفة');
    assert.ok(g2.adhanOk.indexOf('نص عصر قديم') > -1, 'النص القديم ضاع: ' + JSON.stringify(g2.adhanOk));
    assert.ok(g2.adhanOk.indexOf('فجر جديد') > -1, 'الجديد ضاع');
  });

  const bad = results.filter(x => x[0] !== 'ok');
  results.forEach(x => console.log(x[0] + '   ' + x[1]));
  console.log('\n' + (results.length - bad.length) + '/' + results.length + ' passed');
  if (bad.length) process.exit(1);
})();
