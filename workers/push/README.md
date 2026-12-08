# إشعارات «صلاتي حياتي» — Worker

بيشتغل على Cloudflare Workers (الخطة المجانية) ومحتاج **مفتاح service account** من مشروع Firebase
`salahi-hayati-321e7` — نفس المفتاح بيستخدم لقراءة Firestore (بصلاحية أدمن) ولإرسال FCM.

## اللي ناقص قبل التشغيل
1. **Firebase Console → Project settings → Service accounts → Generate new private key** → ينزل JSON.
   منه بناخد `client_email` و`private_key`.
2. نشر الـWorker:
   ```
   cd workers/push
   npx wrangler login                 # مرة واحدة
   npx wrangler secret put FCM_SA_EMAIL
   npx wrangler secret put FCM_SA_KEY      # الصق private_key كامل
   npx wrangler secret put REGISTER_SECRET # كلمة سر عشوائية طويلة
   npx wrangler deploy
   ```
3. في التطبيق: بعد ما الجهاز ياخد توكن FCM، يبعت `POST /device` بالتوكن والـuid والجروبات،
   و`DELETE /device?uid=` عند الخروج.

## قواعد الخصوصية المطبّقة في الكود
- نص الإشعار **عام دايمًا**: «صلاتي حياتي» / «عندك رسايل جديدة». مفيش اسم طفل ولا حالة صلاة ولا نص رسالة.
- التجميع (جروب + صلاة) والعدد بيتبعتوا في `data` بس، والتطبيق هو اللي يعرضهم.
- `collapse_key` و`tag` لكل (جروب، صلاة) → إشعار واحد مجمّع مش إشعار لكل رسالة.
- التوكنات بتتقري من `devices` بشرط `groupIds` — عضو اتشال من جروب مش هيوصله إشعاره،
  ولازم كمان يتشال توكنه من `devices` لما حسابه يتوقف.

## لسه محتاج اختبار
- تشغيل حقيقي على جهاز (توكن FCM + إشعار فعلي).
- التأكد إن عضو مشي من جروب مابيوصلوش إشعار (بعد حذف التوكن).
