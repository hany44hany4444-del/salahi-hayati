import io, json, os, shutil
s = io.open('index.html', encoding='utf-8').read()
# الـupdater القديم اتشال من البناء؛ لو العلامات موجودة (نسخة قديمة) بنشيلها
if '<!--UPDATER-START-->' in s and '<!--UPDATER-END-->' in s:
    a = s.index('<!--UPDATER-START-->'); b = s.index('<!--UPDATER-END-->') + len('<!--UPDATER-END-->')
    s = s[:a] + '<!-- التحديث جوه التطبيق بيتعمل بالحزمة المحلية، مش بريلود من الموقع -->' + s[b:]
# نسخة أوفلاين: مفيش اعتماد على أي ملف من النت غير Firebase نفسه
io.open('android-app/www/index.html', 'w', encoding='utf-8').write(s)
for f in ['cloud.js','localdb.js','notify.js','fb-sdk-10.12.2.min.js','icon-192.png','icon-512.png','icon-maskable-512.png','manifest.json']:
    if os.path.exists(f):
        shutil.copy(f, os.path.join('android-app/www', f))
print('www built:', sorted(os.listdir('android-app/www')))
