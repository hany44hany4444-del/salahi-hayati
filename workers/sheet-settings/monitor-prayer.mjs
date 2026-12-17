/* مواقيت الصلاة (v270).
   المصدر: Aladhan API (مجاني، من غير مفتاح) بطريقة «الهيئة المصرية العامة للمساحة» (method=5)
   — نفس طريقة تغذية المواقيت اللي التطبيق بيستخدمها.
   المدينة بتتحفظ على مستند العضو (members/{uid}) وبتتستخدم بعد كده من غير ما نسأل تاني. */

export const PRAYER_METHOD = 5; // Egyptian General Authority of Survey
const API = 'https://api.aladhan.com/v1/timings/';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';

const KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const AR = {fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء'};

/* تطبيع عربي بسيط: همزات/تاء مربوطة/تشكيل/مسافات */
export function norm(text) {
  return String(text || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/* مدن معروفة: الاسم العربي والإنجليزي والبديل → إحداثيات ومنطقة زمنية */
export const CITIES = [
  {name: 'القاهرة', en: 'cairo', aliases: ['القاهره', 'كايرو', 'مصر الجديدة'], lat: 30.0444, lon: 31.2357, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'الجيزة', en: 'giza', aliases: ['الجيزه', 'جيزة'], lat: 30.0131, lon: 31.2089, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'الإسكندرية', en: 'alexandria', aliases: ['اسكندريه', 'الاسكندريه', 'اسكندرية'], lat: 31.2001, lon: 29.9187, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'المنصورة', en: 'mansoura', aliases: ['المنصوره'], lat: 31.0409, lon: 31.3785, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'طنطا', en: 'tanta', aliases: [], lat: 30.7865, lon: 31.0004, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'أسيوط', en: 'asyut', aliases: ['اسيوط'], lat: 27.1809, lon: 31.1837, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'المنيا', en: 'minya', aliases: [], lat: 28.1099, lon: 30.7503, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'أسوان', en: 'aswan', aliases: ['اسوان'], lat: 24.0889, lon: 32.8998, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'الأقصر', en: 'luxor', aliases: ['الاقصر'], lat: 25.6872, lon: 32.6396, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'بورسعيد', en: 'portsaid', aliases: ['بور سعيد'], lat: 31.2653, lon: 32.3019, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'السويس', en: 'suez', aliases: [], lat: 29.9668, lon: 32.5498, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'الإسماعيلية', en: 'ismailia', aliases: ['الاسماعيليه'], lat: 30.5965, lon: 32.2715, tz: 'Africa/Cairo', country: 'EG'},
  {name: 'الرياض', en: 'riyadh', aliases: [], lat: 24.7136, lon: 46.6753, tz: 'Asia/Riyadh', country: 'SA'},
  {name: 'جدة', en: 'jeddah', aliases: ['جده'], lat: 21.4858, lon: 39.1925, tz: 'Asia/Riyadh', country: 'SA'},
  {name: 'مكة', en: 'makkah', aliases: ['مكه', 'مكة المكرمة', 'مكه المكرمه'], lat: 21.3891, lon: 39.8579, tz: 'Asia/Riyadh', country: 'SA'},
  {name: 'المدينة المنورة', en: 'madinah', aliases: ['المدينة المنورة', 'المدينه المنوره'], lat: 24.5247, lon: 39.5692, tz: 'Asia/Riyadh', country: 'SA'},
  {name: 'دبي', en: 'dubai', aliases: [], lat: 25.2048, lon: 55.2708, tz: 'Asia/Dubai', country: 'AE'},
  {name: 'أبوظبي', en: 'abudhabi', aliases: ['ابو ظبي', 'ابوظبي'], lat: 24.4539, lon: 54.3773, tz: 'Asia/Dubai', country: 'AE'},
  {name: 'الدوحة', en: 'doha', aliases: ['الدوحه'], lat: 25.2854, lon: 51.531, tz: 'Asia/Qatar', country: 'QA'},
  {name: 'الكويت', en: 'kuwait', aliases: ['مدينة الكويت'], lat: 29.3759, lon: 47.9774, tz: 'Asia/Kuwait', country: 'KW'},
  {name: 'المنامة', en: 'manama', aliases: ['المنامه'], lat: 26.2285, lon: 50.586, tz: 'Asia/Bahrain', country: 'BH'},
  {name: 'مسقط', en: 'muscat', aliases: [], lat: 23.588, lon: 58.3829, tz: 'Asia/Muscat', country: 'OM'},
  {name: 'عمّان', en: 'amman', aliases: ['عمان'], lat: 31.9539, lon: 35.9106, tz: 'Asia/Amman', country: 'JO'},
  {name: 'بيروت', en: 'beirut', aliases: [], lat: 33.8938, lon: 35.5018, tz: 'Asia/Beirut', country: 'LB'},
  {name: 'بغداد', en: 'baghdad', aliases: [], lat: 33.3152, lon: 44.3661, tz: 'Asia/Baghdad', country: 'IQ'},
  {name: 'الخرطوم', en: 'khartoum', aliases: [], lat: 15.5007, lon: 32.5599, tz: 'Africa/Khartoum', country: 'SD'},
  {name: 'طرابلس', en: 'tripoli', aliases: [], lat: 32.8872, lon: 13.1913, tz: 'Africa/Tripoli', country: 'LY'},
  {name: 'تونس', en: 'tunis', aliases: [], lat: 36.8065, lon: 10.1815, tz: 'Africa/Tunis', country: 'TN'},
  {name: 'الجزائر', en: 'algiers', aliases: ['الجزاير'], lat: 36.7538, lon: 3.0588, tz: 'Africa/Algiers', country: 'DZ'},
  {name: 'الدار البيضاء', en: 'casablanca', aliases: ['كازابلانكا'], lat: 33.5731, lon: -7.5898, tz: 'Africa/Casablanca', country: 'MA'},
  {name: 'إستانبول', en: 'istanbul', aliases: ['اسطنبول', 'استانبول', 'اسطنبول'], lat: 41.0082, lon: 28.9784, tz: 'Europe/Istanbul', country: 'TR'},
  {name: 'لندن', en: 'london', aliases: [], lat: 51.5074, lon: -0.1278, tz: 'Europe/London', country: 'GB'},
  {name: 'باريس', en: 'paris', aliases: [], lat: 48.8566, lon: 2.3522, tz: 'Europe/Paris', country: 'FR'},
  {name: 'برلين', en: 'berlin', aliases: [], lat: 52.52, lon: 13.405, tz: 'Europe/Berlin', country: 'DE'},
  {name: 'نيويورك', en: 'newyork', aliases: ['نيو يورك'], lat: 40.7128, lon: -74.006, tz: 'America/New_York', country: 'US'}
];

/* أكواد الدول اللي بنستخدمها لو هنروح لـAladhan بالمدينة */
const CC = {EG: 'Egypt', SA: 'Saudi Arabia', AE: 'United Arab Emirates', QA: 'Qatar', KW: 'Kuwait', BH: 'Bahrain', OM: 'Oman', JO: 'Jordan', LB: 'Lebanon', IQ: 'Iraq', SD: 'Sudan', LY: 'Libya', TN: 'Tunisia', DZ: 'Algeria', MA: 'Morocco', TR: 'Turkey', GB: 'United Kingdom', FR: 'France', DE: 'Germany', US: 'United States'};

/* هل الرسالة فيها اسم مدينة معروفة؟ بيرجّع المدينة أو null */
export function cityFromText(text) {
  const t = ' ' + norm(text) + ' ';
  let best = null;
  for (const c of CITIES) {
    const names = [c.name, c.en].concat(c.aliases || []).map(norm).filter(Boolean);
    for (const n of names) {
      if (n.length < 3) continue;
      if (t.indexOf(' ' + n + ' ') > -1 || t.indexOf(' ' + n) > -1 && n.length >= 4) {
        if (!best || n.length > best.len) best = {city: c, len: n.length};
      }
    }
  }
  return best ? best.city : null;
}

/* هل السؤال عن مواقيت الصلاة؟ */
export function isPrayerQuestion(text) {
  const t = norm(text);
  if (!t) return false;
  // «كام طفل صلى الفجر» أو «مين صلى في وقته» دي أسئلة سجل مش مواقيت
  if (/(صلي|صلى|صلوا|طفل|اطفال|جروب|مجموعه|متاخر|سجل|في وقته|فاتت|مسجل)/.test(t)) return false;
  return /(مواقيت|مواعيد|ميعاد|اوقات|توقيت)/.test(t) && /(صلاه|صلوات|فجر|ظهر|عصر|مغرب|عشاء|صلاة)/.test(t)
    || /(فجر|ظهر|عصر|مغرب|عشاء)/.test(t) && /(امتي|امته|الساعه كام|وقت)/.test(t);
}

/* رسالة قصيرة بيدّي فيها مدينته: «أنا في الجيزة» / «القاهرة لو سمحت» / «سجل القاهرة» */
export function isCityStatement(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 40) return false;
  const t = norm(raw);
  if (/^(انا\s+في|انا\s+من|مدينتي|مدينتى|سجل|احفظ|خليها|خلي|اعتمد)/.test(t)) return true;
  // أو الرسالة كلها اسم مدينة وبس (كلمتين كتير)
  const c = cityFromText(raw);
  if (!c) return false;
  const words = t.split(' ').filter(Boolean);
  return words.length <= 3;
}

/* «سجلها عندك» / «خليها القاهرة» — طلب حفظ المدينة */
export function isCitySaveRequest(text) {
  return /(سجل|احفظ|خزن|خليها|خلي|اعتمد|ثبت)/.test(norm(text));
}

/* جلب المواقيت من Aladhan. بيرجّع {ok, times:{fajr..isha}, meta} أو {ok:false,error} */
export async function fetchTimes({lat, lon, tz, date, send = fetch}) {
  const okNum = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  if (!okNum(lat) || !okNum(lon)) return {ok: false, error: 'no-coords'};
  const [y, m, d] = String(date || '').split('-');
  if (!y || !m || !d) return {ok: false, error: 'bad-date'};
  const url = API + `${d}-${m}-${y}?latitude=${lat}&longitude=${lon}&method=${PRAYER_METHOD}`
    + (tz ? '&timezonestring=' + encodeURIComponent(tz) : '');
  let j = null;
  try {
    const r = await send(url, {signal: AbortSignal.timeout(8000)});
    if (!r || !r.ok) return {ok: false, error: 'http-' + ((r && r.status) || 0)};
    j = await r.json();
  } catch (e) { return {ok: false, error: 'fetch-failed'} }
  const tim = ((j || {}).data || {}).timings || {};
  const clean = v => String(v || '').split(' ')[0];
  const times = {};
  for (const k of KEYS) times[k] = clean(tim[k.charAt(0).toUpperCase() + k.slice(1)]);
  if (!times.fajr || !times.isha) return {ok: false, error: 'no-times'};
  return {ok: true, times: times, method: ((j || {}).data || {}).meta && j.data.meta.method ? String(j.data.meta.method.name || '') : ''};
}

/* مدينة مش في القايمة: Open-Meteo geocoding (مجاني، من غير مفتاح) */
export async function geocode(name, send = fetch) {
  try {
    const r = await send(GEO + '?name=' + encodeURIComponent(name) + '&count=1&language=ar&format=json', {signal: AbortSignal.timeout(8000)});
    if (!r || !r.ok) return null;
    const j = await r.json();
    const g = (j && j.results && j.results[0]) || null;
    if (!g) return null;
    return {name: String(g.name || name), lat: g.latitude, lon: g.longitude, tz: String(g.timezone || 'UTC')};
  } catch (e) { return null }
}

/* نص الرد: الوقت الأول، من غير مقدمات */
export function renderTimes({city, date, times}) {
  const label = city ? String(city.name || city) : 'مدينتك';
  const dd = String(date || '').split('-');
  const when = dd.length === 3 ? `${Number(dd[2])}/${Number(dd[1])}` : String(date || '');
  return `${label} ${when}: ` + KEYS.map(k => AR[k] + ' ' + times[k]).join(' · ') + '.';
}
