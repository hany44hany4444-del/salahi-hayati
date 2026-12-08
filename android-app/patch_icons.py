import os, glob, io, re, shutil

RES = 'android/app/src/main/res'
SRC = 'res'
COLOR = '#0D4F3C'

for d in sorted(os.listdir(SRC)):
    dst = os.path.join(RES, d)
    os.makedirs(dst, exist_ok=True)
    for f in sorted(os.listdir(os.path.join(SRC, d))):
        shutil.copyfile(os.path.join(SRC, d, f), os.path.join(dst, f))
        print('copied', d + '/' + f)

anydpi = os.path.join(RES, 'mipmap-anydpi-v26')
os.makedirs(anydpi, exist_ok=True)
xml = ('<?xml version="1.0" encoding="utf-8"?>\n'
       '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
       '    <background android:drawable="@color/ic_launcher_background"/>\n'
       '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
       '</adaptive-icon>\n')
for name in ('ic_launcher.xml', 'ic_launcher_round.xml'):
    io.open(os.path.join(anydpi, name), 'w', encoding='utf-8').write(xml)
    print('wrote', name)

patched = False
for p in glob.glob(os.path.join(RES, 'values', '*.xml')):
    t = io.open(p, encoding='utf-8').read()
    if 'name="ic_launcher_background"' in t:
        t2 = re.sub(r'(<color name="ic_launcher_background">)[^<]*(</color>)',
                    r'\g<1>' + COLOR + r'\g<2>', t)
        io.open(p, 'w', encoding='utf-8').write(t2)
        patched = True
        print('patched background color in', p)
if not patched:
    vals = os.path.join(RES, 'values')
    os.makedirs(vals, exist_ok=True)
    io.open(os.path.join(vals, 'ic_launcher_background.xml'), 'w', encoding='utf-8').write(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        '    <color name="ic_launcher_background">' + COLOR + '</color>\n</resources>\n')
    print('wrote values/ic_launcher_background.xml')
