// معايير الشيت: المشرف بس بيكتبها، الأطفال والمشرف والمدير بيقروها، المراقب ممنوع،
// وممنوع حقول زيادة أو قوائم فاضية أو نسخة غير ١.
// يحتاج محاكي Firestore على 127.0.0.1:8192.
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc, setDoc, getDoc, deleteDoc} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
const env = await initializeTestEnvironment({projectId: 'demo-salahi-sheetsettings', firestore: {host: '127.0.0.1', port: 8192, rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')}});
const gid = 'g1';
const valid = (uid) => ({
  version: 1,
  prayers: ['fajr','dhuhr','asr','maghrib','isha'].map((k) => ({key: k, label: 'صلاة ' + k, synonyms: [k, 'وقت ' + k]})),
  doneWords: ['صليت'], lateWords: ['متأخر'], excusedWords: ['مريض'],
  rules: {requirePrayerName: true, allowFuture: false},
  sourceText: 'الطفل يسجل الصلوات الخمس، والتأخير يتحسب بعد الوقت',
  by: uid, updatedAt: 1
});
try {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'groups/' + gid), {name: 'جروب اختبار', createdAt: 1, by: 'manager'});
    await Promise.all([
      setDoc(doc(db, 'members/sup'), {role: 'supervisor', name: 'مشرف', groupIds: [gid]}),
      setDoc(doc(db, 'members/child'), {role: 'child', name: 'طفل', groupId: gid, childId: 'c1'}),
      setDoc(doc(db, 'members/monitorA'), {role: 'monitor', name: 'المراقب'}),
      setDoc(doc(db, 'members/manager'), {role: 'manager', name: 'مدير'})
    ]);
  });
  const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
  const path = 'groups/' + gid + '/sheetSettings/active';

  await assertSucceeds(setDoc(doc(db('sup'), path), valid('sup')));
  await assertSucceeds(getDoc(doc(db('child'), path)));
  await assertSucceeds(getDoc(doc(db('sup'), path)));
  await assertSucceeds(getDoc(doc(db('manager'), path)));
  await assertFails(getDoc(doc(db('monitorA'), path)));
  await assertFails(getDoc(doc(db(null), path)));

  await assertFails(setDoc(doc(db('child'), 'groups/' + gid + '/sheetSettings/x'), valid('child')));
  await assertFails(setDoc(doc(db('monitorA'), 'groups/' + gid + '/sheetSettings/x'), valid('monitorA')));
  await assertFails(setDoc(doc(db('manager'), 'groups/' + gid + '/sheetSettings/x'), valid('manager')));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('sup'), extra: 1}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('sup'), version: 2}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('sup'), prayers: []}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('sup'), doneWords: []}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('sup'), sourceText: ''}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('sup'), sourceText: 'ا'.repeat(2001)}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/sheetSettings/x'), {...valid('other')}));

  await assertSucceeds(setDoc(doc(db('sup'), path), {...valid('sup'), sourceText: 'معايير محدثة'}));
  await assertSucceeds(deleteDoc(doc(db('sup'), path)));
  await assertFails(deleteDoc(doc(db('child'), 'groups/' + gid + '/sheetSettings/active')));
  await assertFails(deleteDoc(doc(db('monitorA'), 'groups/' + gid + '/sheetSettings/active')));
  await assertSucceeds(setDoc(doc(db('sup'), path), valid('sup')));
  await assertSucceeds(deleteDoc(doc(db('manager'), path)));
  console.log('sheetSettings rules: supervisor-only writes, children read, monitor denied, shape bounded');
} finally {
  await env.cleanup();
}
