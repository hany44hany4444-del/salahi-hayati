// إعدادات الشيت وفهم كلام الأطفال — منطق محلي بحت.
const fs = require('fs');
const S = require('../sheet-settings.js');
let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; return } fail++; console.log('FAIL', n, e === undefined ? '' : JSON.stringify(e).slice(0, 240)) };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), {got: a, want: b});

const base = {
  version: 1,
  prayers: [
    {key: 'fajr', label: 'الفجر', synonyms: ['الفجر', 'فجر', 'صلاة الصبح']},
    {key: 'dhuhr', label: 'الظهر', synonyms: ['الظهر', 'ظهر']},
    {key: 'asr', label: 'العصر', synonyms: ['العصر', 'عصر']},
    {key: 'maghrib', label: 'المغرب', synonyms: ['المغرب', 'مغرب']},
    {key: 'isha', label: 'العشاء', synonyms: ['العشاء', 'عشا']}
  ],
  doneWords: ['صليت', 'سجلت', 'خلصت'],
  lateWords: ['متأخر', 'بعد الوقت', 'فاتتني'],
  excusedWords: ['مريض', 'مسافر', 'عذر'],
  rules: {requirePrayerName: true, allowFuture: false}
};

const v = S.validate(base);
eq('valid settings accepted', v.ok, true);
const settings = v.settings;

eq('missing prayer rejected', S.validate({...base, prayers: base.prayers.slice(0, 4)}).ok, false);
eq('duplicate prayer rejected', S.validate({...base, prayers: [base.prayers[0], ...base.prayers]}).ok, false);
eq('bad key rejected', S.validate({...base, prayers: [{key: 'nope', label: 'x', synonyms: ['x']}, ...base.prayers.slice(1)]}).ok, false);
eq('empty synonyms rejected', S.validate({...base, prayers: [{key: 'fajr', label: 'الفجر', synonyms: []}, ...base.prayers.slice(1)]}).ok, false);
eq('missing doneWords rejected', S.validate({...base, doneWords: []}).ok, false);
eq('not an object rejected', S.validate(null).ok, false);
eq('wrong version rejected', S.validate({...base, version: 2}).ok, false);

const at = (h, m) => new Date(2026, 11, 14, h, m, 0);
const ctx = {now: at(13, 0), times: {fajr: '05:01', dhuhr: '11:44', asr: '14:35', maghrib: '16:55', isha: '18:17'}};
const u = (t, c) => S.understand(t, settings, c || ctx);

eq('explicit done', [u('صليت الفجر').ok, u('صليت الفجر').prayer, u('صليت الفجر').kind], [true, 'fajr', 'done']);
eq('synonym variant', u('صلاة الصبح خلصت').prayer, 'fajr');
eq('diacritics ignored', u('صَلَّيْتُ الْعَصْر').prayer, 'asr');
eq('ta marbuta normalised', u('صليت العشا').prayer, 'isha');
eq('late beats done', u('صليت الظهر متأخر').kind, 'late');
eq('excused beats late', u('فاتتني الظهر وانا مريض').kind, 'excused');
eq('no prayer name refused', [u('صليت').ok, u('صليت').reason], [false, 'need-prayer']);
eq('no intent refused', [u('الفجر').ok, u('الفجر').reason], [false, 'no-intent']);
eq('gibberish refused', u('ابغى العب').reason, 'need-prayer');
eq('empty refused', u('   ').reason, 'empty');
eq('too long refused', S.understand('ا'.repeat(501), settings, ctx).reason, 'too-long');
eq('future prayer refused', [u('صليت العصر').ok, u('صليت العصر').reason], [false, 'future-prayer']);
eq('past prayer accepted', u('صليت الظهر').ok, true);
eq('allowFuture lets it through', S.understand('صليت العصر', {...settings, rules: {requirePrayerName: true, allowFuture: true}}, ctx).ok, true);
eq('no times means no future check', S.understand('صليت العصر', settings, {now: at(6, 0)}).ok, true);
eq('requirePrayerName false allows bare intent', S.understand('صليت', {...settings, rules: {requirePrayerName: false, allowFuture: false}}, ctx).ok, true);
eq('invalid settings refused at understanding', S.understand('صليت الفجر', {...settings, doneWords: []}, ctx).reason, 'settings-invalid');
eq('confidence full when prayer known', u('صليت الفجر').confidence, 1);

// التوضيح بدل التخمين
const P = {prayer: 'asr', kind: 'done'};
eq('need-prayer asks', [u('صليت').clarify, typeof u('صليت').ask], [true, 'string']);
eq('no-intent asks', [u('العصر').clarify, u('العصر').ask.indexOf('العصر') >= 0], [true, true]);
eq('gibberish with prayer asks', u('ابغى العصر').reason, 'no-intent');
eq('future asks too', u('صليت العصر').clarify, true);
eq('confirm yes', S.resolvePending(P, 'أيوه', settings, ctx), {action: 'confirm', prayer: 'asr', kind: 'done'});
eq('confirm tamam', S.resolvePending(P, 'تمام', settings, ctx).action, 'confirm');
eq('cancel no', S.resolvePending(P, 'لا', settings, ctx).action, 'cancel');
eq('correction to another prayer', [S.resolvePending(P, 'صليت المغرب', settings, ctx).action, S.resolvePending(P, 'صليت المغرب', settings, ctx).prayer], ['correct', 'maghrib']);
eq('unclear stays unclear', S.resolvePending(P, 'مش فاهم', settings, ctx).action, 'unclear');
eq('unclear keeps asking', S.resolvePending(P, 'مش فاهم', settings, ctx).clarify, true);
eq('empty answer unclear', S.resolvePending(P, '   ', settings, ctx).action, 'unclear');
eq('no prayer no confirm without pending', S.resolvePending(null, 'أيوه', settings, ctx).action, 'unclear');

// الشكلين: مصفوفة (زي Firestore) وكائن (زي validate) — لازم يشتغلوا في الفهم
const asObject = S.validate(base).settings;
eq('object form works', S.understand('صليت الفجر', asObject, ctx).ok, true);
eq('array form works', S.understand('صليت الفجر', base, ctx).ok, true);
eq('array form clarify', S.understand('العصر', base, ctx).clarify, true);
eq('object form clarify', S.understand('العصر', asObject, ctx).clarify, true);
eq('resolvePending with array form', S.resolvePending({prayer:'asr',kind:'done'}, 'أيوه', base, ctx).action, 'confirm');

// «none» مش اسم صلاة: مينفعش يتأكد على صلاة فاضية
eq('confirm with none prayer refuses', S.resolvePending({prayer:'none',kind:'none'}, 'أيوه', settings, ctx).action, 'unclear');
eq('confirm with null prayer refuses', S.resolvePending({prayer:null,kind:'done'}, 'أيوه', settings, ctx).action, 'unclear');

const raw = fs.readFileSync(require.resolve('../sheet-settings.js'), 'utf8');
// نشيل التعليقات قبل الفحص: الكود نفسه هو اللي يهم
const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
ok('no network', !/fetch\s*\(|XMLHttpRequest|https?:\/\//.test(src), src.match(/fetch|http/));
ok('no model names in code', !/gemini|openai|groq|claude/i.test(src), src.match(/gemini|openai|groq|claude/i));

console.log('pass', pass, 'fail', fail);
if (fail) process.exit(1);
