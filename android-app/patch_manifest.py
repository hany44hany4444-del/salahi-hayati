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
io.open(p,'w',encoding='utf-8').write(s)
print('manifest patched:', 'RECORD_AUDIO' in s, 'RecognitionService' in s)
