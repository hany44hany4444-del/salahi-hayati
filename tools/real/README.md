# تجهيز النسخة الحقيقية — دليل التشغيل

كل حاجة هنا مجانية: Cloudflare Workers Free + Firebase Spark. مفيش بطاقة، مفيش باقة مدفوعة،
مفيش Firebase Functions ولا Blaze. اللي بيتشغل على جهازي وقت التجهيز بس هو سكربتات Node محلية.

## اللي محتاجينه من هاني (٤ بنود)

1. تأكيد إن مشروع Firebase `salahi-hayati-321e7` هو مشروعه وعلى Spark (بدون كارت)، وإن
   تسجيل الدخول المجهول (Anonymous) مفعّل جانب Email/Password.
2. مفتاح حساب خدمة (Admin SDK) للمشروع — يتسجل من لينك الخزنة، مش في الشات.
3. حساب Cloudflare مجاني + موافقة دخول واحدة عشان نشر الـWorkers.
4. إيميل لحساب المراقب (مستخدم جديد). الباسورد بيتولّد محليًا وبيتسجل في الخزنة.

مفيش أي حاجة تانية. القواعد والفهارس وحساب المراقب والكتالوج كلهم أنا بعملهم بالمفتاح.

## الترتيب بالظبط

### ١) قراءة الحالة قبل أي كتابة
```bash
GOOGLE_APPLICATION_CREDENTIALS=~/salahi-admin.json node tools/real/setup.mjs check --project salahi-hayati-321e7
```
بيطلّع: إصدار القواعد الحالي، حالة كل فهرس مطلوب (READY/CREATING/MISSING)، وحساب المراقب لو موجود.
قراءة فقط، مفيش أي كتابة.

### ٢) القواعد + الفهارس + حساب المراقب
```bash
GOOGLE_APPLICATION_CREDENTIALS=~/salahi-admin.json node tools/real/setup.mjs apply \
  --project salahi-hayati-321e7 \
  --monitor-email '<إيميل المراقب>' \
  --password-out /tmp/monitor-pass.txt
```
بيعمل بالترتيب: يرفع `firestore.rules` كـruleset جديد ويحوّل عليه release `cloud.firestore`،
ينشئ الفهارس الناقصة بس (additive، مش بيمسح أي فهرس موجود)، يستنى لحد ما كلها READY،
ينشئ حساب المراقب لو مش موجود، يكتب `members/<uid>` بدور `monitor` و`monitorSettings/active`
بصلاحيات مقفولة (`kids:false, supervisors:false`)، ويملأ `monitorRoomCatalog` بأسماء المجموعات.
بعد كده بيأكد إن استعلامات الاكتشاف الاتنين شغالين على المشروع الحقيقي.

مهم: السكربت idempotent — تشغيله تاني مش بيكرر ولا بيقفل صلاحية مدير مفعّلها.

### ٣) خدمة مواقيت الصلاة (Worker مجاني، بدون أسرار)
```bash
cd workers/prayer-feed && npx wrangler deploy
```
بعد النشر: `curl 'https://<worker>/esa-prayer-times.json?month=2026-12'` لازم يرجّع 31 يوم للقاهرة
و`source` = صفحة الهيئة. لو رجّع 502 يبقى الموقع الرسمي مش متاح من شبكة Cloudflare، وساعتها
التطبيق بيقول «المواقيت مش متاحة» ومش بيخمّن.

### ٤) توجيه التطبيق على الخدمتين الحيّتين
```bash
printf '%s' 'https://<feed-worker>/esa-prayer-times.json' > feed-url.txt
printf '%s' 'https://<room-worker>' > monitor-endpoint.txt
python3 build_shared.py && python3 build_www.py   # الترتيب مهم: الأول بيبني index.html اللي التاني بيقراه
```
`build_shared.py` بيحقن `window.ESA_FEED_URL` و`window.MONITOR_ROOM_ENDPOINT` قبل `cloud.js`،
و`build_www.py` بينسخ الحزمة في `android-app/www`. من غير الملفين، التطبيق بيرجع للملف المدفون
(بيهرم بعد ٣٦ ساعة) وغرفة المراقب تفضل مقفولة.

