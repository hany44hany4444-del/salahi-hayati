import io, json, sys
cfg = json.load(open('firebase-config.json')) if len(sys.argv) < 2 else json.loads(sys.argv[1])
s = open('app.html', encoding='utf-8').read()
VER="279"
head = (
 '<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">\n'
 '<meta http-equiv="Pragma" content="no-cache">\n'
 '<meta http-equiv="Expires" content="0">\n'
 '<meta name="app-version" content="' + VER + '">\n'
 '<script>window.APP_VERSION="' + VER + '";</script>\n'
 '<script src="fb-sdk-10.12.2.min.js?v=' + VER + '"></script>\n'
 '<script>window.FIREBASE_CONFIG = ' + json.dumps(cfg) + ';</script>\n'
 '<script src="localdb.js?v=' + VER + '"></script>\n'
 '<script src="sheet-file.js?v=' + VER + '"></script>\n'
 '<script src="sheet-settings.js?v=' + VER + '"></script>\n'
 '<script src="monitor-replies.js?v=' + VER + '"></script>\n' '<script src="html2canvas.min.js?v=' + VER + '"></script>\n'
 '<script src="jspdf.umd.min.js?v=' + VER + '"></script>\n'
 '<script src="cloud.js?v=' + VER + '"></script>\n'
 '<script src="notify.js?v=' + VER + '"></script>\n'
)
# روابط الخدمات الحيّة: بتتحقن قبل cloud.js من ملفات نصية واحدة لكل خدمة.
#   feed-url.txt           → window.ESA_FEED_URL   (خدمة مواقيت الهيئة الرسمية)
#   monitor-endpoint.txt   → window.MONITOR_ROOM_ENDPOINT (Worker غرفة المراقب)
#   sheet-endpoint.txt     → window.SHEET_SETTINGS_ENDPOINT (Worker معايير الشيت)
# من غير الملف، التطبيق بيفضل على وضعه المقفول (ملف مدفون / غرفة مش متاحة).
import os, re
def injected(path, name):
    if not os.path.exists(path):
        return ''
    url = io.open(path, encoding='utf-8').read().strip()
    if not re.fullmatch(r'https://[^\s]+', url) or any(c in url for c in ('"', "'", '<', '>', '\\', '?', '#')) or url.endswith('/'):
        raise SystemExit(path + ' لازم يكون رابط https واحد صحيح: بدون ? أو # أو / في الآخر')
    return '<script>window.' + name + '=' + json.dumps(url) + ';</script>\n'
prefix = (injected('feed-url.txt', 'ESA_FEED_URL') + injected('monitor-endpoint.txt', 'MONITOR_ROOM_ENDPOINT')
          + injected('sheet-endpoint.txt', 'SHEET_SETTINGS_ENDPOINT'))
if prefix:
    head = head.replace('<script src="cloud.js', prefix + '<script src="cloud.js', 1)
import hashlib
app_source = hashlib.sha256(open('app.html','rb').read()).hexdigest()
head = '<meta name="app-source" content="sha256-' + app_source + '">\n' + head
s = s.replace('<script>', head + '<script>', 1)
# اتشال الـupdater القديم (v195): كان بيقارن النسخة كنص وبيعمل location.replace من غير
# ضغطة المستخدم، وكان شغال جنب الفحص الرقمي في app.html. البانر الرقمي هو الوحيد دلوقتي.
# نفس الملف بيتكتب مرتين: shared.html للعرض، وindex.html لأن build_www.py بيقراه
# عشان يبني حزمة الـAPK. قبل كده كان index.html بيفضل قديم والـAPK بيتبني من نسخة قديمة.
open('shared.html','w',encoding='utf-8').write(s)
open('index.html','w',encoding='utf-8').write(s)
open('version.json','w',encoding='utf-8').write('{"v":"%s"}' % VER)
sw = io.open('sw.template.js', encoding='utf-8').read().replace('__VER__', VER)
io.open('sw.js','w',encoding='utf-8').write(sw)
print('shared.html built', len(s), 'version', VER)
