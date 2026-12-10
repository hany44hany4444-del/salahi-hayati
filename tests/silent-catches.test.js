// مفيش catch فاضية جديدة من غير قرار: كل catch فاضية لازم تكون مسجّلة في tests/silent-catches.allow
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'app.html'), 'utf8').split('\n');
const allow = new Set(fs.readFileSync(path.join(__dirname, 'silent-catches.allow'), 'utf8').split('\n').filter(Boolean));
const hits = [];
src.forEach(function(ln, i){
  if (/\.catch\(function\(\)\{\s*\}\)/.test(ln)) hits.push({ n: i + 1, key: ln.trim().slice(0, 70) });
});
let pass = 0, fail = 0;
const seen = new Set();
hits.forEach(function(h){
  seen.add(h.key);
  if (allow.has(h.key)) pass++;
  else { fail++; console.log('FAIL catch فاضية جديدة في السطر ' + h.n + ': ' + h.key); }
});
allow.forEach(function(k){ if (!seen.has(k)) { fail++; console.log('FAIL مدخل قديم مش موجود في الكود: ' + k); } });
console.log('\n== silent catches: ' + pass + ' allowed, ' + fail + ' problems ==');
process.exit(fail ? 1 : 0);
