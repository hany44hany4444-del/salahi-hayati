import io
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
if 'allowBackup' not in s:
    s = s.replace('<application', '<application android:allowBackup="false" android:fullBackupContent="false"', 1)
io.open(p,'w',encoding='utf-8').write(s)
print('manifest patched:', 'RECORD_AUDIO' in s, 'RecognitionService' in s)
