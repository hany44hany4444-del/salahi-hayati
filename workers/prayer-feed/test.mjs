// اختبارات خدمة مواعيد الصلاة. بتشتغل محليًا فقط، من غير شبكة:
// صفحة النموذج والنتيجة محفوظتان من الموقع الرسمي، والطلب كله بيتحاكى.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {clock, form, rows, fetchMonth, createFeed, daysInMonth} from './worker.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, 'fixtures', name), 'utf8');
const FORM = fixture('monthly-form.htm');
const RESULT = fixture('monthly-result.htm');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; return }
  fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400));
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), {got: a, want: b});

/* ---------- ١) تحويل الوقت ---------- */
eq('clock 5:9 ص', clock('٥:٩ ص'), '05:09');
eq('clock 12:01 ص', clock('12:01 ص'), '00:01');
eq('clock 12:01 م', clock('12:01 م'), '12:01');
eq('clock 2:35 م', clock('٢:٣٥ م'), '14:35');
for (const bad of ['13:01 م', '7:65 ص', '7:01 PM', '07:01', '0:00 ص']) {
  let threw = false;
  try { clock(bad) } catch { threw = true }
  ok('clock rejects ' + bad, threw);
}

/* ---------- ٢) نموذج الشهر من الصفحة الرسمية ---------- */
const parsed = form(FORM);
ok('form city is القاهرة after tatweel strip', parsed.city.replace(/ـ/g, '') === 'القاهرة', parsed.city);
ok('form keeps viewstate', !!parsed.hidden.__VIEWSTATE && !!parsed.hidden.__EVENTVALIDATION);
ok('form month list has 1..12', [1, 12].every((m) => parsed.months.includes(String(m))), parsed.months.slice(0, 4));

/* ---------- ٣) جدول الشهر الكامل من الصفحة الرسمية ---------- */
const month = rows(RESULT, 2026, 12, {complete: true});
eq('december day count', Object.keys(month).length, daysInMonth(2026, 12));
eq('2026-12-01', month['2026-12-01'], {fajr: '05:01', sunrise: '06:33', dhuhr: '11:44', asr: '14:35', maghrib: '16:55', isha: '18:17'});
ok('times increase within each day', Object.values(month).every((d) => {
  const t = [d.fajr, d.sunrise, d.dhuhr, d.asr, d.maghrib, d.isha];
  return t.every((v, i) => i === 0 || v > t[i - 1]);
}));
eq('other year is empty', rows(RESULT, 2027, 12), {});

/* ---------- ٤) رفض الأشكال الغلط ---------- */
const grid = (lines, header = ['المدينة', 'التاريخ الميلادي', 'التاريخ الهجري', 'فجر', 'شروق', 'ظهر', 'عصر', 'مغرب', 'عشاء']) =>
  '<table id="placeholder1_GridView1">' + [header, ...lines].map((l) => '<tr>' + l.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</table>';
const ROW = ['القاهرة', '2026-12-13', 'تاريخ اختباري', '٥:٩ ص', '٦:٤٢ ص', '١١:٤٩ ص', '٢:٣٧ م', '٤:٥٦ م', '٦:١٩ م'];
const throws = (name, fn) => {
  let threw = false;
  try { fn() } catch { threw = true }
  ok(name, threw);
};
eq('single row parses', rows(grid([ROW]), 2026, 12)['2026-12-13'].asr, '14:37');
eq('other city ignored', rows(grid([['الجيزة', ...ROW.slice(1)]]), 2026, 12), {});
throws('duplicate rows rejected', () => rows(grid([ROW, ROW]), 2026, 12));
throws('reordered times rejected', () => rows(grid([[...ROW.slice(0, 3), ...ROW.slice(3).reverse()]]), 2026, 12));
throws('missing grid rejected', () => rows('<html>no grid</html>', 2026, 12));
throws('incomplete month rejected', () => rows(grid([ROW]), 2026, 12, {complete: true}));

/* ---------- ٥) الشبكة المحاكاة ---------- */
const daily = (date, row = ROW) => grid([[row[0], date, row[2], ...row.slice(3)]]);
const respond = (html, {status = 200, cookie} = {}) => new Response(html, {status, headers: cookie ? {'set-cookie': cookie} : {}});
const recorder = (routes) => {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({url, method: init.method || 'GET', body: init.body || '', cookie: init.headers && init.headers.Cookie});
    const route = routes(url, init);
    if (route instanceof Error) throw route;
    return route;
  };
  return {impl, calls};
};
const fixed = new Date('2026-12-14T09:00:00Z');

