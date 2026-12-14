// إعلان المشرف: المشرف بس بيكتبه، الأطفال والمشرف والمدير بيقروه، والطفل مايعدّلش.
// يحتاج محاكي Firestore على 127.0.0.1:8192.
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc, setDoc, getDoc, updateDoc, deleteDoc, serverTimestamp} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
const env = await initializeTestEnvironment({projectId: 'demo-salahi-announce', firestore: {host: '127.0.0.1', port: 8192, rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')}});
const gid = 'g1';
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
  const path = 'groups/' + gid + '/announcements/current';
  const payload = (uid) => ({text: 'غداً التدريب الساعة ٦ بدل ٧', by: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), active: true});

  await assertSucceeds(setDoc(doc(db('sup'), path), payload('sup')));
  await assertSucceeds(getDoc(doc(db('child'), path)));
  await assertSucceeds(getDoc(doc(db('sup'), path)));
  await assertSucceeds(getDoc(doc(db('manager'), path)));
  await assertFails(getDoc(doc(db('monitorA'), path)));
  await assertFails(getDoc(doc(db(null), path)));

  await assertFails(setDoc(doc(db('child'), 'groups/' + gid + '/announcements/x'), payload('child')));
  await assertFails(setDoc(doc(db('monitorA'), 'groups/' + gid + '/announcements/x'), payload('monitorA')));
  await assertFails(setDoc(doc(db('manager'), 'groups/' + gid + '/announcements/x'), payload('manager')));
  await assertFails(setDoc(doc(db(null), 'groups/' + gid + '/announcements/x'), payload('x')));

  await assertSucceeds(updateDoc(doc(db('sup'), path), {text: 'التدريب اتأجل لبكرة', updatedAt: serverTimestamp()}));
  await assertFails(updateDoc(doc(db('sup'), path), {by: 'child'}));
  await assertFails(updateDoc(doc(db('child'), path), {text: 'تعديل طفل'}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/announcements/big'), {...payload('sup'), text: 'ا'.repeat(501)}));
  await assertFails(setDoc(doc(db('sup'), 'groups/' + gid + '/announcements/bad'), {...payload('sup'), extra: 1}));

  await assertSucceeds(deleteDoc(doc(db('sup'), path)));
  await assertFails(deleteDoc(doc(db('child'), path)));
  console.log('announcement rules: supervisor-only writes, children read, monitor denied, no extra fields');
} finally {
  await env.cleanup();
}
