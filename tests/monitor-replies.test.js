// ردود المراقب: قوالب محصورة، بدون أي موديل أو شبكة.
const assert = require('assert');
const fs = require('fs');
const R = require('../monitor-replies.js');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; return } fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)) };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), {got: a, want: b});

const times = {fajr: '05:01', sunrise: '06:33', dhuhr: '11:44', asr: '14:35', maghrib: '16:55', isha: '18:17'};

eq('classify times', R.classify('مواعيد الصلاة النهاردة'), 'times');
eq('classify times question', R.classify('الفجر امتى؟'), 'times');
eq('classify done', R.classify('صليت الفجر'), 'done');
eq('classify recording', R.classify('الرسالة الصوتية مش ظاهرة'), 'done');
eq('classify sheet', R.classify('الشيت فيه ايه'), 'sheet');
eq('classify report', R.classify('عايز تقرير المجموعة'), 'sheet');
eq('classify guidance', R.classify('مين كسب الماتش'), 'guidance');
eq('classify empty', R.classify('   '), 'guidance');

const t = R.reply('مواعيد الصلاة النهاردة', {times});
eq('times kind', t.kind, 'times');
ok('times lists all five', ['الفجر','الظهر','العصر','المغرب','العشاء'].every((n) => t.text.includes(n)), t.text);
ok('times carries official values', t.text.includes('05:01') && t.text.includes('18:17'), t.text);
eq('single prayer filtered', R.reply('الظهر امتى', {times}).text, 'مواعيد النهارده (الهيئة المصرية العامة للمساحة): الظهر 11:44');
ok('no times means no invention', !/\d\d:\d\d/.test(R.reply('مواعيد الصلاة', {}).text), R.reply('مواعيد الصلاة', {}).text);

const d1 = R.reply('صليت الفجر', {log: {fajr: true, dhuhr: false}});
eq('done kind', d1.kind, 'done');
ok('done confirms recorded prayer', d1.text.includes('الفجر') && d1.text.includes('متسجلة'), d1.text);
const d2 = R.reply('الظهر', {log: {fajr: true, dhuhr: false}});
ok('unrecorded prayer named', d2.text.includes('الظهر') && d2.text.includes('لسه مش متسجلة'), d2.text);
const d3 = R.reply('ايه اللي ناقص النهارده', {log: {fajr: true, dhuhr: true, asr: false, maghrib: false, isha: false}});
ok('missing list', d3.text.includes('العصر') && d3.text.includes('المغرب') && d3.text.includes('العشاء') && !d3.text.includes('الفجر'), d3.text);
ok('no log means no claim', R.reply('صليت', {}).text.includes('مش شايف سجل'), R.reply('صليت', {}).text);

eq('sheet count', R.reply('الشيت', {sheet: {count: 7}}).text, 'الشيت فيه 7 تسجيل النهارده.');
ok('sheet late names', R.reply('تقرير', {sheet: {count: 3, late: ['آدم', 'مريم']}}).text.includes('آدم'), R.reply('تقرير', {sheet: {count: 3, late: ['آدم']}}).text);
ok('empty sheet', R.reply('الشيت', {sheet: {count: 0}}).text.includes('مفيش تسجيلات'), R.reply('الشيت', {sheet: {count: 0}}).text);
ok('no sheet data points to supervisor', R.reply('الشيت', {}).text.includes('شاشة المشرف'), R.reply('الشيت', {}).text);

const g = R.reply('عايز ألعب');
eq('guidance kind', g.kind, 'guidance');
ok('guidance says scope', g.text.includes('مواعيد الصلاة') && g.text.includes('الشيت'), g.text);
eq('guidance is constant', R.guidance(), g.text);

// ضمان البنية: مفيش أي شبكة أو موديل في الملف
const src = fs.readFileSync(require.resolve('../monitor-replies.js'), 'utf8');
ok('no network calls', !/fetch\s*\(|XMLHttpRequest|https?:\/\//.test(src), src.match(/fetch|http/));
ok('no model names', !/gemini|openai|groq|claude|anthropic|workers ai/i.test(src));
ok('no storage writes', !/localStorage|indexedDB|firebase/.test(src));


/* ٤) إعلان المشرف */
const SUP = 'غداً التدريب الساعة ٦ بدل ٧، واللي مش هيجي يقول قبلها.';
const a = R.reply(SUP, {from: 'supervisor'});
eq('supervisor message is an announcement', a.kind, 'announce');
eq('announcement passes the words verbatim', a.text, SUP);
eq('announcement carries a label', a.label, 'إعلان من المشرف');
ok('announcement is not one of the three templates', !['times','done','sheet','guidance'].includes(a.kind));
eq('empty announcement refused', R.reply('   ', {from: 'supervisor'}).ok, false);
eq('long announcement refused', R.reply('ا'.repeat(501), {from: 'supervisor'}).ok, false);
eq('announcement with a link refused', R.reply('خش على https://x.test', {from: 'supervisor'}).ok, false);
eq('announcement with a phone handle refused', R.reply('كلمني على @someone', {from: 'supervisor'}).ok, false);
eq('499 chars accepted', R.reply('ا'.repeat(499), {from: 'supervisor'}).ok, true);
// نفس النص من طفل بيروح للقوالب، مش للإعلان
eq('same text from a child is not an announcement', R.reply(SUP, {from: 'child'}).kind, 'guidance');
eq('supervisor announcement does not need times', R.reply('مواعيد النهارده اتغيرت', {from: 'supervisor'}).kind, 'announce');

console.log('pass', pass, 'fail', fail);
if (fail) process.exit(1);
