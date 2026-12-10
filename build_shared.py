import io, json, sys
cfg = json.load(open('firebase-config.json')) if len(sys.argv) < 2 else json.loads(sys.argv[1])
s = open('app.html', encoding='utf-8').read()
VER="245"
head = (
 '<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">\n'
 '<meta http-equiv="Pragma" content="no-cache">\n'
 '<meta http-equiv="Expires" content="0">\n'
 '<meta name="app-version" content="' + VER + '">\n'
 '<script>window.APP_VERSION="' + VER + '";</script>\n'
 '<script src="fb-sdk-10.12.2.min.js?v=' + VER + '"></script>\n'
 '<script>window.FIREBASE_CONFIG = ' + json.dumps(cfg) + ';</script>\n'
 '<script src="localdb.js?v=' + VER + '"></script>\n'
 '<script src="cloud.js?v=' + VER + '"></script>\n'
 '<script src="notify.js?v=' + VER + '"></script>\n'
)
s = s.replace('<script>', head + '<script>', 1)
# اتشال الـupdater القديم (v195): كان بيقارن النسخة كنص وبيعمل location.replace من غير
# ضغطة المستخدم، وكان شغال جنب الفحص الرقمي في app.html. البانر الرقمي هو الوحيد دلوقتي.
open('shared.html','w',encoding='utf-8').write(s)
open('version.json','w',encoding='utf-8').write('{"v":"%s"}' % VER)
sw = io.open('sw.template.js', encoding='utf-8').read().replace('__VER__', VER)
io.open('sw.js','w',encoding='utf-8').write(sw)
print('shared.html built', len(s), 'version', VER)
