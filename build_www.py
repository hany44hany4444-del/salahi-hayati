import io, json, os, shutil, hashlib, re, sys
s = io.open('index.html', encoding='utf-8').read()
# لازم index.html يكون مبني من نفس app.html الحالي، وإلا الـAPK هيطلع من كود قديم
app_hash = hashlib.sha256(open('app.html','rb').read()).hexdigest()
m = re.search(r'<meta name="app-source" content="sha256-([0-9a-f]{64})">', s)
if not m:
    raise SystemExit('index.html مفيهوش بصمة app-source — شغّل build_shared.py الأول')
if m.group(1) != app_hash:
    raise SystemExit('index.html مبني من نسخة قديمة من app.html — شغّل build_shared.py الأول')
# الـupdater القديم اتشال من البناء؛ لو العلامات موجودة (نسخة قديمة) بنشيلها
if '<!--UPDATER-START-->' in s and '<!--UPDATER-END-->' in s:
    a = s.index('<!--UPDATER-START-->'); b = s.index('<!--UPDATER-END-->') + len('<!--UPDATER-END-->')
    s = s[:a] + '<!-- التحديث جوه التطبيق بيتعمل بالحزمة المحلية، مش بريلود من الموقع -->' + s[b:]
# نسخة أوفلاين: مفيش اعتماد على أي ملف من النت غير Firebase نفسه
io.open('android-app/www/index.html', 'w', encoding='utf-8').write(s)
for f in ['cloud.js','localdb.js','notify.js','monitor-replies.js','sheet-settings.js','sheet-file.js','fb-sdk-10.12.2.min.js','html2canvas.min.js','jspdf.umd.min.js','icon-192.png','icon-512.png','icon-maskable-512.png','manifest.json']:
    if os.path.exists(f):
        shutil.copy(f, os.path.join('android-app/www', f))
print('www built:', sorted(os.listdir('android-app/www')))
