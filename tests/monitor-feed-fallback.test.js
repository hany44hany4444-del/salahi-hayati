// الفيد بيقع؟ المراقب لازم يستخدم آخر نسخة ناجحة محفوظة في Firestore بدل «مش متاحة».
// بيثبت كمان إن المحاولة بتتكرر مرتين قبل ما يستسلم.
import assert from 'node:assert/strict';
import { createWorker, clearFeedCache } from '../workers/sheet-settings/worker.mjs';

// يوم القاهرة النهارده (نفس حساب الوركر)
const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
const g = t => parts.find(x => x.type === t).value;
const day = g('year') + '-' + g('month') + '-' + g('day');
const month = day.slice(0, 7);
const CACHED = { fajr: '05:11', sunrise: '06:43', dhuhr: '11:59', asr: '14:41', maghrib: '16:58', isha: '18:22' };

const store = new Map([
  ['members/m1', { role: 'manager' }],
  ['monitorChat/msg1', { uid: 'm1', role: 'manager', kind: 'text', text: 'قولي حاجة عن التطبيق' }],
  ['feedLastGood/' + month, { days: { [day]: CACHED }, at: 1 }],
  ['monitorChat/msg2', { uid: 'm1', role: 'manager', kind: 'text', text: 'مواقيت الصلاة النهارده؟' }]
]);
const doc = p => ({ path: p, get: async () => ({ exists: store.has(p), data: () => store.get(p) }), set: async v => { store.set(p, v); } });
const col = p => ({ orderBy() { return this }, limit() { return this }, get: async () => ({ forEach() {}, size: 0 }) });
const db = { doc, collection: col, runTransaction: async fn => fn({ get: async r => doc(r.path).get(), set: (r, v) => doc(r.path).set(v) }) };

const env = { ENABLE_SHEET_SETTINGS: 'true', FIRESTORE_PROJECT: 'p', FIREBASE_WEB_KEY: 'k', GEMINI_API_KEY: 'g', CLIENT_ORIGINS: 'https://localhost' };

let feedCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => {
  if (String(u).includes('esa-prayer-times')) { feedCalls++; return { ok: false, status: 502, json: async () => ({ error: 'feed-unavailable' }) }; }
  return realFetch(u);
};

let factsSeen = '';
const worker = createWorker({
  token: async () => 't',
  connect: () => db,
  uid: async () => 'm1',
  chatFn: async (a) => { factsSeen = a.facts; return { ok: true, text: 'تمام', model: 'x' }; }
});

clearFeedCache();
const res = await worker.fetch(new Request('https://w.example/monitorChatReply', {
  method: 'POST',
  headers: { Origin: 'https://localhost', 'content-type': 'application/json' },
  body: JSON.stringify({ data: { messageId: 'msg1' } })
}), env);

globalThis.fetch = realFetch;

assert.equal(res.status, 200, 'الرد لازم ينجح');
assert.equal(feedCalls, 2, 'الفيد بيتجرّب مرتين قبل ما يستسلم');
assert.ok(factsSeen.includes('مواقيت النهارده:'), 'المفروض الفاكتس فيها مواقيت: ' + factsSeen);
assert.ok(factsSeen.includes(CACHED.dhuhr), 'المفروض الظهر من آخر نسخة محفوظة (' + CACHED.dhuhr + ')');
assert.equal(factsSeen.includes('مش متاحة دلوقتي'), false, 'مايقولش إن المواقيت مش متاحة وفيها نسخة محفوظة');
// v271: سؤال المواقيت بقى بيتجاوب من مصدر المواقيت نفسه (Aladhan) مش من الموديل
let prayerHitModel = false;
const w2 = createWorker({
  token: async () => 't',
  connect: () => db,
  uid: async () => 'm1',
  chatFn: async () => { prayerHitModel = true; return { ok: true, text: 'x', model: 'x' } }
});
clearFeedCache();
const res2 = await w2.fetch(new Request('https://w.example/monitorChatReply', {
  method: 'POST',
  headers: { Origin: 'https://localhost', 'content-type': 'application/json' },
  body: JSON.stringify({ data: { messageId: 'msg2' } })
}), env);
assert.equal(res2.status, 200);
assert.equal(prayerHitModel, false, 'سؤال المواقيت مايروحش للموديل');
console.log('monitor feed fallback: ok');
