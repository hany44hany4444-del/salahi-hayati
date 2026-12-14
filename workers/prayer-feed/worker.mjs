// مواقيت الصلاة الرسمية — الهيئة المصرية العامة للمساحة.
// قراءة فقط لصفحة رسمية عامة. مفيش أسرار ولا حسابات ولا كتابة على أي حاجة.
//
// العقد (نفس اللي التطبيق بيتوقعه):
//   GET /esa-prayer-times.json?month=YYYY-MM[&day=YYYY-MM-DD]
//   {schema:1, city:'Cairo', timezone:'Africa/Cairo', month:'YYYY-MM',
//    source:'https://www.esa.gov.eg/monthlymwaket.aspx'|'https://www.esa.gov.eg/praytimes.aspx',
//    updatedAt: ISO-8601 UTC, days: {'YYYY-MM-DD': {fajr,sunrise,dhuhr,asr,maghrib,isha:'HH:MM'}}}
//
// قاعدة ثابتة: لو الرسمي مش متاح أو مش مطابق، بنرجع فشل. مفيش أي حساب بديل ولا تخمين.

const MONTHLY = 'https://www.esa.gov.eg/monthlymwaket.aspx';
const DAILY = 'https://www.esa.gov.eg/praytimes.aspx';
const ZONE = 'Africa/Cairo';
const KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const HEADER = ['المدينة', 'التاريخ الميلادي', 'التاريخ الهجري', 'فجر', 'شروق', 'ظهر', 'عصر', 'مغرب', 'عشاء'];
const CITY_KEY = 'ctl00$placeholder1$DropDownList1';
const MONTH_KEY = 'ctl00$placeholder1$DropDownList2';
const HIDDEN = ['__VIEWSTATE', '__VIEWSTATEGENERATOR', '__EVENTVALIDATION'];
const UA = 'SalatyHayaty-ESA/1.0';
const MAX_BYTES = 2_000_000;
const TIMEOUT = 8000;
const TTL_SECONDS = 900;

const DIGITS = {'٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'};

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};

function decode(value) {
  return String(value).replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, code.toLowerCase()) ? ENTITIES[code.toLowerCase()] : whole;
  });
}

function text(html) {
  return decode(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function clock(value) {
  const t = String(value).replace(/[٠-٩۰-۹]/g, (c) => DIGITS[c]);
  const m = /^([0-9]{1,2}):([0-9]{1,2})\s*([صم])$/.exec(t);
  if (!m) throw Error('clock');
  const hour = Number(m[1]), minute = Number(m[2]);
  if (!(hour >= 1 && hour <= 12) || minute > 59) throw Error('clock');
  const out = (hour % 12) + (m[3] === 'م' ? 12 : 0);
  return String(out).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

const tatweel = (s) => String(s).replace(/ـ/g, '');

function grid(html) {
  const body = /<table[^>]*id="placeholder1_GridView1"[^>]*>([\s\S]*?)<\/table>/i.exec(String(html));
  if (!body) throw Error('grid');
  return body[1];
}

function cells(row) {
  return [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => text(c[1]));
}

export function rows(html, year, month, {complete = false} = {}) {
  const body = grid(html);
  const trs = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((t) => t[1]);
  if (!trs.length) throw Error('grid');
  const head = cells(trs[0]);
  if (head.length !== HEADER.length || head.some((v, i) => v !== HEADER[i])) throw Error('grid');
  const want = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0');
  const out = {};
  for (const tr of trs.slice(1)) {
    const f = cells(tr);
    if (!f.length) continue;
    if (tatweel(f[0]) !== 'القاهرة') continue;
    if (f.length !== 9 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(f[1])) throw Error('row');
    const date = f[1];
    if (date.slice(0, 7) !== want) continue;
    const stamp = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(+stamp) || stamp.toISOString().slice(0, 10) !== date) throw Error('row');
    const times = f.slice(3).map(clock);
    if (new Set(times).size !== times.length) throw Error('order');
    if ([...times].sort().join() !== times.join()) throw Error('order');
    if (out[date]) throw Error('duplicate');
    out[date] = Object.fromEntries(KEYS.map((k, i) => [k, times[i]]));
  }
  if (complete && Object.keys(out).length !== daysInMonth(year, month)) throw Error('incomplete');
  return out;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function options(block) {
  return [...String(block).matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)]
    .map((m) => ({value: decode(m[1]), label: text(m[2])}));
}

function selectBlock(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp('<select[^>]*name="' + escaped + '"[\\s\\S]*?</select>', 'i').exec(String(html));
  return found ? found[0] : '';
}

export function form(html) {
  const hidden = {};
  for (const m of String(html).matchAll(/<input[^>]*>/gi)) {
    const tag = m[0];
    if (!/type="hidden"/i.test(tag)) continue;
    const name = /name="([^"]+)"/.exec(tag), value = /value="([^"]*)"/.exec(tag);
    if (name && value && HIDDEN.includes(name[1])) hidden[name[1]] = decode(value[1]);
  }
  const cairo = options(selectBlock(html, CITY_KEY)).filter((o) => tatweel(o.value) === 'القاهرة');
  const months = options(selectBlock(html, MONTH_KEY)).map((o) => o.value);
  if (cairo.length !== 1 || !hidden.__VIEWSTATE || !hidden.__EVENTVALIDATION || !months.length) throw Error('form');
  return {hidden, city: cairo[0].value, months};
}

async function get(url, {fetchImpl, form, cookie} = {}) {
  const headers = {'User-Agent': UA, Accept: 'text/html'};
  if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (cookie) headers.Cookie = cookie;
  const response = await fetchImpl(url, {
    method: form ? 'POST' : 'GET',
    body: form ? new URLSearchParams(form).toString() : undefined,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT)
  });
  if (!response.ok) throw Error('esa-status');
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_BYTES) throw Error('esa-oversized');
  const setCookie = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  const first = setCookie[0] || response.headers.get('set-cookie') || '';
  return {html: new TextDecoder('utf-8').decode(buffer), cookie: first.split(';')[0]};
}

