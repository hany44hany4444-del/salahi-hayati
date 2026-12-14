// اختبار تجهيز النسخة الحقيقية — بمفتاح وهمي وشبكة محاكاة. مفيش أي نداء حقيقي لجوجل.
import {generateKeyPairSync} from 'node:crypto';
import {
  serviceToken, deployRules, ensureIndexes, indexState, waitIndexes,
  ensureMonitorUser, ensureMonitorAccess, verifyDiscoveryQueries, REQUIRED_INDEXES
} from './setup.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; return } fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)) };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), {got: a, want: b});

const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048, privateKeyEncoding: {type: 'pkcs8', format: 'pem'}, publicKeyEncoding: {type: 'spki', format: 'pem'}});
const SA = {client_email: 'setup@test.invalid', private_key: privateKey};
const PROJECT = 'probe-project';
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

/* ---------- ١) التوكن ---------- */
{
  let seen = null;
  const fetchImpl = async (url, init) => { seen = {url, body: init.body}; return json({access_token: 'tok-1', expires_in: 3600}) };
  const token = await serviceToken(SA, {fetchImpl});
  eq('token value', token, 'tok-1');
  ok('token request is jwt-bearer', /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/.test(seen.body), seen.body.slice(0, 80));
  ok('token request carries assertion', /assertion=[\w-]+\.[\w-]+\.[\w-]+/.test(seen.body));
  let threw = false;
  try { await serviceToken({}, {fetchImpl}) } catch { threw = true }
  ok('token needs a service identity', threw);
}

/* ---------- ٢) خادم وهمي بيحفظ الحالة ---------- */
function server({indexStates = ['READY'], release = null} = {}) {
  const state = {indexes: {chat: [], supchat: []}, creates: 0, rulesets: 0, release, writes: [], docs: {}, groups: [{id: 'g1', name: 'أسرة النور'}, {id: 'g2', name: ''}], users: [], stateCursor: 0};
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    const path = url.replace('https://', '').split('?')[0];
    // single-field index config
    const idx = /^firestore\.googleapis\.com\/v1\/projects\/[^/]+\/databases\/\(default\)\/collectionGroups\/(\w+)\/fields\/discoverAt/.exec(path);
    if (idx) {
      const group = idx[1];
      if (method === 'GET') {
        return json({name: 'projects/p/databases/(default)/collectionGroups/' + group + '/fields/discoverAt',
          indexConfig: {indexes: state.indexes[group].map((entry) => ({...entry, state: indexStates[Math.min(state.stateCursor, indexStates.length - 1)]}))}});
      }
      state.creates++;
      state.indexes[group] = body.indexConfig.indexes;
      return json({name: 'projects/p/databases/(default)/collectionGroups/' + group + '/fields/discoverAt', indexConfig: body.indexConfig});
    }
    // firestore documents
    const docPath = /^firestore\.googleapis\.com\/v1\/projects\/[^/]+\/databases\/\(default\)\/documents\/(.+)$/.exec(path);
    if (docPath && method === 'GET') {
      if (docPath[1] === 'groups') return json({documents: state.groups.map((g) => ({name: `projects/p/databases/(default)/documents/groups/${g.id}`, fields: g.name ? {name: {stringValue: g.name}} : {}}))});
      const found = state.docs[docPath[1]];
      return found ? json({name: 'projects/p/databases/(default)/documents/' + docPath[1], fields: found}) : json({error: {message: 'Document not found', status: 'NOT_FOUND'}}, 404);
    }
    if (/:commit$/.test(path)) {
      for (const write of body.writes) {
        state.writes.push(write);
        const rel = write.update.name.split('/documents/')[1];
        const paths = write.updateMask && write.updateMask.fieldPaths;
        if (!paths) {
          // بدون قناع = استبدال كامل (السلوك اللي كان بيضيع بيانات)
          state.docs[rel] = write.update.fields;
          continue;
        }
        const merged = {...(state.docs[rel] || {})};
        for (const key of paths) {
          if (write.update.fields[key] === undefined) delete merged[key];
          else merged[key] = write.update.fields[key];
        }
        state.docs[rel] = merged;
      }
      return json({writeResults: body.writes.map(() => ({}))});
    }
    if (/documents:runQuery$/.test(path)) return json([{readTime: 'now'}, {}]);
    // rules
    if (/firebaserules\.googleapis\.com\/v1\/projects\/[^/]+\/rulesets$/.test(path) && method === 'POST') {
      state.rulesets++;
      return json({name: `projects/${PROJECT}/rulesets/rs-${state.rulesets}`});
    }
    if (/releases\/cloud\.firestore$/.test(path) && method === 'PATCH') return json({name: body.release.name});
    if (/releases\/cloud\.firestore$/.test(path) && method === 'GET') {
      return state.release ? json(state.release) : json({error: {message: 'No release', status: 'NOT_FOUND'}}, 404);
    }
    // identity
    if (/accounts:lookup$/.test(path)) {
      const email = body.email[0];
      const user = state.users.find((u) => u.email === email);
      return json(user ? {users: [{localId: user.uid, email}]} : {});
    }
    if (/\/projects\/[^/]+\/accounts$/.test(path) && method === 'POST') {
      const user = {uid: 'uid-monitor', email: body.email};
      state.users.push(user);
      return json({localId: user.uid, email: user.email});
    }
    return json({error: {message: 'unexpected ' + method + ' ' + path, status: 'UNEXPECTED'}}, 500);
  };
  return {fetchImpl, state};
}

