// مفيش تحديث/ريلود من غير ضغطة المستخدم: ممنوع location.replace أو reload تلقائي في الملفات المبنية
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const files = ['shared.html', 'index.html', 'android-app/www/index.html'];
let fail = 0;
files.forEach(function(f){
  const p = path.join(root, f);
  if (!fs.existsSync(p)) { console.log('SKIP مش موجود: ' + f); return }
  const s = fs.readFileSync(p, 'utf8');
  if (s.indexOf('location.replace') > -1) { fail++; console.log('FAIL location.replace في ' + f) }
  const auto = /location\.reload\(\)/.test(s) ? (s.match(/location\.reload\(\)/g) || []).length : 0;
  if (auto) { console.log('INFO location.reload موجود ' + auto + ' مرة في ' + f + ' (لازم يكون جوه معالج ضغط أو service worker)') }
});
console.log('\n== no auto reload: ' + (fail ? fail + ' مشكلة' : 'نضيف') + ' ==');
process.exit(fail ? 1 : 0);
