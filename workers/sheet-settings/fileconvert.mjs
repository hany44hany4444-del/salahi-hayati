/* ملف المشرف (صورة/PDF) → إعدادات الشيت.
   الملف بتاع المشرف، فبيتبعت لجيميني في حدود موافقته. مفيش أي نص أطفال هنا.
   حدود: ٤ ميجا، أنواع محددة، ومرفوض أي ملف فيه روابط أو معرّفات تواصل. */
import {RESPONSE_SCHEMA, readModelJson, MODEL} from './convert.mjs';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_B64 = Math.ceil(MAX_BYTES / 3) * 4 + 16;
const KINDS = {pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', webp: 'image/webp'};
const LINK = /(https?:\/\/|www\.|t\.me|wa\.me|[\w.+-]+@[\w-]+\.[a-z]{2,})/i;

export function checkUpload({fileName, mimeType, dataBase64}) {
  const name = String(fileName || '');
  const m = /\.([a-z0-9]+)$/i.exec(name);
  const ext = m ? m[1].toLowerCase() : '';
  const mime = String(mimeType || '').toLowerCase();
  let kind = null;
  if (ext === 'pdf' || mime === 'application/pdf') kind = 'pdf';
  else if (KINDS[ext] || /^image\/(png|jpeg|webp)$/.test(mime)) kind = 'image';
  if (!kind) return {ok: false, error: 'file-type-not-allowed'};
  const b64 = typeof dataBase64 === 'string' ? dataBase64 : '';
  if (!b64) return {ok: false, error: 'file-empty'};
  if (b64.length > MAX_B64) return {ok: false, error: 'file-too-large'};
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(b64)) return {ok: false, error: 'file-not-base64'};
  const clean = b64.replace(/[\r\n]/g, '');
  let bytes;
  try { bytes = atob(clean) } catch { return {ok: false, error: 'file-not-base64'} }
  if (bytes.length > MAX_BYTES) return {ok: false, error: 'file-too-large'};
  if (bytes.length < 16) return {ok: false, error: 'file-empty'};
  const ascii = bytes.replace(/[^\x20-\x7E]+/g, ' ');
  if (LINK.test(ascii)) return {ok: false, error: 'file-has-link'};
  const resolvedMime = kind === 'pdf' ? 'application/pdf' : (/^image\//.test(mime) ? mime : 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
  return {ok: true, kind, mimeType: resolvedMime, dataBase64: clean};
}

const SYSTEM = `انت بتحوّل جدول أو صورة معايير كتبها مشرف إلى ملف إعدادات JSON لتطبيق تسجيل صلوات أطفال.
- الصلوات الخمس بس بالمفاتيح: fajr, dhuhr, asr, maghrib, isha (الخمسة كلهم مطلوبين).
- label: اسم الصلاة بالعربي كما في الملف.
- synonyms: الكلمات المرادفة الموجودة في الملف لنفس الصلاة (٣ إلى ٨).
- doneWords / lateWords / excusedWords: من كلمات الملف اللي معناها أداء / تأخير / عذر.
- rules.requirePrayerName من نص الملف، و rules.allowFuture يبقى false إلا لو الملف قال غير كده.
- ممنوع تخترع أي كلمة أو قاعدة مش موجودة في الملف.
- مخرجاتك JSON بس.`;

export function buildFileRequest({mimeType, dataBase64, key, criteria}) {
  const parts = [{inlineData: {mimeType, data: dataBase64}}];
  if (criteria) parts.push({text: 'ملاحظات المشرف:\n' + criteria});
  parts.push({text: 'حوّل الملف ده لإعدادات الشيت.'});
  return {
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent',
    init: {
      method: 'POST', redirect: 'manual',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
      body: JSON.stringify({
        systemInstruction: {parts: [{text: SYSTEM}]},
        contents: [{role: 'user', parts}],
        generationConfig: {temperature: 0.2, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA, maxOutputTokens: 1200}
      })
    }
  };
}

export async function convertFile({fileName, mimeType, dataBase64, criteria, key, send = fetch}) {
  const check = checkUpload({fileName, mimeType, dataBase64});
  if (!check.ok) return check;
  if (!key) return {ok: false, error: 'missing-key'};
  const {url, init} = buildFileRequest({mimeType: check.mimeType, dataBase64: check.dataBase64, key, criteria});
  const r = await send(url, init);
  if (!r.ok) return {ok: false, error: 'model-http-' + r.status};
  const out = readModelJson(await r.json());
  if (!out.ok) return out;
  return {ok: true, settings: out.settings, model: MODEL};
}
