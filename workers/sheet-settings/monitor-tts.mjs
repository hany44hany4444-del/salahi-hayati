/* رد صوتي في غرفة المراقب (v268).
   النص اللي المراقب كتبه بيتحوّل صوت بموديل TTS من Gemini (نفس مفتاح المشروع، والخطة المجانية)،
   وبيرجع WAV جاهز يتحفظ في رسالة صوتية جنب النص — فلو الصوت ما اشتغلش النص موجود.

   حدود مقصودة: المقطع قصير (أول ~٢٥٠ حرف) عشان يفضل جوه حد مستند Firestore،
   وأي فشل بيرجع {ok:false} والنص بيتبعت لوحده — مفيش رسالة صوتية فاضية. */

// 2.5-flash-preview-tts بيتقفل ١٨ ديسمبر ٢٠٢٦ (صفحة deprecations الرسمية) — البديل المعلن
const TTS_MODEL_DEFAULT = 'gemini-3.8-flash-tts';
export const TTS_MODEL = TTS_MODEL_DEFAULT;
export const TTS_VOICE = 'Kore';
// ١٥٠ حرف ≈ ١٠-١٢ ثانية ≈ ٦٠٠ كيلو WAV → data URL تحت حد الـ١ ميجا بأمان
export const TTS_MAX_CHARS = 150;
export const TTS_RATE = 24000; // PCM 16-bit mono

/* WAV header + PCM — عشان المشغّل في التطبيق يشغّله من غير أي مكتبة */
export function wavFromPcm(pcmBytes, rate) {
  const r = Number(rate) || TTS_RATE;
  const n = pcmBytes.length;
  const buf = new Uint8Array(44 + n);
  const dv = new DataView(buf.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i) };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVE');
  w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, r, true); dv.setUint32(28, r * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, n, true);
  buf.set(pcmBytes, 44);
  return buf;
}

export function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return btoa(s);
}

/* النص اللي هيتقرا: أول ٢٥٠ حرف، وبعد آخر جملة كاملة لو ممكن */
export function speechText(reply) {
  const s = String(reply || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length <= TTS_MAX_CHARS) return s;
  const cut = s.slice(0, TTS_MAX_CHARS);
  const at = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('؟'), cut.lastIndexOf('!'), cut.lastIndexOf('،'));
  return (at > 60 ? cut.slice(0, at + 1) : cut).trim();
}

/* هل المدير طلب رد صوتي؟ */
export function wantsVoice(text) {
  // نشيل التشكيل قبل المطابقة: «عليّا» و«عليا» نفس الحاجة
  const t = String(text || '').replace(/[\u064B-\u0652]/g, '');
  if (voiceOff(t) || /مش\s*عايز[^.]*صوت|ماتردش[^.]*صوت|مت\/?ردش[^.]*صوت/i.test(t)) return false;
  // الطلب الصريح بس: «فويس» أو «رد بصوت» أو «اسمعني» — مش أي رسالة صوتية من المستخدم
  return /رد\s*(عليا\s*)?ب(ال)?صوت|بالفويس|بصوتك|صوت\s*يا\s*مراقب|رد\s*صوتي|(^|[\s،.:؛!؟])فويس([\s،.:؛!؟]|$)|اسمعني|عايز\s*اسمع|خليك\s*بصوت/i.test(t);
}
export function voiceOff(text) {
  const t = String(text || '');
  // لازم الكلمة تبدأ أول الجملة أو بعد مسافة، وتنتهي عند حد كلمة —
  // عشان «بلال صلى؟ رد بصوت» ما تتقراش «بلا + صوت» وتقفل الصوت بالغلط.
  const NEG = '(?:من\\s*غير|بلاش|بدون|بلا|بطّل|بطل|كفاية|ايقاف|إيقاف|مش\\s*عايز|مش\\s*عاوز|ماتردش|متردش)';
  // [وف]? عشان «وبلاش صوت» و«فبطّل صوت» كمان
  const re = new RegExp('(^|[\\s،.:؛!؟])[وف]?(?:' + NEG + ')(?![\\u0621-\\u064A])[^.،\\n]{0,15}صوت', 'i');
  if (re.test(t)) return true;
  return /(وقّف|وقف|اقفل|إلغاء)\s*(ال)?صوت/i.test(t);
}

/* تحويل نص لصوت. بيرجع {ok:true, dataUrl, sec} أو {ok:false, error} */
export async function speak({text, key, fetchFn}) {
  const say = speechText(text);
  if (!say) return {ok: false, error: 'empty'};
  if (!key) return {ok: false, error: 'no-key'};
  const f = fetchFn || fetch;
  // مفيش انتظار مفتوح: لو Gemini اتأخر، النص بيتبعت لوحده
  const tmo = (fetchFn ? null : AbortSignal.timeout(12000));
  let j = null;
  try {
    const r = await f('https://generativelanguage.googleapis.com/v1beta/models/' + TTS_MODEL + ':generateContent', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': String(key)},
      body: JSON.stringify({
        contents: [{parts: [{text: say}]}],
        generationConfig: {responseModalities: ['AUDIO'], speechConfig: {voiceConfig: {prebuiltVoiceConfig: {voiceName: TTS_VOICE}}}}
      }),
      signal: tmo
    });
    if (!r || !r.ok) return {ok: false, error: 'http-' + ((r && r.status) || 0)};
    j = await r.json();
  } catch (e) { return {ok: false, error: 'fetch-failed'} }
  const part = (((j || {}).candidates || [])[0] || {}).content || {};
  const inline = ((part.parts || [])[0] || {}).inlineData || {};
  const b64 = inline.data;
  if (!b64) return {ok: false, error: 'no-audio'};
  const rate = Number((/(\d{4,6})/.exec(String(inline.mimeType || '')) || [])[1]) || TTS_RATE;
  const pcm = base64ToBytes(b64);
  if (!pcm.length) return {ok: false, error: 'empty-audio'};
  // Gemini 3.8 بيرجع WAV جاهز (RIFF) — لو كده بنستخدمه زي ما هو بدل ما نلفه في هيدر تاني
  const isRiff = pcm.length > 44 && pcm[0] === 82 && pcm[1] === 73 && pcm[2] === 70 && pcm[3] === 70;
  const wav = isRiff ? pcm : wavFromPcm(pcm, rate);
  const secs = isRiff ? Math.round(Math.max(0, pcm.length - 44) / ((Number(new DataView(pcm.buffer).getUint32(24, true)) || rate) * 2)) : null;
  const dataUrl = 'data:audio/wav;base64,' + bytesToBase64(wav);
  // حد مستند Firestore ~1 ميجا: لو أكبر، منبعتش صوت بدل ما الرسالة تفشل
  if (dataUrl.length > 780000) return {ok: false, error: 'too-big'};
  return {ok: true, dataUrl: dataUrl, sec: secs === null ? Math.round(pcm.length / (rate * 2)) : secs};
}
