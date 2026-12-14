/* تركيب رد المراقب على السيرفر — العميل مابقاش يكتب نص باسم المراقب خالص.
   اللي بيتبعت من العميل حقائق بس (نوع الرد + الصلاة + الساعة + الدقايق)، والنص النهائي بيتكوّن هنا.
   كده أي طفل مش قادر يخلي التطبيق ينشر نص من عنده بصفة «رسالة تلقائية». */

export const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const PRAYER_AR = {fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء'};
export const DEFAULT_TEXTS = ['تقبل الله منك يا {name}', 'بارك الله فيك يا {name}', 'ربنا يتقبل منك يا {name}'];

const HM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function clean(x) {
  return String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
}

/* الأنواع المسموحة:
   confirm      — تأكيد تسجيل صلاة (نص الجروب المحفوظ أو الافتراضي)
   before       — فاضل على الصلاة كام دقيقة
   after        — الصلاة دخلت الساعة كام
   passed       — وقت الصلاة عدّى وكان الساعة كام */
export function compose(input) {
  const mode = String((input && input.mode) || '');
  const name = clean(input && input.name).slice(0, 40);
  const prayer = String((input && input.prayer) || '');
  if (PRAYER_KEYS.indexOf(prayer) < 0) return {ok: false, error: 'prayer'};
  const ar = PRAYER_AR[prayer];

  if (mode === 'confirm') {
    const list = (Array.isArray(input.texts) ? input.texts : [])
      .map(clean).filter(Boolean).slice(0, 20);
    const arr = list.length ? list : DEFAULT_TEXTS;
    const dayNum = Number(input.dayNum) || 0;
    const idx = ((dayNum + (PRAYER_KEYS.indexOf(prayer) + 1)) % arr.length + arr.length) % arr.length;
    const text = clean(arr[idx].replace(/\{name\}/g, name)).replace(/\s*يا\s*$/,'').replace(/\s*،\s*$/,'').slice(0, 180);
    return text ? {ok: true, text} : {ok: false, error: 'text'};
  }

  const hm = String((input && input.hm) || '');
  if (!HM.test(hm)) return {ok: false, error: 'time'};

  if (mode === 'before') {
    const minutes = Number(input.minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 600) return {ok: false, error: 'minutes'};
    return {ok: true, text: 'فاضل على ' + ar + ' ' + minutes + ' دقايق (الساعة ' + hm + ').'};
  }
  if (mode === 'after') return {ok: true, text: ar + ' دخل الساعة ' + hm + '.'};
  if (mode === 'passed') return {ok: true, text: 'وقت ' + ar + ' عدّى، كان ' + hm + '.'};
  return {ok: false, error: 'mode'};
}
