// Autofill: فورم حقيقية + autocomplete صح + مفيش أي تخزين لكلمة السر عندنا
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
const cloud = fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');

let pass=0, fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,JSON.stringify(x).slice(0,200))} };

// 1) فورم المالك
ok('owner: real form', /<form id="ownerForm" autocomplete="on"/.test(html));
ok('owner: username semantics', /id="ownerLoginUser" name="username"[^>]*autocomplete="username"/.test(html));
ok('owner: password semantics', /id="ownerLoginPass" name="password"[^>]*autocomplete="current-password"/.test(html));
ok('owner: submit button', /id="doOwnerLogin" type="submit"/.test(html));

// 2) فورم الطالب/المشرف باسم المستخدم
ok('student: real form', /<form id="credForm" autocomplete="on"/.test(html));
ok('student: username semantics', /id="credUser" name="username"[^>]*autocomplete="username"/.test(html));
ok('student: password semantics', /id="credPass" name="password"[^>]*autocomplete="current-password"/.test(html));
ok('student: submit button', /id="doCredLogin" type="submit"/.test(html));

// 3) submit واحد بيوصل للدوال الموجودة
ok('submit delegation exists', /addEventListener\('submit', function\(ev\)\{/.test(html));
ok('submit -> doCredLogin', /f\.id==='credForm'\)\{ ev\.preventDefault\(\); doCredLogin\(\)/.test(html));
ok('submit -> doOwnerLogin', /f\.id==='ownerForm'\)\{ ev\.preventDefault\(\); doOwnerLogin\(\)/.test(html));

// 4) شاشات إنشاء كلمة السر بتعلن new-password (عشان الاقتراح والحفظ يبقوا صح)
ok('create forms use new-password', /id="ownerPass"[^>]*autocomplete="new-password"/.test(html) && /id="crPass"[^>]*autocomplete="new-password"/.test(html));

// 5) مفيش كلمة سر محفوظة عندنا: لا localStorage ولا Firestore
ok('no password in localStorage', !/localStorage\.setItem\([^)]*pass/i.test(html) && !/salah_pass|savedPass|pwStore/i.test(html));
ok('no password field written to firestore', !/password\s*:/.test(cloud));
ok('credential set via firebase auth only', /linkWithCredential\(/.test(cloud) && /signInWithEmailAndPassword\(/.test(cloud));

console.log('\n== autofill: '+pass+' passed, '+fail+' failed ==');
process.exit(fail?1:0);
