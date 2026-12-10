// ٧ حالات لقواعد السجل بحسابات وهمية (طفل/مشرف/مدير) — على محاكي Firestore
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import fs from 'fs';

const RULES = fs.readFileSync(new URL('./log.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-salahi', firestore: { rules: RULES, host: '127.0.0.1', port: 8080 } });

const d = new Date();
const today = d.getFullYear() + '-' + ('0'+(d.getMonth()+1)).slice(-2) + '-' + ('0'+d.getDate()).slice(-2);
const old = '2026-12-01';
const row = (uid, date, prayer) => ({ uid, childId: 'c1', name: 'طفل', prayer, time: '11:50', status: 'ontime', date, createdAt: Date.now() });

await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'members/u_child1'), { role: 'child', name: 'طفل١', groupId: 'g1' });
  await setDoc(doc(db, 'members/u_child2'), { role: 'child', name: 'طفل٢', groupId: 'g1' });
  await setDoc(doc(db, 'members/u_sup'), { role: 'supervisor', name: 'مشرف', groupIds: ['g1'] });
  await setDoc(doc(db, 'members/u_mgr'), { role: 'manager', name: 'مدير' });
  await setDoc(doc(db, 'groups/g1'), { name: 'جروب ١١ سنة' });
  // سطر قديم موجود (عشان حالة «تعديل سجل قديم»)
  await setDoc(doc(db, 'groups/g1/log/u_child1_'+old+'_fajr'),
    { uid: 'u_child1', childId: 'c1', name: 'طفل١', prayer: 'fajr', time: '05:10', status: 'ontime', date: old, createdAt: Date.now() - 9*86400000 });
});

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@demo.test' }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.log('FAIL', name, String(e && e.message || e).slice(0, 160)); }
}

await t('1. طفل يكتب سطره هو بتاريخ النهاردة → مسموح', async () => {
  const db = as('u_child1');
  await assertSucceeds(setDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_dhuhr'), row('u_child1', today, 'dhuhr')));
});

await t('2. طفل يكتب سطر طفل تاني → مرفوض', async () => {
  const db = as('u_child1');
  await assertFails(setDoc(doc(db, 'groups/g1/log/u_child2_'+today+'_dhuhr'), row('u_child2', today, 'dhuhr')));
});

await t('3. طفل يعدّل سجل قديم → مرفوض', async () => {
  const db = as('u_child1');
  await assertFails(updateDoc(doc(db, 'groups/g1/log/u_child1_'+old+'_fajr'), { status: 'missed' }));
});

await t('4. طفل يحذف سطره → مرفوض', async () => {
  const db = as('u_child1');
  await assertFails(deleteDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_dhuhr')));
});

await t('5. مشرف يكتب/يعدّل/يحذف → مرفوض', async () => {
  const db = as('u_sup');
  await assertFails(setDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_asr'), row('u_child1', today, 'asr')));
  await assertFails(updateDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_dhuhr'), { status: 'missed' }));
  await assertFails(deleteDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_dhuhr')));
});

await t('6. مدير يعدّل ويحذف أي سطر → مسموح', async () => {
  const db = as('u_mgr');
  await assertSucceeds(updateDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_dhuhr'), { status: 'missed' }));
  await assertSucceeds(deleteDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_dhuhr')));
});

await t('7. كتابة voiceReport من الطفل (كل الحقول) → مسموح', async () => {
  const db = as('u_child1');
  await assertSucceeds(setDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_maghrib'),
    { uid: 'u_child1', childId: 'c1', name: 'طفل١', groupId: 'g1', prayer: 'maghrib', time: '17:05',
      date: today, status: 'ontime', createdAt: Date.now(), audio: 'blob', mime: 'audio/webm', text: 'صليت' }));
});

await t('8. زائر مش مسجل يكتب → مرفوض', async () => {
  const db = anon();
  await assertFails(setDoc(doc(db, 'groups/g1/log/u_child1_'+today+'_isha'), row('u_child1', today, 'isha')));
});

console.log('\n== rules: ' + pass + ' passed, ' + fail + ' failed ==');
await env.cleanup();
process.exit(fail ? 1 : 0);