/* ---------- ٣) رفع القواعد ---------- */
{
  const {fetchImpl, state} = server();
  const ruleset = await deployRules({project: PROJECT, token: 't', source: 'rules_version = "2";', fetchImpl});
  eq('ruleset name', ruleset, 'projects/probe-project/rulesets/rs-1');
  eq('one ruleset created', state.rulesets, 1);
}

/* ---------- ٤) الفهارس ---------- */
{
  const {fetchImpl, state} = server();
  eq('required index count', REQUIRED_INDEXES.length, 4);
  const created = await ensureIndexes({project: PROJECT, token: 't', fetchImpl});
  eq('first run creates four', created.sort(), ['chat/ASCENDING', 'chat/DESCENDING', 'supchat/ASCENDING', 'supchat/DESCENDING']);
  eq('server saw one config write per lane', state.creates, 2);
  const again = await ensureIndexes({project: PROJECT, token: 't', fetchImpl});
  eq('second run creates nothing', again, []);
  eq('server still at two config writes', state.creates, 2);
  const state2 = await indexState({project: PROJECT, token: 't', fetchImpl});
  eq('state reports ready', state2, {chat: [{order: 'ASCENDING', state: 'READY'}, {order: 'DESCENDING', state: 'READY'}], supchat: [{order: 'ASCENDING', state: 'READY'}, {order: 'DESCENDING', state: 'READY'}]});
}
{
  const {fetchImpl: f2, state} = server({indexStates: ['CREATING', 'CREATING', 'READY']});
  await ensureIndexes({project: PROJECT, token: 't', fetchImpl: f2});
  let ticks = 0;
  const result = await waitIndexes({project: PROJECT, token: 't', fetchImpl: f2, sleep: async () => { ticks++; state.stateCursor = ticks } });
  ok('waits then reports ready', Object.values(result).flat().every((e) => e.state === 'READY'));
  ok('polled more than once', ticks >= 1, ticks);
}
{
  const {fetchImpl, state} = server({indexStates: ['NEEDS_REPAIR']});
  await ensureIndexes({project: PROJECT, token: 't', fetchImpl});
  let threw = '';
  try { await waitIndexes({project: PROJECT, token: 't', fetchImpl, sleep: async () => {}}) } catch (error) { threw = error.message }
  ok('needs-repair stops the setup', /index-needs-repair/.test(threw), threw);
}
{
  const {fetchImpl, state} = server({indexStates: ['CREATING']});
  await ensureIndexes({project: PROJECT, token: 't', fetchImpl});
  let threw = '';
  try { await waitIndexes({project: PROJECT, token: 't', fetchImpl, timeoutMs: 0, sleep: async () => {}}) } catch (error) { threw = error.message }
  ok('timeout reports the state', /index-timeout/.test(threw), threw);
}

/* ---------- ٥) حساب المراقب ---------- */
{
  const {fetchImpl, state} = server();
  const first = await ensureMonitorUser({project: PROJECT, token: 't', email: 'monitor@test.invalid', password: 'pw-1', name: 'المراقب', fetchImpl});
  eq('monitor created', [first.uid, first.created], ['uid-monitor', true]);
  const second = await ensureMonitorUser({project: PROJECT, token: 't', email: 'monitor@test.invalid', password: 'pw-1', name: 'المراقب', fetchImpl});
  eq('monitor reused', [second.uid, second.created], ['uid-monitor', false]);
  eq('one auth user', state.users.length, 1);
  let threw = '';
  try { await ensureMonitorUser({project: PROJECT, token: 't', email: 'other@test.invalid', name: 'x', fetchImpl}) } catch (error) { threw = error.message }
  ok('new user without password refused', /monitor-password-required/.test(threw), threw);
}