// مسار الشهر الكامل
{
  const {impl, calls} = recorder((url, init) => (init.method === 'POST' ? respond(RESULT) : respond(FORM, {cookie: 'ASP.NET_SessionId=abc; path=/'})));
  const data = await fetchMonth(2026, 12, {fetchImpl: impl, now: fixed});
  eq('monthly source', data.source, 'https://www.esa.gov.eg/monthlymwaket.aspx');
  eq('monthly month key', data.month, '2026-12');
  eq('monthly days', Object.keys(data.days).length, 31);
  ok('monthly updatedAt fresh', Date.parse(data.updatedAt) === +fixed, data.updatedAt);
  eq('monthly two calls', calls.length, 2);
  ok('post carries session cookie', calls[1].cookie === 'ASP.NET_SessionId=abc', calls[1].cookie);
  ok('post carries viewstate and cairo', /__VIEWSTATE=/.test(calls[1].body) && decodeURIComponent(calls[1].body).includes('القـاهـرة'), calls[1].body.slice(0, 120));
}

// شهر ناقص → الرجوع لليوم الحالي فقط من صفحة اليوم
{
  const partial = grid([ROW, ['القاهرة', '2026-12-14', 'هجري', '٥:١٠ ص', '٦:٣٤ ص', '١١:٤٥ ص', '٢:٣٦ م', '٤:٥٦ م', '٦:١٨ م']]);
  const todayRow = ['القاهرة', '2026-12-14', 'هجري', '٥:١٠ ص', '٦:٣٤ ص', '١١:٤٥ ص', '٢:٣٦ م', '٤:٥٦ م', '٦:١٨ م'];
  const {impl} = recorder((url, init) => (init.method === 'POST' ? respond(partial) : url.includes('monthlymwaket') ? respond(FORM) : respond(daily('2026-12-14', todayRow))));
  const data = await fetchMonth(2026, 12, {fetchImpl: impl, now: fixed});
  eq('daily fallback source', data.source, 'https://www.esa.gov.eg/praytimes.aspx');
  eq('daily fallback keeps only today', Object.keys(data.days), ['2026-12-14']);
  eq('daily fallback fajr', data.days['2026-12-14'].fajr, '05:10');
}

// اليوم الرسمي مش فيه تاريخ اليوم → فشل، مش تخمين
{
  const {impl} = recorder((url, init) => (init.method === 'POST' ? respond(grid([ROW])) : url.includes('monthlymwaket') ? respond(FORM) : respond(daily('2026-12-01'))));
  const data = await fetchMonth(2026, 12, {fetchImpl: impl, now: fixed});
  eq('no today row means empty days', data.days, {});
  eq('no today row means no updatedAt', data.updatedAt, null);
}

// الموقع واقع خالص
{
  const {impl} = recorder(() => new Error('offline'));
  const data = await fetchMonth(2026, 12, {fetchImpl: impl, now: fixed});
  eq('offline gives empty days', data.days, {});
}

/* ---------- ٦) الـHTTP ---------- */
const withFetch = (routes) => {
  const {impl, calls} = recorder(routes);
  const handler = createFeed({fetchImpl: impl, now: () => fixed});
  return {handler, calls};
};
const req = (path, method = 'GET') => new Request('https://feed.example' + path, {method});

{
  const {handler} = withFetch((url, init) => (init.method === 'POST' ? respond(RESULT) : respond(FORM)));
  const r = await handler(req('/esa-prayer-times.json?month=2026-12'));
  const body = await r.json();
  eq('http ok status', r.status, 200);
  eq('http shape', [body.schema, body.city, body.timezone, body.month], [1, 'Cairo', 'Africa/Cairo', '2026-12']);
  eq('http days', Object.keys(body.days).length, 31);
  eq('http cors', r.headers.get('Access-Control-Allow-Origin'), '*');
}
{
  const {handler} = withFetch(() => respond(FORM));
  eq('bad month 400', (await handler(req('/esa-prayer-times.json?month=2026-13'))).status, 400);
  eq('missing month 400', (await handler(req('/esa-prayer-times.json'))).status, 400);
  eq('day outside month 400', (await handler(req('/esa-prayer-times.json?month=2026-12&day=2026-11-30'))).status, 400);
  eq('unknown path 404', (await handler(req('/nope'))).status, 404);
  eq('post 405', (await handler(req('/esa-prayer-times.json?month=2026-12', 'POST'))).status, 405);
  eq('healthz 200', (await handler(req('/healthz'))).status, 200);
}
{
  const {handler} = withFetch(() => new Error('offline'));
  const r = await handler(req('/esa-prayer-times.json?month=2026-12'));
  eq('feed down is 502', r.status, 502);
  eq('feed down says so', (await r.json()).error, 'feed-unavailable');
}
{
  // الكاش بيمنع النداء التاني على الموقع الرسمي
  const store = new Map();
  const cache = {match: async (k) => store.get(k.url), put: async (k, v) => void store.set(k.url, v)};
  const {impl, calls} = recorder((url, init) => (init.method === 'POST' ? respond(RESULT) : respond(FORM)));
  const handler = createFeed({fetchImpl: impl, now: () => fixed, cache});
  await handler(req('/esa-prayer-times.json?month=2026-12'));
  const after = calls.length;
  const second = await handler(req('/esa-prayer-times.json?month=2026-12'));
  eq('cache keeps second call off the official site', calls.length, after);
  eq('cached response still valid', Object.keys((await second.json()).days).length, 31);
}

console.log('pass', pass, 'fail', fail);
if (fail) process.exit(1);
