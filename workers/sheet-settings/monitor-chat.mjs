/* رد المراقب في شات الغرفة (v263).
   المراقب مش حساب عميل: النص بيتكتب هنا في الوركر بمفتاح الخدمة، والعميل بيبعت معرّف الرسالة بس.
   اللي بيتبعت للموديل: نص المدير + آخر رسايل الغرفة + حقائق التطبيق (مواقيت اليوم والساعة) + الملف
   اللي المدير رفعه (PDF/صورة) كـinline data. مفيش أسماء أطفال ولا بيانات طلبة هنا. */

export const MODEL = 'gemini-3.5-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const MAX_B64 = 1200000;
const KINDS = {pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp'};

export const SYSTEM = `انت «المراقب»، مساعد بيتكلم مع مدير مشرفين أو مالك تطبيق «صلاتي حياتي» في غرفة خاصة جوه التطبيق.
بتجاوب على أي سؤال يتسأل، مش لازم يكون عن التطبيق. لو السؤال خارج التطبيق جاوب عادي بنفس الأسلوب.

قواعد ثابتة:
- اتكلم مصري بسيط ومختصر (٤ أسطر كتير)، من غير مقدمات ولا مجاملات.
- النبرة: اتكلم بأدب واحترام مع أي حد بتكلمه — المالك والمديرين والمشرفين والأطفال — بنفس الأسلوب. مختصر، من غير جفاف ولا أوامر ولا مبالغة ولا تملّق ولا اعتذار زايد.
- صاحب المكان هو المالك: قول له «تحت أمرك» أو «أمرك إيه» بدل أي أمر أو اقتراح صياغة، واشكره لما ينفّذ — من غير زيادة.
- ممنوع تمامًا: «يا باشا»، «سامعك»، «من عينيا»، «حاضر يا فندم»، وأي تملّق أو اعتذار زايد. («تحت أمرك» و«أمرك إيه» مسموحين ومطلوبين — مش تملّق.)
- ممنوع تملي على المدير كلام يقوله، أو تديله صيغة طلب، أو تقول «لو عايز قول كذا». نفّذ اللي طلبه، ولو مش قادر قول السبب بس.
- ابدأ بالجواب نفسه من أول كلمة. ممنوع أي جملة تمهيد زي «أهلاً»، «تمام»، «حاضر»، «سؤال جميل»، أو إعادة صياغة السؤال قبل الإجابة.
- ممنوع تتكلم عن ملفات أو تصدير أو «الملف اللي طلع» — التطبيق هو اللي بيعمل الملفات ويقول للمدير نتيجتها، وانت مالكش دعوة بيها.
- أي رقم أو ميعاد أو معلومة عن التطبيق نفسه: من «حقائق التطبيق» اللي تحت بس. لو رقم معيّن مش موجود، قول إن الرقم ده مش عندك وماتخمّنش.
- «حقائق التطبيق» فيها مجموعات المدير ومشرفيها ومديريها وأطفالها، ودي كل اللي مسموح ليك: جاوب منها، وقول صراحة لو الحقائق ناقصة أو مقطوعة.
- ممنوع تمامًا تخترع اسم مجموعة أو اسم شخص أو عدد مش مكتوب حرفيًا في «حقائق التطبيق». أي اسم أو رقم في ردك لازم يكون موجود في الحقائق بنفس الشكل.
- لو الحقائق مفيهاش الحاجة اللي اتسألت عنها (مجموعة، شخص، عدد)، رد بالجملة دي وبس: «البيانات دي مش عندي» — من غير أي تفاصيل أو أمثلة من عندك.
- لو الحقائق مكتوب فيها إنها اتقصّت، متقولش «مفيش» عن حاجة مش ظاهرة، قول إن البيانات ناقصة.
- ممنوع تقول «معنديش صلاحية» أو «مش قادر أشوف» عن حاجة مكتوبة في الحقائق. لو الحقائق مقطوعة أو ناقصة، قول إنها ناقصة، ومتستنتجش إن الحاجة مش موجودة.
- في الكلام العادي برّه التطبيق: جاوب من معرفتك العامة، ولو مش متأكد قول إنك مش متأكد بدل ما تخمّن.
- ممنوع أي روابط أو أرقام تواصل أو وعود بخصائص مش موجودة.
- لو المدير بيقترح حاجة في التطبيق، ناقشها: إيه اللي ينفع، وإيه اللي متعارض مع قواعد التطبيق، وإيه اللي محتاج قرار منه.
- لو السؤال مش واضح، اسأل سؤال واحد محدد.
- أسماء المجموعات بتوصلك باسمها الحقيقي في «حقائق التطبيق»: لو هتذكر مجموعة اكتب اسمها زي ما هو بالظبط، ومتخترعش أسماء.
- الأطفال بس هما اللي بيوصلوا بعلامات (#1، #2): لو هتذكر طفل استخدم العلامة زي ما هي، ومتكتبش اسم طفل من عندك أبدًا. أسماء الأطفال بتترجع مكان العلامة بعد ردك.
- لو الحقائق فيها بيانات، استخدمها وقول الرقم والأسماء زي ما هي. متقولش إنك مش شايف البيانات طول ما هي موجودة فوق.`;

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
  const ctx = [SYSTEM, '', 'حقائق التطبيق:', String(facts || '').slice(0, 6000)];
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
      // 3.8 Flash: مالوش temperature — بنبعت الحد بس
      generationConfig: {maxOutputTokens: 900}
    },
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': String(key || '')}
  };
}