export function cairoToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
}

export async function fetchMonth(year, month, {fetchImpl = globalThis.fetch, now = new Date()} = {}) {
  const monthKey = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0');
  let days = {}, source = MONTHLY;
  try {
    const page = await get(MONTHLY, {fetchImpl});
    const parsed = form(page.html);
    if (!parsed.months.includes(String(month))) throw Error('form');
    const result = await get(MONTHLY, {
      fetchImpl,
      cookie: page.cookie,
      form: {...parsed.hidden, [CITY_KEY]: parsed.city, [MONTH_KEY]: String(month)}
    });
    days = rows(result.html, year, month, {complete: true});
  } catch {
    // اليوم الحالي بالتاريخ الدقيق فقط. مفيش استبدال لشهر أو سنة أو مصدر تاني.
    source = DAILY;
    try {
      const today = cairoToday(now);
      const all = rows((await get(DAILY, {fetchImpl})).html, year, month);
      days = all[today] ? {[today]: all[today]} : {};
    } catch {
      days = {};
    }
  }
  const count = Object.keys(days).length;
  return {
    schema: 1,
    city: 'Cairo',
    timezone: ZONE,
    month: monthKey,
    source,
    updatedAt: count ? now.toISOString() : null,
    days
  };
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=300'
};

function json(body, status = 200, headers = JSON_HEADERS) {
  return new Response(JSON.stringify(body), {status, headers});
}

export function createFeed({fetchImpl = globalThis.fetch, now = () => new Date(), cache} = {}) {
  return async function handle(request, env = {}) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return json({ok: true}, 200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    if (url.pathname !== '/esa-prayer-times.json') return json({error: 'not-found'}, 404);
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: JSON_HEADERS});
    if (request.method !== 'GET') return json({error: 'method'}, 405);
    const month = url.searchParams.get('month') || '';
    if (!/^[0-9]{4}-(?:0[1-9]|1[0-2])$/.test(month)) return json({error: 'month'}, 400);
    const day = url.searchParams.get('day');
    if (day !== null && (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) || day.slice(0, 7) !== month)) return json({error: 'day'}, 400);
    const [year, monthNumber] = month.split('-').map(Number);
    const store = cache || (typeof caches !== 'undefined' ? caches.default : null);
    const key = new Request('https://salahi-prayer-feed.internal/' + month);
    if (store) {
      const hit = await store.match(key);
      if (hit) return new Response(hit.body, {status: 200, headers: JSON_HEADERS});
    }
    let data;
    try {
      data = await fetchMonth(year, monthNumber, {fetchImpl, now: now()});
    } catch {
      return json({error: 'feed-unavailable'}, 502);
    }
    if (!Object.keys(data.days).length) return json({error: 'feed-unavailable'}, 502);
    if (store) {
      try {
        await store.put(key, new Response(JSON.stringify(data), {
          headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=' + TTL_SECONDS}
        }));
      } catch {}
    }
    return json(data);
  };
}

export default {fetch: createFeed()};
