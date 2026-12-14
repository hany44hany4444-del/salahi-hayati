// دخان كامل على بيئة Cloudflare الحقيقية (workerd) لمسار قراءة غرفة المراقب:
// توكن حساب خدمة → تحقّق هوية Firebase → معاملة Firestore (قراءة إعدادات/مجموعة/عضوية)
// → صفحة إسقاطات → تحقّق من الأصل الحالي → رد للمستخدم.
// الشبكة كلها مستجيبة محليًا، ومفيش أي حساب أو قاعدة بيانات حقيقية.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {pathToFileURL, fileURLToPath} from 'node:url';

const path = process.env.MINIFLARE_MODULE;
if (!path) throw Error('Set MINIFLARE_MODULE to a local Miniflare entry file');
const {Miniflare} = await import(pathToFileURL(path));

const project = 'probe-project';
const root = 'projects/' + project + '/databases/(default)/documents';
const projectionId = 'a'.repeat(32);
const messageTs = 1765700000000;
const text = 'السلام عليكم';
const now = Math.floor(Date.now() / 1000);

const str = (v) => ({stringValue: v});
const int = (v) => ({integerValue: String(v)});
const bool = (v) => ({booleanValue: v});
const map = (obj) => ({mapValue: {fields: obj}});

const docs = {
  'monitorSettings/active': {uid: str('u1'), permissions: map({kids: bool(true), supervisors: bool(false)})},
  'groups/g1': {archived: bool(false), permissions: map({kids: bool(true), supervisors: bool(false)})},
  'members/u1': {role: str('monitor')},
  'members/u2': {role: str('child'), groupId: str('g1'), childId: str('c1')},
  'groups/g1/chat/m1': {uid: str('u2'), role: str('child'), kind: str('text'), text: str(text), ts: int(messageTs), bot: bool(false)},
  ['monitorTextRooms/g1/kids/' + projectionId]: {text: str(text), ts: int(messageTs), role: str('student')}
};
const links = {
  ['monitorProjectionPrivate/' + 'b'.repeat(64)]: {groupId: str('g1'), lane: str('chat'), messageId: str('m1'), projectionId: str(projectionId)}
};

const token = (() => {
  const payload = Buffer.from(JSON.stringify({aud: project, iss: 'https://securetoken.google.com/' + project, sub: 'u1', iat: now, exp: now + 600})).toString('base64url');
  return 'e30.' + payload + '.sig';
})();

let settingsOverride = null;

const outbound = async (request) => {
  const url = request.url;
  const body = request.method === 'POST' && request.headers.get('content-type') && /json/.test(request.headers.get('content-type'))
    ? await request.json().catch(() => null) : null;
  if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({access_token: 'access-1', expires_in: 3600});
  if (url.startsWith('https://identitytoolkit.googleapis.com/')) return Response.json({users: [{localId: 'u1'}]});
  if (url.endsWith(':beginTransaction')) return Response.json({transaction: 'tx-1'});
  if (url.endsWith(':commit')) return Response.json({writeResults: (body.writes || []).map(() => ({})), commitTime: new Date().toISOString()});
  if (url.endsWith(':batchGet')) {
    return Response.json((body.documents || []).map((name) => {
      const rel = name.slice(root.length + 1);
      const fields = rel === 'monitorSettings/active' && settingsOverride ? settingsOverride : docs[rel];
      return fields ? {found: {name, fields}} : {missing: name};
    }));
  }
  if (url.endsWith(':runQuery')) {
    const from = body.structuredQuery.from[0];
    if (from.collectionId === 'kids') {
      return Response.json(Object.entries(docs)
        .filter(([rel]) => rel.startsWith('monitorTextRooms/g1/kids/'))
        .map(([rel, fields]) => ({document: {name: root + '/' + rel, fields}})));
    }
    if (from.collectionId === 'monitorProjectionPrivate') {
      return Response.json(Object.entries(links).map(([rel, fields]) => ({document: {name: root + '/' + rel, fields}})));
    }
    return Response.json([]);
  }
  return new Response(JSON.stringify({error: {message: 'unexpected ' + request.method + ' ' + url, status: 'UNEXPECTED'}}), {status: 500, headers: {'Content-Type': 'application/json'}});
};

const {privateKey} = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
  publicKeyEncoding: {type: 'spki', format: 'pem'}
});

const mf = new Miniflare({
  workers: [{
    modules: true,
    modulesRoot: fileURLToPath(new URL('.', import.meta.url)),
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    compatibilityDate: '2026-08-01',
    bindings: {
      ENABLE_MONITOR_ROOM: 'true',
      FREE_PLAN_VERIFIED: 'true',
      CLIENT_ORIGINS: 'https://localhost',
      FIRESTORE_PROJECT: project,
      FIREBASE_WEB_KEY: 'web-key',
      MONITOR_CURSOR_KEY: 'c'.repeat(64),
      FIRESTORE_SA_JSON: JSON.stringify({client_email: 'probe@test.invalid', private_key: privateKey})
    },
    outboundService: outbound
  }]
});

const call = (body, headers = {}) => mf.dispatchFetch('https://room.invalid/monitorRoomText', {
  method: 'POST',
  headers: {'Content-Type': 'application/json', Origin: 'https://localhost', Authorization: 'Bearer ' + token, ...headers},
  body: JSON.stringify({data: body})
});

try {
  let response = await call({groupId: 'g1', lane: 'kids'});
  let body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.result.ok, true, JSON.stringify(body));
  assert.equal(body.result.messages.length, 1);
  assert.deepEqual(body.result.messages[0], {id: projectionId, text, ts: messageTs, role: 'student'});
  assert.equal(body.result.nextCursor, null);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://localhost');

  // إذن مقفول → رفض صريح مش بيانات
  settingsOverride = {uid: str('u1'), permissions: map({kids: bool(false), supervisors: bool(false)})};
  response = await call({groupId: 'g1', lane: 'kids'});
  body = await response.json();
  assert.equal(body.result.ok, false);
  assert.equal(body.result.messages, undefined);
  settingsOverride = null;

  // توكن صفحة مشفّر مزوّر → ٤٠٠
  response = await call({groupId: 'g1', lane: 'kids', cursor: 'not-a-real-token'});
  assert.equal(response.status, 400);

  // من غير توكن هوية → ٤٠١
  response = await mf.dispatchFetch('https://room.invalid/monitorRoomText', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({data: {groupId: 'g1', lane: 'kids'}})
  });
  assert.equal(response.status, 401);

  // أصل مختلف عن الإسقاط (نص اتغيّر) → الرسالة بتختفي
  docs['groups/g1/chat/m1'].text = str('نص تاني');
  response = await call({groupId: 'g1', lane: 'kids'});
  body = await response.json();
  assert.equal(body.result.ok, true);
  assert.equal(body.result.messages.length, 0);
  docs['groups/g1/chat/m1'].text = str(text);

  console.log('monitor room read path works end to end inside workerd: permission gate, projection check, cursor rejection, identity required');
} finally {
  await mf.dispose();
}
