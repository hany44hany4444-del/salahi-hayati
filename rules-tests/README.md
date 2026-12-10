# اختبار قواعد السجل (البند ١١) — ٨ حالات على محاكي Firestore

`log.rules` = نسخة القواعد الحالية مع بلوك `/log` المشدّد (الطفل سطره هو بس، النهاردة، مفيش حذف؛
المشرف قراءة بس؛ المدير/المالك أي صف). **مش منشورة** — لسه على `firestore.rules` القديمة.

## تشغيل
```bash
npm i firebase-tools @firebase/rules-unit-testing firebase
firebase emulators:exec --only firestore --project demo-salahi --config firebase.json "node rules-tests/log.test.mjs"
```
(محتاج Java 21+؛ في البيئة دي استخدمت Temurin JRE 21.)

## النشر بعد ما توافق
```bash
cp rules-tests/log.rules firestore.rules && firebase deploy --only firestore:rules --project <projectId>
```
محتاج توكن نشر Firebase (`firebase login:ci`) — مش موجود في البيئة، عشان كده القواعد ما اتنشرتش.
