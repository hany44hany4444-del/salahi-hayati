// تجهيز النسخة الحقيقية — قواعد، فهارس، وحساب المراقب.
// بيتشغل بمفتاح حساب خدمة (Admin SDK) على الجهاز بس. المفتاح مش بيتحفظ في الريبو
// ولا بيتبعت لأي حد. كل خطوة idempotent: تشغيلها تاني مش بتكرر ولا بتصفّر حاجة.
//
//   node tools/real/setup.mjs check  --key ~/sa.json [--project P]
//   node tools/real/setup.mjs apply  --key ~/sa.json [--project P] [--monitor-email E] [--monitor-name N] [--password-out /tmp/monitor-pass.txt]
//
// check  = قراءة فقط: الفهارس وحالتها، إصدار القواعد الحالي، حساب المراقب، الكتالوج.
// apply  = يرفع القواعد، ينشئ الفهارس الناقصة ويستنى READY، وينشئ/يظبط حساب المراقب.
// مفيش أي نشر Worker هنا ومفيش أي حاجة بتتصرف.

import {readFileSync, writeFileSync} from 'node:fs';
import {webcrypto as crypto} from 'node:crypto';

const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FIRESTORE = 'https://firestore.googleapis.com/v1';
const RULES_API = 'https://firebaserules.googleapis.com/v1';
const IDENTITY = 'https://identitytoolkit.googleapis.com/v1';
const RELEASE = 'cloud.firestore';

export const REQUIRED_INDEXES = ['chat', 'supchat'].flatMap((group) =>
  ['ASCENDING', 'DESCENDING'].map((order) => ({
    collectionGroup: group,
    queryScope: 'COLLECTION_GROUP',
    fields: [{fieldPath: 'discoverAt', order}]
  }))
);

const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (value) => new TextEncoder().encode(value);

export async function serviceToken(sa, {fetchImpl = fetch, scope = SCOPE} = {}) {
  if (!sa || !sa.client_email || !sa.private_key) throw Error('missing-service-identity');
  const pem = sa.private_key.replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(Buffer.from(pem, 'base64')), {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(bytes(JSON.stringify({alg: 'RS256', typ: 'JWT'})));
  const payload = b64url(bytes(JSON.stringify({iss: sa.client_email, scope, aud: TOKEN_URL, iat: now, exp: now + 600})));
  const signature = b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, bytes(head + '.' + payload))));
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + payload + '.' + signature}).toString(),
    redirect: 'error'
  });
  if (!response.ok) throw Error('service-token-unavailable:' + response.status);
  const body = await response.json();
  if (!body.access_token) throw Error('service-token-unavailable');
  return body.access_token;
}

