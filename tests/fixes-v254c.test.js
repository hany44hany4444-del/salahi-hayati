// v254c — ملاحظات الجولة التانية من كلود: قفل role الكود، uid الطفل، قايمة الميديا،
// سقف ts للبوت، inbox. الفحص هنا سلوكي للميديا (بننفّذ الدوال من app.html) ونصي للقواعد.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
const cloud = fs.readFileSync(path.join(ROOT, 'cloud.js'), 'utf8');

// نستخرج الدالة من المصدر بالتوازن بين الأقواس
function grab(name){
  const start = app.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'الدالة ' + name + ' مش موجودة');
  let i = app.indexOf('{', start), depth = 0;
  for (let k = i; k < app.length; k++){
    if (app[k] === '{') depth++;
    else if (app[k] === '}'){ depth--; if (depth === 0) return app.slice(start, k + 1) }
  }
  throw new Error('مش لاقي نهاية ' + name);
}
const sandbox = {};
new Function('exports', grab('mediaOk') + '\n' + grab('audioSrc') + '\nexports.mediaOk=mediaOk; exports.audioSrc=audioSrc;')(sandbox);
const { mediaOk, audioSrc } = sandbox;

const results = [];
function ok(name, fn){ try { fn(); results.push(['ok', name]) } catch(e){ results.push(['FAIL', name + ' — ' + (e && e.message)]) } }
function has(src, needle, name){ ok(name, () => assert.ok(src.indexOf(needle) >= 0, 'ناقص: ' + needle.slice(0, 60))) }

// ١) codes: المدير مايغيّرش role
has(rules, "allow update: if (role() == 'owner' && request.resource.data.get('role','') != 'monitor')\n        || (isAdmin() && request.resource.data.get('role', '') == resource.data.get('role', ''));", 'R7 codes role lock');

// ٢) children: القيمة الجديدة لـuid لازم تكون الطفل نفسه
has(rules, "&& request.resource.data.get('uid', request.auth.uid) == request.auth.uid", 'R8 children uid self');

// ٦) ts: حد أدنى وأعلى، وللبوت كمان
ok('R9/R10/R11 سقف ts للرسايل', () => {
  // v257: صفوف البوت (bless) اتشالت من القواعد — بقت من الوركر. الفحص لباقي الرسايل.
  const caps = (rules.match(/request\.resource\.data\.get\('ts', 0\) >= request\.time\.toMillis\(\) - 172800000/g) || []).length;
  assert.ok(caps >= 2, 'عدد الحد الأدنى = ' + caps);
  // v258: فرع الأذان اتشال من القواعد (الكتابة من الوركر)
  assert.ok(!/kind', ''\) == 'adhan'/.test(rules), 'فرع الأذان لسه في القواعد');
});

// inbox
has(rules, "request.resource.data.get('fromName', '') == memberChatName()", 'R12 inbox fromName');
has(rules, "request.resource.data.get('pair', '') == request.auth.uid + '__' + uid", 'R12 inbox pair');

// ٣) الميديا: قايمة مسموحة، وبتعدّي المسافات وحروف التحكم
ok('mediaOk بيقبل PDF وصورة', () => {
  assert.strictEqual(mediaOk('data:application/pdf;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:image/png;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:text/plain;base64,AAA'), true);
});
ok('mediaOk بيرفض html وsvg', () => {
  assert.strictEqual(mediaOk('data:text/html;base64,AAA'), false);
  assert.strictEqual(mediaOk('data: text/html;base64,AAA'), false);
  assert.strictEqual(mediaOk('data:text/h\ntml;base64,AAA'), false);
  assert.strictEqual(mediaOk('data:text/ht\tml;base64,AAA'), false);
  assert.strictEqual(mediaOk('data:image/svg+xml;base64,AAA'), false);
  assert.strictEqual(mediaOk('javascript:alert(1)'), false);
});
// ٤) audioSrc: مفيش https، والميديا المسموحة بتعدّي
ok('audioSrc بيرفض https', () => assert.strictEqual(audioSrc('https://x.test/a.mp3', 'audio/webm'), ''));
ok('audioSrc بيقبل data:audio', () => assert.strictEqual(audioSrc('data:audio/webm;base64,AAA', 'audio/webm'), 'data:audio/webm;base64,AAA'));
ok('audioSrc بيقبل base64 خام', () => assert.strictEqual(audioSrc('AAAbbb', 'audio/webm'), 'data:audio/webm;base64,AAAbbb'));
ok('audioSrc بيرفض html', () => assert.strictEqual(audioSrc('data:text/html;base64,AAA', 'audio/webm'), ''));


// ---- v254d/e: الجولة الرابعة ----
has(rules, "exists(/databases/$(db)/documents/dms/$(request.resource.data.get('pair', '')))", 'R13 inbox dms exists');
ok('R14 مفيش فرع bless في القواعد (الكتابة من الوركر)', () => { assert.ok(!/kind', ''\) == 'bless'/.test(rules), 'bless branch still present'); });
has(rules, "request.resource.data.get('role', '') == me().get('role', '')", 'R15 people role مطابق');
ok('mediaOk بيقبل zip ويندوز وrar وrtf وjson وmarkdown', () => {
  assert.strictEqual(mediaOk('data:application/x-zip-compressed;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:application/x-rar-compressed;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:application/x-7z-compressed;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:application/rtf;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:application/json;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:text/markdown;base64,AAA'), true);
});
ok('الملف المرفوض بيرجع نص مش زر ميت', () => assert.ok(app.indexOf('— نوع مش مدعوم') > 0, 'مفيش نص بديل'));
ok('الرفض وقت الإرسال', () => assert.ok(app.indexOf("if (!mediaOk(data)){ toast('نوع الملف ده مش مدعوم") > 0, 'مفيش فحص وقت الإرسال'));

// v254g
has(rules, "hasOnly(['templates','adhanOk'])", 'R17 adhanOk مسموح للمشرف');
has(rules, "(isAdmin() || request.auth.uid != puid || request.resource.data.get('role', '') == me().get('role', ''))", 'R18/R19 people: مدخل نفسه بدوره، وغيره من فرع المشرف');
ok('mediaOk مش بتقبل vnd.wap.xhtml', () => assert.strictEqual(mediaOk('data:application/vnd.wap.xhtml+xml;base64,AAA'), false));
ok('mediaOk بتقبل docx', () => assert.strictEqual(mediaOk('data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,AAA'), true));
ok('audioSrc مابيقبلش mime html', () => assert.ok(audioSrc('AAAbbb','text/html').indexOf('data:text/html') < 0, 'mime اتعدى'));

// v254k
ok('mediaOk بتقبل rar الجديد وxlsm', () => {
  assert.strictEqual(mediaOk('data:application/vnd.rar;base64,AAA'), true);
  assert.strictEqual(mediaOk('data:application/vnd.ms-excel.sheet.macroEnabled.12;base64,AAA'), true);
});
has(cloud, 'function fillAdhanOk(querySnap){', 'C11 fillAdhanOk موجودة');
has(cloud, 'if (admin && !_ADHAN_MIGRATED){', 'C12 الـmigration بتشتغل لما الإدارة تفتح اللوحة');

const bad = results.filter(x => x[0] !== 'ok');
results.forEach(x => console.log(x[0] + '   ' + x[1]));
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' passed');
if (bad.length) process.exit(1);