/* ---------- ٦) إذن المراقب والكتالوج ---------- */
{
  const {fetchImpl, state} = server();
  const first = await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl});
  eq('first run writes member, settings and two catalog rows', state.writes.length, 4);
  eq('permissions default off', first.permissions, {kids: false, supervisors: false});
  eq('catalog updated for both groups', first.catalogUpdated, 2);
  const second = await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl});
  eq('second run writes nothing', state.writes.length, 4);
  eq('second run catalog quiet', second.catalogUpdated, 0);
  eq('member role', state.docs['members/uid-monitor'].role.stringValue, 'monitor');
  eq('configured uid', state.docs['monitorSettings/active'].uid.stringValue, 'uid-monitor');
  eq('catalog label from group name', state.docs['monitorRoomCatalog/g1'].label.stringValue, 'أسرة النور');
  eq('catalog falls back to id', state.docs['monitorRoomCatalog/g2'].label.stringValue, 'g2');
}
{
  // كل كتابة لازم تحدد حقولها بقناع، وإلا Firestore بيستبدل المستند كله
  const {fetchImpl, state} = server();
  await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl});
  ok('every write carries an updateMask', state.writes.every((w) => w.updateMask && w.updateMask.fieldPaths.length), state.writes.map((w) => w.updateMask));
  eq('member write mask', state.writes.find((w) => /members\//.test(w.update.name)).updateMask.fieldPaths, ['role', 'name', 'createdAt']);
  eq('settings write mask', state.writes.find((w) => /monitorSettings/.test(w.update.name)).updateMask.fieldPaths, ['uid', 'permissions']);
  eq('catalog write mask', state.writes.find((w) => /monitorRoomCatalog/.test(w.update.name)).updateMask.fieldPaths, ['label']);
}
{
  // عضوية موجودة بدور تاني: مفيش تحويل صامت، والحقول التانية بتفضل زي ما هي
  const {fetchImpl, state} = server();
  state.docs['members/uid-monitor'] = {role: {stringValue: 'child'}, groupId: {stringValue: 'g1'}, childId: {stringValue: 'c1'}, name: {stringValue: 'طفل'}};
  let threw = '';
  try { await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl}) } catch (error) { threw = error.message }
  ok('role change refused by default', /member-role-conflict:child/.test(threw), threw);
  eq('nothing written on refusal', state.writes.length, 0);
  const result = await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl, allowRoleChange: true});
  eq('explicit role change writes', result.memberWritten, true);
  eq('groupId survives the masked write', state.docs['members/uid-monitor'].groupId.stringValue, 'g1');
  eq('childId survives the masked write', state.docs['members/uid-monitor'].childId.stringValue, 'c1');
  eq('role becomes monitor', state.docs['members/uid-monitor'].role.stringValue, 'monitor');
}
{
  // إعدادات بتشاور على مراقب تاني: مفيش إعادة تعيين صامتة
  const {fetchImpl, state} = server();
  state.docs['monitorSettings/active'] = {uid: {stringValue: 'someone-else'}, permissions: {mapValue: {fields: {kids: {booleanValue: true}, supervisors: {booleanValue: true}}}}};
  let threw = '';
  try { await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl}) } catch (error) { threw = error.message }
  ok('settings conflict refused by default', /monitor-settings-conflict:someone-else/.test(threw), threw);
  const result = await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl, allowRoleChange: true});
  eq('explicit reassignment writes', result.settingsWritten, true);
  eq('new uid written', state.docs['monitorSettings/active'].uid.stringValue, 'uid-monitor');
}
{
  // لو مدير كان مفعّل الوصول، التشغيل التاني مش بيقفله
  const {fetchImpl, state} = server();
  state.docs['monitorSettings/active'] = {uid: {stringValue: 'uid-monitor'}, permissions: {mapValue: {fields: {kids: {booleanValue: true}, supervisors: {booleanValue: false}}}}};
  state.docs['members/uid-monitor'] = {role: {stringValue: 'monitor'}};
  const result = await ensureMonitorAccess({project: PROJECT, token: 't', uid: 'uid-monitor', fetchImpl});
  eq('existing permissions preserved', result.permissions, {kids: true, supervisors: false});
  eq('settings not rewritten', state.docs['monitorSettings/active'].permissions.mapValue.fields.kids.booleanValue, true);
  ok('no settings write', state.writes.every((w) => !/monitorSettings/.test(w.update.name)), state.writes.map((w) => w.update.name));
}

/* ---------- ٧) تأكيد الاستعلامات ---------- */
{
  const {fetchImpl} = server();
  const result = await verifyDiscoveryQueries({project: PROJECT, token: 't', fetchImpl});
  eq('both discovery queries accepted', result, {chat: {ok: true, rows: 0}, supchat: {ok: true, rows: 0}});
}

console.log('pass', pass, 'fail', fail);
if (fail) process.exit(1);