### ٥) غرفة المراقب (Worker بالأسرار)
```bash
cd workers/monitor-room
npx wrangler deploy                       # بينشر بـENABLE_MONITOR_ROOM=false
openssl rand -hex 32 | npx wrangler secret put MONITOR_CURSOR_KEY
npx wrangler secret put FIRESTORE_SA_JSON < scoped-sa.json
curl -s -X POST 'https://<worker>/monitorRoomText' -d '{}'   # لازم يرجّع 503 (مقفول)
```
بعد الفحص والمراجعة بس: `ENABLE_MONITOR_ROOM = "true"` و`FREE_PLAN_VERIFIED = "true"` في
`wrangler.toml` ثم `npx wrangler deploy`.

## اللي اتأكد منه فعلًا هنا (محليًا)

- `bash tools/real/smoke.sh` — كل الفحوص في أمر واحد، والنتيجة الحالية ALL GREEN.
- `node workers/prayer-feed/test.mjs` — ٤٩ تأكيد: تحويل الوقت، نموذج الشهر الرسمي، جدول ٣١ يوم،
  الرجوع لصفحة اليوم عند نقص الشهر، الفشل الصريح عند غياب اليوم، الكاش، وكل ردود الـHTTP.
- تطابق كامل بين محلّل الـWorker ومحلّل بايثون الرسمي على نفس صفحة الهيئة المحفوظة (٣١ يوم متطابقة).
- `node tools/real/test-setup.mjs` — ٣٣ تأكيد على تجهيز القواعد/الفهارس/المراقب بشبكة محاكاة.
- نداء حقيقي لصفحة الهيئة الشهرية (ديسمبر ٢٠٢٦) رجّع ٣١ يوم للقاهرة.

## اللي لسه مش متأكد منه

- سكربت التجهيز ما اشتغلش على واجهات جوجل الحقيقية — اتختبر على شبكة محاكاة بس. أول تشغيل
  حقيقي هو اللي بيأكد صلاحيات حساب الخدمة.
- مواقيت يناير ٢٠٢٧: صفحة الهيئة الشهرية مفيهاش اختيار سنة، فلو لسه منشرتش ٢٠٢٧ الخدمة بترجع
  فشل صريح (ومفيش تخمين). لازم فحص عند ١ يناير.
- الـWorker مش منشور، ولا فيه أي سر متحط، ولا قاعدة مرفوعة على المشروع الحقيقي.

## الحالة المنشورة فعليًا (١٤ ديسمبر ٢٠٢٦)

| المورد | الاسم / القيمة |
| --- | --- |
| مشروع Firebase | `salahi-hayati-321e7` (Spark) |
| قواعد Firestore | ruleset `53f7050f-1356-4531-8a8d-8fbf6bbc3d56` (الرجوع: `961a7cde-0a2f-4e4d-80a1-3aa7da5879a0`) |
| نسخة القواعد القديمة | `/downloads/salahi-rules-backup-2026-12-14.rules` + `.json` |
| فهارس `discoverAt` | collection-group ASC+DESC لـ`chat` و`supchat` — كلها READY |
| حساب المراقب | `hany44hany4444+monitor@gmail.com` / uid `iNAKiUINbedafikFlW9fOsm0EQ02` |
| إعداد المراقب | `monitorSettings/active` بصلاحيات مقفولة، و`monitorRoomCatalog` لـ٣ مجموعات |
| Worker المواقيت | `salahi-prayer-feed` — https://salahi-prayer-feed.hany44hany4444.workers.dev |
| Worker الغرفة | `salahi-monitor-room` — https://salahi-monitor-room.hany44hany4444.workers.dev (Cron `* * * * *`، مفعّل) |
| أسرار الغرفة | `MONITOR_CURSOR_KEY` (٦٤ hex) و`FIRESTORE_SA_JSON` (حساب خدمة `salahi-monitor` بصلاحية `roles/datastore.user`) |
| توكن Cloudflare | «Salahi Workers Deploy (agent)» — ينتهي ١٤ مارس ٢٠٢٧ |

| إعلان المشرف | `groups/{gid}/announcements/current` — المشرف بس بيكتب، والطفل بيشوفه كشريط |
| قوالب المراقب | `monitor-replies.js` — أربع حالات، محلي بالكامل، بدون أي موديل |

اللي لسه: تجربة الـAPK على جهاز حقيقي (مفيش جهاز/محاكي هنا)، ونسخة موقّعة بمفتاح الإصدار
(محتاجة GitHub Actions أو مفتاح الإصدار).