async function call(url, {method = 'GET', token, body, fetchImpl = fetch} = {}) {
  const response = await fetchImpl(url, {
    method,
    headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error'
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null } catch {}
  if (!response.ok) {
    const detail = parsed && parsed.error ? parsed.error.message || parsed.error.status : text.slice(0, 200);
    throw Error(response.status + ':' + String(detail).slice(0, 300));
  }
  return parsed;
}

/* ---------- القواعد ---------- */

export async function deployRules({project, token, source, fetchImpl}) {
  const created = await call(`${RULES_API}/projects/${project}/rulesets`, {
    method: 'POST', token, fetchImpl, body: {source: {files: [{name: 'firestore.rules', content: source}]}}
  });
  if (!created || !created.name) throw Error('ruleset-not-created');
  const release = `projects/${project}/releases/${RELEASE}`;
  try {
    await call(`${RULES_API}/${release}`, {method: 'PATCH', token, fetchImpl, body: {release: {name: release, rulesetName: created.name}}});
  } catch (error) {
    if (!/^404/.test(error.message)) throw error;
    await call(`${RULES_API}/projects/${project}/releases`, {method: 'POST', token, fetchImpl, body: {name: release, rulesetName: created.name}});
  }
  return created.name;
}

export async function currentRelease({project, token, fetchImpl}) {
  try {
    const release = await call(`${RULES_API}/projects/${project}/releases/${RELEASE}`, {token, fetchImpl});
    return {rulesetName: release.rulesetName || '', updateTime: release.updateTime || ''};
  } catch (error) {
    if (/^404/.test(error.message)) return null;
    throw error;
  }
}

/* ---------- الفهارس ---------- */

const fieldPath = (project, group) => `${FIRESTORE}/projects/${project}/databases/(default)/collectionGroups/${group}/fields/discoverAt`;

// فهارس الحقل الواحد على مستوى المجموعة مش بتتعمل من مسار indexes المركّب —
// Firestore بيرفضها: "configure using single field index controls". الصح هو تعديل
// indexConfig بتاع الحقل نفسه، مع الحفاظ على الموجود وزيادة الناقص بس.
export async function fieldConfig({project, group, token, fetchImpl}) {
  const body = await call(fieldPath(project, group), {token, fetchImpl});
  const config = (body && body.indexConfig) || {};
  return {indexes: config.indexes || [], usesAncestorConfig: config.usesAncestorConfig === true};
}

const matches = (index, want) => index.queryScope === want.queryScope &&
  Array.isArray(index.fields) && index.fields.length === 1 &&
  index.fields[0].fieldPath === want.fields[0].fieldPath && index.fields[0].order === want.fields[0].order;

export async function ensureIndexes({project, token, fetchImpl}) {
  const created = [];
  for (const group of ['chat', 'supchat']) {
    const current = await fieldConfig({project, group, token, fetchImpl});
    const wanted = REQUIRED_INDEXES.filter((want) => want.collectionGroup === group);
    const missing = wanted.filter((want) => !current.indexes.some((index) => matches(index, want)));
    if (!missing.length) continue;
    // الإضافة بس: الموجود بيفضل زي ما هو، والناقص بيتزود في الآخر
    const merged = [...current.indexes.map((index) => ({queryScope: index.queryScope, fields: index.fields})),
      ...missing.map((want) => ({queryScope: want.queryScope, fields: want.fields}))];
    await call(fieldPath(project, group) + '?updateMask=indexConfig', {
      method: 'PATCH', token, fetchImpl, body: {indexConfig: {indexes: merged}}
    });
    created.push(...missing.map((want) => group + '/' + want.fields[0].order));
  }
  return created;
}

export async function indexState({project, token, fetchImpl}) {
  const state = {};
  for (const group of ['chat', 'supchat']) {
    const current = await fieldConfig({project, group, token, fetchImpl});
    state[group] = REQUIRED_INDEXES.filter((want) => want.collectionGroup === group).map((want) => {
      const found = current.indexes.find((index) => matches(index, want));
      return {order: want.fields[0].order, state: found ? found.state || 'UNKNOWN' : 'MISSING'};
    });
  }
  return state;
}

export async function waitIndexes({project, token, fetchImpl, timeoutMs = 900000, intervalMs = 15000, sleep = (ms) => new Promise((r) => setTimeout(r, ms))}) {
  const started = Date.now();
  for (;;) {
    const state = await indexState({project, token, fetchImpl});
    const all = Object.values(state).flat();
    if (all.some((entry) => entry.state === 'NEEDS_REPAIR')) throw Error('index-needs-repair:' + JSON.stringify(state));
    if (all.every((entry) => entry.state === 'READY')) return state;
    if (Date.now() - started > timeoutMs) throw Error('index-timeout:' + JSON.stringify(state));
    await sleep(intervalMs);
  }
}

/* ---------- حساب المراقب ---------- */

export async function findUser({project, token, email, fetchImpl}) {
  const body = await call(`${IDENTITY}/projects/${project}/accounts:lookup`, {method: 'POST', token, fetchImpl, body: {email: [email]}});
  const user = (body && body.users && body.users[0]) || null;
  return user ? {uid: user.localId, email: user.email || email} : null;
}

export async function ensureMonitorUser({project, token, email, password, name, fetchImpl}) {
  const existing = await findUser({project, token, email, fetchImpl});
  if (existing) return {uid: existing.uid, created: false};
  if (!password) throw Error('monitor-password-required');
  const body = await call(`${IDENTITY}/projects/${project}/accounts`, {
    method: 'POST', token, fetchImpl,
    body: {email, password, displayName: name, emailVerified: false}
  });
  if (!body || !body.localId) throw Error('monitor-user-not-created');
  return {uid: body.localId, created: true};
}

const field = (value) => typeof value === 'number' ? {integerValue: String(value)} : typeof value === 'boolean' ? {booleanValue: value} : typeof value === 'string' ? {stringValue: value} : value && typeof value === 'object' ? {mapValue: {fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, field(v)]))}} : {nullValue: null};
const docName = (project, path) => `projects/${project}/databases/(default)/documents/${path}`;

