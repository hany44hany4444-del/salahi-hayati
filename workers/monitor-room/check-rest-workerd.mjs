// دخان على بيئة Cloudflare الحقيقية (workerd): توقيع توكن حساب الخدمة، ونداء Firestore REST،
// ودقة الطابع الزمني بالميكروثانية — كل ده من غير أي حساب حقيقي (شبكة مستجيبة محليًا).
// الهدف: يمسك أي خيار مش مدعوم في بيئة Workers زي redirect:'error' اللي بيرمي TypeError هناك.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {pathToFileURL, fileURLToPath} from 'node:url';

const path = process.env.MINIFLARE_MODULE;
if (!path) throw Error('Set MINIFLARE_MODULE to a local Miniflare entry file');
const {Miniflare} = await import(pathToFileURL(path));

const {privateKey} = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
  publicKeyEncoding: {type: 'spki', format: 'pem'}
});

const script = `
import {googleToken, firestoreRest, verifiedFirebaseUid} from './firestore-rest.mjs';
export default {
  async fetch(request, env) {
    const token = await googleToken({FIRESTORE_SA_JSON: env.SA_JSON});
    const db = firestoreRest(env.PROJECT, token);
    const missing = await db.doc('monitorSettings/active').get();
    const page = await db.collectionGroup('chat').orderBy('discoverAt', 'desc').withDocumentTie().limit(1).get();
    const fake = new Request('https://x/', {headers: {authorization: 'Bearer ' + env.ID_TOKEN}});
    const uid = await verifiedFirebaseUid(env.PROJECT, env.WEB_KEY, fake);
    const row = page.docs[0];
    return Response.json({
      token: token,
      missing: missing.exists,
      rows: page.size,
      timestamp: row && row.data().discoverAt && row.data().discoverAt.rfc3339,
      uid: uid
    });
  }
};
`;

const project = 'probe-project';
const payload = Buffer.from(JSON.stringify({aud: project, iss: 'https://securetoken.google.com/' + project, sub: 'uid-1'})).toString('base64url');
const idToken = 'e30.' + payload + '.sig';

const outbound = async (request) => {
  const url = request.url;
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    return Response.json({access_token: 'access-1', expires_in: 3600});
  }
  if (url.startsWith('https://identitytoolkit.googleapis.com/')) {
    return Response.json({users: [{localId: 'uid-1'}]});
  }
  if (url.includes(':runQuery')) {
    const body = await request.json();
    const query = body.structuredQuery;
    assert.equal(query.from[0].collectionId, 'chat');
    assert.equal(query.from[0].allDescendants, true);
    assert.deepEqual(query.orderBy, [{field: {fieldPath: 'discoverAt'}, direction: 'DESCENDING'}, {field: {fieldPath: '__name__'}, direction: 'DESCENDING'}]);
    return Response.json([{document: {
      name: 'projects/probe-project/databases/(default)/documents/groups/g1/chat/m1',
      fields: {discoverAt: {timestampValue: '2026-12-14T08:00:00.123456Z'}, text: {stringValue: 'اختبار'}}
    }}]);
  }
  if (url.includes('/documents/monitorSettings/active')) {
    return new Response(JSON.stringify({error: {message: 'Document not found', status: 'NOT_FOUND'}}), {status: 404, headers: {'Content-Type': 'application/json'}});
  }
  return new Response(JSON.stringify({error: {message: 'unexpected ' + url, status: 'UNEXPECTED'}}), {status: 500, headers: {'Content-Type': 'application/json'}});
};

const mf = new Miniflare({
  workers: [{
    modules: true,
    modulesRoot: fileURLToPath(new URL('.', import.meta.url)),
    scriptPath: fileURLToPath(new URL('./__check-entry.mjs', import.meta.url)),
    script,
    compatibilityDate: '2026-08-01',
    bindings: {
      SA_JSON: JSON.stringify({client_email: 'probe@test.invalid', private_key: privateKey}),
      PROJECT: project,
      WEB_KEY: 'web-key',
      ID_TOKEN: idToken
    },
    outboundService: outbound
  }]
});

try {
  const response = await mf.dispatchFetch('https://probe.invalid/');
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.token, 'access-1');
  assert.equal(body.missing, false);
  assert.equal(body.rows, 1);
  assert.equal(body.timestamp, '2026-12-14T08:00:00.123456Z');
  assert.equal(body.uid, 'uid-1');
  console.log('firestore-rest works inside workerd: service token, REST read, microsecond timestamp, identity check');
} finally {
  await mf.dispose();
}