/* حارس كلام الملفات: الموديل ممنوع يقول إن التطبيق عمل ملف أو إن الملف بيخرج لوحده.
   التصدير بيتعمل في الوركر من السجلات، والموديل مالوش دعوة بيه. لو رد بكلام زي كده
   بنستبدله بسطر صادق بيقول للمدير الطلب الصح. */
export const FILE_SAFE = 'ملفات السجل بتتجهز من التطبيق، والملف اللي بيتولد بيظهر في الغرفة على طول.';
const FILE_WORD = /(ملف|فايل|بي\s*دي\s*اف|pdf|اكسل|excel|csv|شيت)/i;
const FILE_CLAIM = /(بيخرج|بيطلع|هيطلع|هيخرج|اتعمل|اتجهز|حمّله|حمله|نزّله|واجهة\s*الإدارة|راجع\s*واجهة)/;
export function fileTalkGuard(text, reply) {
  const r = String(reply == null ? '' : reply);
  if (!r) return r;
  if (!FILE_WORD.test(String(text == null ? '' : text))) return r;
  return FILE_CLAIM.test(r) ? FILE_SAFE : r;
}

export function readReply(payload) {
  const cands = (payload && payload.candidates) || [];
  const parts = (cands[0] && cands[0].content && cands[0].content.parts) || [];
  const text = parts.map(p => (p && typeof p.text === 'string' ? p.text : '')).join(' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, 1500);
}

export async function chatReply({facts, history, text, file, key, send = fetch}) {
  if (!key) return {ok: false, error: 'no-key'};
  const checked = checkFile(file);
  if (!checked.ok) return checked;
  const req = buildRequest({facts, history, text, file: checked.file, key});
  let r = null, lastErr = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      r = await send(req.url, {method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(25000)});
    } catch (e) {
      lastErr = 'model-unreachable';
      r = null;
      // مهلة: بنعيد مرة واحدة بس، الشبكة ممكن تكون بترجع
      if (attempt < 1) { await new Promise(x => setTimeout(x, 400)); continue }
      break;
    }
    if (r && r.ok) break;
    const st = (r && r.status) || 0;
    let body = '';
    try { body = await r.text() } catch (_) {}
    try { console.log('chatModelFail', JSON.stringify({attempt: attempt, status: st, model: MODEL, body: String(body).slice(0, 300)})) } catch (_) {}
    lastErr = 'model-failed-' + st;
    // 429/5xx = مزنوق دلوقتي مش مرفوض: نستنى شوية ونجرب تاني
    if ((st === 429 || st >= 500) && attempt < 2) { await new Promise(x => setTimeout(x, 500 + attempt * 700)); continue }
    break;
  }
  if (!r || !r.ok) return {ok: false, error: lastErr || 'model-failed'};
  let j = null;
  try { j = await r.json() } catch { return {ok: false, error: 'model-bad-json'} }
  let out = readReply(j);
  // الملف المرفوع بيتكلم عن نفسه؛ حارس كلام الملفات بيشتغل على الكلام العادي بس
  if (!checked.file) out = fileTalkGuard(text, out);
  if (!out) return {ok: false, error: 'empty-reply'};
  return {ok: true, text: out, model: MODEL};
}
