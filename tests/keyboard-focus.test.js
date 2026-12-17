// الكيبورد مايقفلش وانت بتكتب: البولّ (كل ٥ ثواني) مابيعيدش بناء الشريط،
// وأي إعادة رسم بترجّع التركيز والمؤشر.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');

// ١) البول في غرفة المراقب بيرسم الرسايل بس (monPaint) مش render كامل
const poll = src.slice(src.indexOf('function startMonPoll(){'), src.indexOf('function monUid(){'));
assert.ok(/monLoad\(false\)/.test(poll), 'البول لازم ينادي monLoad');
assert.equal(/render\(\)/.test(poll), false, 'البول مايعملش render كامل');

// ٢) monLoad بيستخدم monPaint في مسار النجاح والفشل
const ml = src.slice(src.indexOf('function monLoad(initial){'), src.indexOf('function monMarkSeen(){'));
assert.ok(/if\(!monPaint\(\)\) render\(\)/.test(ml), 'monLoad لازم يستخدم monPaint');
const badLines = ml.split('\n').filter(l => /render\(\)/.test(l) && !/monPaint/.test(l) && !/initial/.test(l));
assert.deepEqual(badLines, [], 'مفيش render مباشر في monLoad غير التحميل الأول');

// ٣) monSend كمان
const ms = src.slice(src.indexOf('function monSend(kind, payload, done){'), src.indexOf('function sendMonitorText(){'));
assert.ok(ms.indexOf('monPaint()') > 0, 'monSend لازم يستخدم monPaint');

// ٤) render بيحفظ ويرجّع التركيز والمؤشر
const r = src.slice(src.indexOf('function render(){'), src.indexOf('function arNum('));
assert.ok(/_afId/.test(r), 'render لازم يحفظ العنصر المركّز');
assert.ok(/setSelectionRange\(_afS,_afE\)/.test(r), 'render لازم يرجّع مكان المؤشر');
assert.ok(/_back\.focus\(\)/.test(r), 'render لازم يرجّع التركيز');

// ٥) الشريط نفسه مش جوه أي حاجة بتتبني من جديد مع كل رسالة
assert.ok(/id="monChatList"/.test(src) && /id="monScrollBox"/.test(src), 'قائمة الرسايل لها حاوية لوحدها');

console.log('keyboard focus checks passed');
