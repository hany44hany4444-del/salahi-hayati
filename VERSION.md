# هوية النسخة اللي بتتراجع (v264) — مراجعة قصيرة على الديف

الأساس v263.

| ملف | SHA-256 |
|---|---|
| `app.html` | abb96b0c81780b67ca9b3fe0a3e45cee9db79079ee6676a123fe85251371b943 |
| `cloud.js` | dd4b8e89576c3a29de421013f6e52007e054b309a0ea93c2069d693a865bd1be |
| `firestore.rules` | 53b7c40aab325060f4425cf0b24088dad3bc86871d9816b1ecc0b60a838bb397 |
| `monitor-replies.js` | 2c84a3eea9790bd88c66d67d3913911bbd403250f812b6742979c04cfd4a8bb4 |
| `workers/sheet-settings/worker.mjs` | 90aab681eae92e35b19e2a04ad95d3342a0b131a7c404dc4cf5e3d415d3dba64 |
| `workers/sheet-settings/monitor-chat.mjs` | 4f5c40132918a8d7dd9f9faf03337d7cf921789a5e2759f3a5b81dc2c57118f2 |
| `workers/sheet-settings/monitor-chat.test.mjs` | fdc1ef794d197d5e94c3188dcdfab59761dc88afee006dd61cab5c314c7f3a55 |
| `workers/sheet-settings/test.mjs` | 972ee1c182e1f364ff6fc7b070b525d7eaccf2c6cd0b65e77c079edf7c1a9006 |
| `version.json` | 5159e86eefd1ed669f62edcb1de02daf7744e0e788328406eda95dc274fbf82b |

الملفات المبنية من `app.html`: `index.html` و`shared.html` و`android-app/www/index.html` = `b440f991…`.

## اللي اتغير في v264
- شريط كتابة زي واتساب في غرفة المراقب وفي شات الطفل/تسجيل الصلاة: خلفية رمادية فاتحة، بيل أبيض مدوّر، زرار دائري أخضر، الإرفاق شمال، ومايك/إرسال بيتبدّل حسب وجود كلام.
- إيموجي بيكر بتابات (إيموجي/استيكرات)، ٨ أقسام، صف «الأحدث» محفوظ على الجهاز، والإيموجي بيتحط مكان المؤشر.
- تصفير خانة الكتابة بعد نجاح الإرسال بس (غرفة المراقب + الشات).
- `app.html` هو الملف الوحيد اللي اتغير في الويب؛ `cloud.js` والقواعد والوركر و`monitor-replies.js` زي v263 بالظبط.

## قاعدة الإفراج
أي «مفيش ملاحظات» تنطبق على الهاشات دي بس. مفيش نشر قبل كده.
