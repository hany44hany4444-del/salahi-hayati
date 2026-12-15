/* رد المراقب في شات الغرفة (v263).
   المراقب مش حساب عميل: النص بيتكتب هنا في الوركر بمفتاح الخدمة، والعميل بيبعت معرّف الرسالة بس.
   اللي بيتبعت للموديل: نص المدير + آخر رسايل الغرفة + حقائق التطبيق (مواقيت اليوم والساعة) + الملف
   اللي المدير رفعه (PDF/صورة) كـinline data. مفيش أسماء أطفال ولا بيانات طلبة هنا. */

export const MODEL = 'gemini-3.5-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const MAX_B64 = 1200000;
const KINDS = {pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp'};

export const SYSTEM = `انت «المراقب» في تطبيق «صلاتي حياتي» لتسجيل صلوات الأطفال.
بتكلم مدير مشرفين أو مالك التطبيق في غرفة خاصة. ردك بيتقرا في شات جوه التطبيق.

قواعد ثابتة:
- اتكلم مصري بسيط ومختصر (٤ أسطر كتير)، من غير مقدمات ولا مجاملات.
- المواقيت والأرقام من «حقائق التطبيق» اللي تحت بس. لو مش موجودة قول إنها مش متاحة وماتخمّنش.
- ممنوع تذكر أسماء أطفال أو بيانات طلبة أو أي تقارير. الغرفة دي مش مكانها.
- ممنوع أي روابط أو أرقام تواصل أو وعود بخصائص مش موجودة.
- لو المدير بيقترح حاجة، ناقشها: إيه اللي ينفع، وإيه اللي متعارض مع قواعد التطبيق، وإيه اللي محتاج قرار منه.
- لو السؤال مش واضح، اسأل سؤال واحد محدد.`;

export function checkFile(file) {
  if (!file) return {ok: true, file: null};
  const mime = String(file.mimeType || '').toLowerCase();
  const b64 = String(file.dataBase64 || '').replace(/[\r\n]/g, '');
  if (!b64) return {ok: false, error: 'file-empty'};
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return {ok: false, error: 'file-not-base64'};
  if (b64.length > MAX_B64) return {ok: false, error: 'file-too-large'};
  const short = mime.split('/').pop();
  const resolved = KINDS[short] || (/^image\/(png|jpeg|webp)$/.test(mime) ? mime : null);
  if (!resolved) return {ok: false, error: 'file-type-not-allowed'};
  return {ok: true, file: {mimeType: resolved, dataBase64: b64}};
}

export function buildRequest({facts, history, text, file, key}) {
  const ctx = [SYSTEM, '', 'حقائق التطبيق:', String(facts || '').slice(0, 1200)];
  const hist = Array.isArray(history) ? history.slice(-12) : [];
  if (hist.length) {
    ctx.push('', 'آخر رسايل الغرفة (الأحدث تحت):');
    for (const h of hist) {
      const who = h.role === 'monitor' ? 'المراقب' : 'المدير';
      ctx.push(who + ': ' + String(h.text || '').slice(0, 400));
    }
  }
  ctx.push('', 'رسالة المدير اللي بترد عليها:', String(text || '').slice(0, 2000));
  const parts = [{text: ctx.join('\n')}];
  if (file && file.dataBase64) parts.push({inline_data: {mime_type: file.mimeType, data: file.dataBase64}});
  return {
    url: ENDPOINT + MODEL + ':generateContent',
    body: {
      contents: [{role: 'user', parts}],
      generationConfig: {temperature: 0.6, maxOutputTokens: 400}
    },
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': String(key || '')}
  };
}

export function readReply(payload) {
  const cands = (payload && payload.candidates) || [];
  const parts = (cands[0] && cands[0].content && cands[0].content.parts) || [];
  const text = parts.map(p => (p && typeof p.text === 'string' ? p.text : '')).join(' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, 900);
}

export async function chatReply({facts, history, text, file, key, send = fetch}) {
  if (!key) return {ok: false, error: 'no-key'};
  const checked = checkFile(file);
  if (!checked.ok) return checked;
  const req = buildRequest({facts, history, text, file: checked.file, key});
  let r;
  try {
    r = await send(req.url, {method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(20000)});
  } catch { return {ok: false, error: 'model-unreachable'} }
  if (!r || !r.ok) return {ok: false, error: 'model-failed'};
  let j = null;
  try { j = await r.json() } catch { return {ok: false, error: 'model-bad-json'} }
  const out = readReply(j);
  if (!out) return {ok: false, error: 'empty-reply'};
  return {ok: true, text: out, model: MODEL};
}
