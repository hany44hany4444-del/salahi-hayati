# بروكسي الذكاء الاصطناعي — «صلاتي حياتي»

الهدف: مفتاح Groq مايبقاش في Firestore ولا يوصل لجهاز أي طالب. التطبيق بينادي الـWorker،
والـWorker بيحط المفتاح من سرّ عنده ويكلم Groq.

## خطوات التشغيل (مرة واحدة، مجاني على خطة Cloudflare)
1. حساب Cloudflare (مجاني) → `npx wrangler login`.
2. من جوّه المجلد:
   ```
   cd workers/ai
   npx wrangler secret put GROQ_KEY     # مفتاح Groq الجديد
   npx wrangler secret put APP_TOKEN    # كلمة سر طويلة عشوائية (هتتحط في التطبيق)
   npx wrangler deploy
   ```
3. بعد النشر هيطلع رابط شكله `https://salahi-ai.<account>.workers.dev`.
   الرابط + `APP_TOKEN` بيتحطوا في `cloud.js`:
   ```js
   var AI_PROXY = 'https://salahi-ai.<account>.workers.dev';
   var AI_PROXY_TOKEN = '...';
   ```
   (الرابط والتوكن مش أسرار خطيرة: التوكن بيمنع أي حد يلاقي الرابط من استخدامه،
   والحد الأقصى للطلبات في الدقيقة محدود في الـWorker.)
4. بعد ما يتأكد إن الصوت شغال، بيتشال مفتاح Groq من `config/transcribe` في Firestore
   (أو يتساب مكتوب ومتقفول قرايته على الإدارة — التطبيق مش محتاجه خلاص).

## ملاحظات
- `/asr` بياخد `{audio, mime}` base64 وبيرجّع `{text}`.
- `/chat` بياخد `{sys, user, maxTok}` وبيرجّع `{text}` فيه JSON كنص.
- حد الصوت ٤ ميجا، و٣٠ طلب في الدقيقة لكل IP.
