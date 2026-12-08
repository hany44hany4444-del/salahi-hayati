import io, re
p='android/app/src/main/AndroidManifest.xml'
s=io.open(p,encoding='utf-8').read()
if 'RECORD_AUDIO' not in s:
    add=('    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n'
         '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n'
         '    <uses-permission android:name="android.permission.INTERNET" />\n')
    s=s.replace('<application', add+'    <application',1)
if 'RecognitionService' not in s:
    q=('    <queries>\n'
       '        <intent>\n'
       '            <action android:name="android.speech.RecognitionService" />\n'
       '        </intent>\n'
       '        <intent>\n'
       '            <action android:name="android.intent.action.TTS_SERVICE" />\n'
       '        </intent>\n'
       '    </queries>\n')
    s=s.replace('    <application', q+'    <application',1)
if 'POST_NOTIFICATIONS' not in s:
    extra=('    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n'
           '    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />\n'
           '    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />\n'
           '    <uses-permission android:name="android.permission.WAKE_LOCK" />\n')
    s=s.replace('<application', extra+'    <application',1)
# منع أي استرجاع لبيانات التطبيق (localStorage/IndexedDB) بعد إعادة التثبيت
if 'android:allowBackup="false"' not in s:
    if 'android:allowBackup=' in s:
        s = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', s, count=1)
    else:
        s = s.replace('<application', '<application android:allowBackup="false"', 1)
if 'android:fullBackupContent=' not in s:
    s = s.replace('android:allowBackup="false"',
                  'android:allowBackup="false" android:fullBackupContent="false" android:dataExtractionRules="@xml/data_extraction_rules"', 1)
import os
os.makedirs('android/app/src/main/res/xml', exist_ok=True)
io.open('android/app/src/main/res/xml/data_extraction_rules.xml','w',encoding='utf-8').write(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<data-extraction-rules>\n'
    '    <cloud-backup><exclude domain="root" /><exclude domain="database" /><exclude domain="sharedpref" /><exclude domain="file" /><exclude domain="external" /></cloud-backup>\n'
    '    <device-transfer><exclude domain="root" /><exclude domain="database" /><exclude domain="sharedpref" /><exclude domain="file" /><exclude domain="external" /></device-transfer>\n'
    '</data-extraction-rules>\n')
io.open(p,'w',encoding='utf-8').write(s)
print('manifest patched:', 'RECORD_AUDIO' in s, 'RecognitionService' in s, 'allowBackup="false"' in s)
