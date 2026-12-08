// Cloudflare Worker: إشعارات رسايل تطبيق «صلاتي حياتي»
// - cron كل دقيقة: يقرا رسايل جديدة من Firestore (بصلاحية service account) ويبعت FCM
// - HTTP: تسجيل/حذف توكن الجهاز
// كل الإعدادات أسرار في Worker (wrangler secret) — مفيش أي مفتاح في الكود.
//
// نصوص الإشعارات عامة دايمًا: مفيش اسم طفل ولا حالة صلاة ولا نص رسالة.
// التجميع والعدد بيتعرضوا جوه التطبيق من data payload.

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const FS_SCOPE = 'https://www.googleapis.com/auth/datastore';

function b64url(bytes) {
  let s = typeof bytes === 'string' ? bytes : String.fromCharCode.apply(null, bytes);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const raw = atob(body);
  const buf = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
  return buf.buffer;
}

async function googleToken(env, scope) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: env.FCM_SA_EMAIL,
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const key = await crypto.subtle.importKey(
    'pkcs8', pemToArrayBuffer(env.FCM_SA_KEY.replace(/\\n/g, '\n')),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(header + '.' + claim));
  const jwt = header + '.' + claim + '.' + b64url(new Uint8Array(sig));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt,
  });
  if (!res.ok) throw new Error('oauth ' + res.status + ' ' + (await res.text()).slice(0, 200));
  return (await res.json()).access_token;
}

function val(f) {
  if (!f) return null;
  if ('stringValue' in f) return f.stringValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('timestampValue' in f) return Date.parse(f.timestampValue);
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(val);
  return null;
}

async function fsQuery(env, token, structuredQuery) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID +
    '/databases/(default)/documents:runQuery';
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) throw new Error('firestore ' + res.status + ' ' + (await res.text()).slice(0, 300));
  const rows = await res.json();
  return rows.filter(r => r.document).map(r => {
    const d = r.document;
    const out = { _path: d.name, id: d.name.split('/').pop() };
    for (const k in d.fields) out[k] = val(d.fields[k]);
    return out;
  });
}

async function getCursor(env, token) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID +
    '/databases/(default)/documents/meta/pushCursor';
  const res = await fetch(url, { headers: { authorization: 'Bearer ' + token } });
  if (res.status === 404) return Date.now() - 5 * 60 * 1000;
  if (!res.ok) throw new Error('cursor ' + res.status);
  const j = await res.json();
  return Number(val(j.fields && j.fields.ts)) || (Date.now() - 5 * 60 * 1000);
}

async function setCursor(env, token, ts) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID +
    '/databases/(default)/documents/meta/pushCursor?updateMask.fieldPaths=ts';
  await fetch(url, {
    method: 'PATCH',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ fields: { ts: { integerValue: String(ts) } } }),
  });
}

async function sendFcm(env, saToken, tokens, groupId, prayer, count) {
  // نص عام: مفيش أي تفصيل عن الطفل أو الصلاة أو الرسالة على شاشة القفل
  const results = [];
  for (const t of tokens.slice(0, 500)) {
    const res = await fetch('https://fcm.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID + '/messages:send', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + saToken, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: t,
          notification: { title: 'صلاتي حياتي', body: 'عندك رسايل جديدة' },
          android: {
            collapse_key: 'chat-' + groupId + '-' + (prayer || 'general'),
            notification: { channel_id: 'msgs-' + groupId, tag: 'chat-' + groupId + '-' + (prayer || 'general'), notification_count: count },
          },
          data: { kind: 'chat', groupId: String(groupId), prayer: String(prayer || ''), count: String(count) },
        },
      }),
    });
    if (res.status === 404 || res.status === 400) {
      results.push({ t, drop: true });
    } else {
      results.push({ t, ok: res.ok });
    }
  }
  return results;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/device') {
      if (request.headers.get('x-secret') !== env.REGISTER_SECRET) return new Response('no', { status: 403 });
      const body = await request.json();
      if (!body.token || !body.uid) return new Response('bad', { status: 400 });
      const token = await googleToken(env, FS_SCOPE);
      const doc = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID +
        '/databases/(default)/documents/devices/' + encodeURIComponent(body.uid);
      await fetch(doc, {
        method: 'PATCH',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({
          fields: {
            token: { stringValue: String(body.token) },
            uid: { stringValue: String(body.uid) },
            role: { stringValue: String(body.role || '') },
            groupIds: { arrayValue: { values: (body.groupIds || []).map(g => ({ stringValue: String(g) })) } },
            platform: { stringValue: String(body.platform || 'android') },
            at: { integerValue: String(Date.now()) },
          },
        }),
      });
      return new Response('ok');
    }
    if (request.method === 'DELETE' && url.pathname === '/device') {
      if (request.headers.get('x-secret') !== env.REGISTER_SECRET) return new Response('no', { status: 403 });
      const uid = url.searchParams.get('uid');
      if (!uid) return new Response('bad', { status: 400 });
      const token = await googleToken(env, FS_SCOPE);
      await fetch('https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID +
        '/databases/(default)/documents/devices/' + encodeURIComponent(uid),
        { method: 'DELETE', headers: { authorization: 'Bearer ' + token } });
      return new Response('ok');
    }
    return new Response('salahi push worker', { status: 200 });
  },

  async scheduled(event, env, ctx) {
    const fsToken = await googleToken(env, FS_SCOPE);
    const saToken = await googleToken(env, FCM_SCOPE);
    const since = await getCursor(env, fsToken);
    const now = Date.now();

    // كل رسايل الشات في كل الجروبات بعد آخر نقطة
    const msgs = await fsQuery(env, fsToken, {
      from: [{ collectionId: 'chat', allDescendants: true }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [{ fieldFilter: { field: { fieldPath: 'ts' }, op: 'GREATER_THAN', value: { integerValue: String(since) } } }],
        },
      },
      orderBy: [{ field: { fieldPath: 'ts' }, direction: 'ASCENDING' }],
      limit: 300,
    });

    // تجميع: جروب + صلاة => عدد
    const buckets = new Map();
    for (const m of msgs) {
      const parts = m._path.split('/');           // projects/../documents/groups/{gid}/chat/{id}
      const gi = parts.indexOf('groups');
      const gid = gi >= 0 ? parts[gi + 1] : '';
      if (!gid) continue;
      const key = gid + '|' + (m.prayer || '');
      const b = buckets.get(key) || { gid, prayer: m.prayer || '', count: 0 };
      b.count++;
      buckets.set(key, b);
    }

    for (const b of buckets.values()) {
      // توكنات الأعضاء اللي ليهم حق الجروب ده
      const devs = await fsQuery(env, fsToken, {
        from: [{ collectionId: 'devices' }],
        where: {
          fieldFilter: { field: { fieldPath: 'groupIds' }, op: 'ARRAY_CONTAINS', value: { stringValue: b.gid } },
        },
        limit: 500,
      });
      const tokens = devs.map(d => d.token).filter(Boolean);
      if (tokens.length) await sendFcm(env, saToken, tokens, b.gid, b.prayer, b.count);
    }

    await setCursor(env, fsToken, now);
  },
};
