import io
p='android/app/src/main/AndroidManifest.xml'
s=io.open(p,encoding='utf-8').read()
if 'RECORD_AUDIO' not in s:
    add=('    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n'
         '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n'
         '    <uses-permission android:name="android.permission.INTERNET" />\n')
    s=s.replace('<application', add+'    <application',1)
io.open(p,'w',encoding='utf-8').write(s)
print('manifest patched:', 'RECORD_AUDIO' in s)
