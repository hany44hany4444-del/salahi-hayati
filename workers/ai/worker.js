// Cloudflare Worker: بروكسي Groq لتطبيق «صلاتي حياتي»
// الغرض: مفتاح Groq مايوصلش للجهاز خالص. التطبيق بينادي الـWorker، والـWorker هو
// اللي بيحط المفتاح (سر في Worker) ويكلم Groq.
//
// المسارات:
//   POST /asr   { audio: base64, mime }            → { text }
//   POST /chat  { sys, user, maxTok }               → { json }
//
// الأسرار المطلوبة:
//   GROQ_KEY        مفتاح Groq
//   APP_TOKEN       كلمة سر طويلة بيبعتها التطبيق في هيدر x-app (تمنع أي حد يلاقي الرابط يستخدمه)
//
// الحدود: حد أقصى لحجم الصوت، وحد أقصى للطلبات في الدقيقة لكل IP (حماية من سحب المفتاح).

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const RATE = new Map();          // ip -> {n, at}
const LIMIT = 30, WINDOW = 60 * 1000;

function cors(){
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'content-type, x-app',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
}
function json(o, code){
  return new Response(JSON.stringify(o), {status: code || 200, headers: Object.assign({'content-type':'application/json'}, cors())});
}
function allow(ip){
  const now = Date.now(), r = RATE.get(ip);
  if (!r || now - r.at > WINDOW){ RATE.set(ip, {n:1, at:now}); return true }
  r.n++;
  return r.n <= LIMIT;
}

export default {
  async fetch(req, env){
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors()});
    if (req.method !== 'POST') return json({error:'method'}, 405);
    const ip = req.headers.get('cf-connecting-ip') || 'x';
    if (!allow(ip)) return json({error:'rate'}, 429);
    if (!env.APP_TOKEN || req.headers.get('x-app') !== env.APP_TOKEN) return json({error:'forbidden'}, 403);
    if (!env.GROQ_KEY) return json({error:'no-key'}, 500);

    const url = new URL(req.url);
    let body;
    try { body = await req.json() } catch(e){ return json({error:'bad-json'}, 400) }

    if (url.pathname === '/asr'){
      const b64 = String(body.audio || '');
      if (!b64) return json({error:'no-audio'}, 400);
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      if (bin.byteLength > MAX_AUDIO_BYTES) return json({error:'too-big'}, 413);
      const mime = String(body.mime || 'audio/webm');
      const ext = mime.indexOf('ogg') > -1 ? 'ogg' : ((mime.indexOf('mp4') > -1 || mime.indexOf('m4a') > -1) ? 'm4a' : 'webm');
      const fd = new FormData();
      fd.append('file', new Blob([bin], {type: mime}), 'rec.' + ext);
      fd.append('model', 'whisper-large-v3');
      fd.append('language', 'ar');
      fd.append('response_format', 'json');
      const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST', headers: {'Authorization': 'Bearer ' + env.GROQ_KEY}, body: fd
      });
      const j = await r.json().catch(() => ({}));
      return json({text: String((j && j.text) || '')}, r.ok ? 200 : 502);
    }

    if (url.pathname === '/chat'){
      const sys = String(body.sys || '').slice(0, 4000);
      const user = String(body.user || '').slice(0, 2000);
      const maxTok = Math.min(Math.max(parseInt(body.maxTok, 10) || 120, 16), 400);
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {'Authorization': 'Bearer ' + env.GROQ_KEY, 'content-type': 'application/json'},
        body: JSON.stringify({
          model: 'qwen/qwen3.8-27b', temperature: 0, max_tokens: maxTok,
          response_format: {type: 'json_object'},
          messages: [{role:'system', content: sys}, {role:'user', content: user}]
        })
      });
      const j = await r.json().catch(() => ({}));
      const content = j && j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : '';
      return json({text: String(content || '')}, r.ok ? 200 : 502);
    }

    return json({error:'not-found'}, 404);
  }
};