async function commit(project, token, writes, fetchImpl) {
  await call(`${FIRESTORE}/projects/${project}/databases/(default)/documents:commit`, {method: 'POST', token, fetchImpl, body: {writes}});
}

async function readDoc({project, path, token, fetchImpl}) {
  try {
    const doc = await call(`${FIRESTORE}/projects/${project}/databases/(default)/documents/${path}`, {token, fetchImpl});
    return doc && doc.fields ? doc : null;
  } catch (error) {
    if (/^404/.test(error.message)) return null;
    throw error;
  }
}

async function listGroups({project, token, fetchImpl}) {
  const body = await call(`${FIRESTORE}/projects/${project}/databases/(default)/documents/groups?pageSize=300`, {token, fetchImpl});
  return ((body && body.documents) || []).map((doc) => ({
    id: doc.name.split('/').pop(),
    name: (doc.fields && doc.fields.name && doc.fields.name.stringValue) || ''
  }));
}

export async function ensureMonitorAccess({project, token, uid, name = 'المراقب', fetchImpl, withCatalog = true, allowRoleChange = false}) {
  const writes = [];
  // كل كتابة بتحدد الحقول بالظبط: بدون updateMask كان Firestore بيستبدل المستند كله،
  // فأي عضوية موجودة كانت هتفقد groupId/childId/name، وأي إعدادات كانت هتفقد مفاتيحها.
  const mask = (paths) => ({fieldPaths: paths});
  const member = await readDoc({project, path: `members/${uid}`, token, fetchImpl});
  const memberFields = (member && member.fields) || {};
  const currentRole = (memberFields.role || {}).stringValue || '';
  let memberWritten = false;
  if (currentRole !== 'monitor') {
    if (currentRole && !allowRoleChange) throw Error('member-role-conflict:' + currentRole);
    writes.push({
      update: {
        name: docName(project, `members/${uid}`),
        fields: {role: field('monitor'), name: field(name), createdAt: field(Date.now())}
      },
      updateMask: mask(['role', 'name', 'createdAt'])
    });
    memberWritten = true;
  }
  const settings = await readDoc({project, path: 'monitorSettings/active', token, fetchImpl});
  const settingsFields = (settings && settings.fields) || {};
  const configuredUid = (settingsFields.uid || {}).stringValue || '';
  const permissions = settingsFields.permissions && settingsFields.permissions.mapValue ? settingsFields.permissions.mapValue.fields || {} : {};
  const permissionValue = {
    kids: (permissions.kids || {}).booleanValue === true,
    supervisors: (permissions.supervisors || {}).booleanValue === true
  };
  let settingsWritten = false;
  if (configuredUid !== uid || !settingsFields.permissions) {
    if (configuredUid && configuredUid !== uid && !allowRoleChange) throw Error('monitor-settings-conflict:' + configuredUid);
    writes.push({
      update: {
        name: docName(project, 'monitorSettings/active'),
        fields: {uid: field(uid), permissions: field(permissionValue)}
      },
      updateMask: mask(['uid', 'permissions'])
    });
    settingsWritten = true;
  }
  const catalog = [];
  if (withCatalog) {
    const groups = await listGroups({project, token, fetchImpl});
    for (const group of groups) {
      const existing = await readDoc({project, path: `monitorRoomCatalog/${group.id}`, token, fetchImpl});
      const label = group.name || group.id;
      const current = existing && existing.fields && existing.fields.label && existing.fields.label.stringValue;
      if (current === label) continue;
      writes.push({
        update: {name: docName(project, `monitorRoomCatalog/${group.id}`), fields: {label: field(label)}},
        updateMask: mask(['label'])
      });
      catalog.push(group.id);
    }
  }
  if (writes.length) await commit(project, token, writes, fetchImpl);
  return {memberWritten, settingsWritten, permissions: permissionValue, catalogUpdated: catalog.length};
}

