# -*- coding: utf-8 -*-
"""يخلي بناء الأندرويد Release موقّع بمفتاحنا الثابت (مش debug). آمن يتشغل أكتر من مرة."""
import glob, io, re, sys

paths = glob.glob('android/app/build.gradle*')
if not paths:
    sys.exit('build.gradle not found')
p = paths[0]
src = io.open(p, encoding='utf-8').read()
kts = p.endswith('.kts')

if 'signingConfigs' not in src:
    m = re.search(r'\n\s*android\s*\{', src)
    if not m:
        sys.exit('android { block not found')
    if kts:
        signing = '''
    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("SALAHI_KS") ?: "salahi-release.jks")
            storePassword = System.getenv("SALAHI_KS_PASS") ?: ""
            keyAlias = "salahi"
            keyPassword = System.getenv("SALAHI_KEY_PASS") ?: ""
        }
    }
'''
    else:
        signing = '''
    signingConfigs {
        release {
            storeFile file(System.getenv("SALAHI_KS") ?: "salahi-release.jks")
            storePassword System.getenv("SALAHI_KS_PASS") ?: ""
            keyAlias "salahi"
            keyPassword System.getenv("SALAHI_KEY_PASS") ?: ""
        }
    }
'''
    src = src[:m.end()] + signing + src[m.end():]

if 'signingConfig signingConfigs.release' not in src and 'signingConfig = signingConfigs' not in src:
    m = re.search(r'buildTypes\s*\{', src)
    if not m:
        sys.exit('buildTypes not found')
    rel = re.search(r'release\s*\{', src[m.end():])
    if not rel:
        sys.exit('release buildType not found')
    at = m.end() + rel.end()
    inject = '\n            signingConfig = signingConfigs.getByName("release")\n            isDebuggable = false' if kts \
        else '\n            signingConfig signingConfigs.release\n            debuggable false'
    src = src[:at] + inject + src[at:]

# minify مقفول، ومن غير تكرار
if kts:
    src = re.sub(r'(?m)^([ \t]*)isMinifyEnabled[ \t]*=[ \t]*\w+[ \t]*$', r'\1isMinifyEnabled = false', src, count=1)
else:
    src = re.sub(r'(?m)^([ \t]*)minifyEnabled[ \t]+\w+[ \t]*$', r'\1minifyEnabled false', src, count=1)

# versionCode = رقم النسخة (بيزيد مع كل بناء) — التحديث فوق القديم بنفس التوقيع بيحافظ على البيانات
import json, os
try:
    vc = int(json.load(io.open(os.path.join('..', 'version.json'), encoding='utf-8'))['v'])
except Exception:
    vc = 0
if vc > 0:
    src, n1 = re.subn(r'versionCode(\s*=)?\s+\d+', lambda m: 'versionCode' + (m.group(1) or '') + ' ' + str(vc), src, count=1)
    src, n2 = re.subn(r'versionName(\s*=)?\s+"[^"]*"', lambda m: 'versionName' + (m.group(1) or '') + ' "' + str(vc) + '"', src, count=1)
    print('versionCode set to', vc, 'replaced', n1, n2)
    if n1 == 0:
        print('WARNING: versionCode line not found, left unchanged')
io.open(p, 'w', encoding='utf-8').write(src)
print('patched', p)
i = src.find('buildTypes')
print(src[max(0, i-700):i+420])