/* ---------- تأكيد الاستعلامات على المشروع الحقيقي ---------- */

export async function verifyDiscoveryQueries({project, token, fetchImpl}) {
  const out = {};
  for (const group of ['chat', 'supchat']) {
    const body = await call(`${FIRESTORE}/projects/${project}/databases/(default)/documents:runQuery`, {
      method: 'POST', token, fetchImpl,
      body: {structuredQuery: {from: [{collectionId: group, allDescendants: true}], orderBy: [{field: {fieldPath: 'discoverAt'}, direction: 'DESCENDING'}], limit: 1}}
    });
    const rows = (body || []).filter((row) => row.document);
    out[group] = {ok: true, rows: rows.length};
  }
  return out;
}

/* ---------- التقرير ---------- */

export async function report({project, token, fetchImpl, monitorEmail}) {
  const release = await currentRelease({project, token, fetchImpl});
  const indexes = await indexState({project, token, fetchImpl});
  let monitor = null;
  if (monitorEmail) {
    monitor = await findUser({project, token, email: monitorEmail, fetchImpl});
    if (monitor) {
      const member = await readDoc({project, path: `members/${monitor.uid}`, token, fetchImpl});
      const settings = await readDoc({project, path: 'monitorSettings/active', token, fetchImpl});
      monitor = {
        uid: monitor.uid,
        role: ((member && member.fields && member.fields.role) || {}).stringValue || '',
        configured: ((settings && settings.fields && settings.fields.uid) || {}).stringValue === monitor.uid,
        permissions: settings && settings.fields && settings.fields.permissions ? settings.fields.permissions.mapValue.fields : null
      };
    }
  }
  return {project, rules: release, indexes, monitor};
}

/* ---------- CLI ---------- */

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
};

if (argv[0] === 'check' || argv[0] === 'apply') {
  const mode = argv[0];
  const keyPath = flag('key') || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const project = flag('project') || 'salahi-hayati-321e7';
  // إما مفتاح حساب خدمة، أو توكن وصول جاهز (للقراءة بس من غير ما نطلب مفتاح).
  const token = flag('token') || await serviceToken(JSON.parse(readFileSync(keyPath || '', 'utf8')));
  if (!token) { console.error('محتاج --key لملف حساب الخدمة أو --token'); process.exit(2) }
  if (mode === 'check') {
    console.log(JSON.stringify(await report({project, token, monitorEmail: flag('monitor-email')}), null, 2));
  } else {
    if (argv.includes('--skip-rules')) {
      console.log('rules skipped');
    } else {
      const ruleset = await deployRules({project, token, source: readFileSync('firestore.rules', 'utf8')});
      console.log('rules deployed', ruleset);
    }
    console.log('indexes created', await ensureIndexes({project, token}));
    console.log('indexes ready', JSON.stringify(await waitIndexes({project, token})));
    const email = flag('monitor-email');
    if (email) {
      const password = flag('password') || crypto.randomUUID().replace(/-/g, '') + 'Aa1';
      const user = await ensureMonitorUser({project, token, email, password, name: flag('monitor-name') || 'المراقب'});
      if (user.created) {
        const out = flag('password-out');
        if (out) writeFileSync(out, password + '\n', {mode: 0o600});
        console.log('monitor created', user.uid, out ? 'password written to ' + out : 'password NOT saved');
      } else {
        console.log('monitor exists', user.uid);
      }
      console.log('monitor access', JSON.stringify(await ensureMonitorAccess({project, token, uid: user.uid, name: flag('monitor-name') || 'المراقب', allowRoleChange: argv.includes('--allow-role-change')})));
    }
    console.log('queries', JSON.stringify(await verifyDiscoveryQueries({project, token})));
    console.log(JSON.stringify(await report({project, token, monitorEmail: email}), null, 2));
  }
}
