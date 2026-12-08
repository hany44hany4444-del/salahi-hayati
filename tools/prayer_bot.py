"""بوت رسايل أوقات الصلاة — بيشتغل من GitHub Actions كل شوية.

بيقرا مواقيت الصلاة من نفس الـAPI اللي التطبيق بيستخدمه (aladhan, Cairo, method=5)،
وبيبعت في غرفة كل جروب الرسالة المستحقة النهارده اللي لسه مش موجودة.

المعرّف ثابت: adhan_<prayer>_<YYYY-MM-DD> — فمستحيل تتكرر.

الأسرار المطلوبة (GitHub Actions secrets):
  PRAYER_SA_B64  = service account JSON بترميز base64 (صلاحيات Firestore)
"""
import base64
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

PROJECT = 'salahi-hayati-321e7'
PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']
AR = {'fajr': 'الفجر', 'dhuhr': 'الظهر', 'asr': 'العصر', 'maghrib': 'المغرب', 'isha': 'العشاء'}
BASE = 'https://firestore.googleapis.com/v1/projects/%s/databases/(default)/documents' % PROJECT
CAIRO = timezone(timedelta(hours=2))


def token():
    raw = os.environ.get('PRAYER_SA_B64', '').strip()
    if not raw:
        sys.exit('PRAYER_SA_B64 is empty')
    info = json.loads(base64.b64decode(raw).decode('utf-8'))
    creds = service_account.Credentials.from_service_account_info(
        info, scopes=['https://www.googleapis.com/auth/datastore'])
    creds.refresh(Request())
    return creds.token


def prayer_times():
    try:
        r = requests.get('https://api.aladhan.com/v1/timingsByCity',
                         params={'city': 'Cairo', 'country': 'Egypt', 'method': 5}, timeout=20)
        t = r.json()['data']['timings']
        return {k: t[k.capitalize()][:5] for k in PRAYERS}
    except Exception as e:  # لو الـAPI وقع، منعملش حاجة النهارده
        print('prayer times failed:', e)
        return None


def fstr(v):
    return {'stringValue': str(v)}


def fin(v):
    return {'integerValue': str(int(v))}


def fbool(v):
    return {'booleanValue': bool(v)}


def tpl_list(tpl, k):
    v = (tpl or {}).get(k)
    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]
    if isinstance(v, str) and v.strip():
        return [v.strip()]
    return []


def get(h, path):
    r = requests.get(BASE + path, headers=h, timeout=25)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()


def put(h, path, fields):
    r = requests.patch(BASE + path, headers=h, json={'fields': fields}, timeout=25)
    r.raise_for_status()
    return r.json()


def main():
    now = datetime.now(CAIRO)
    day = now.strftime('%Y-%m-%d')
    hm = now.strftime('%H:%M')
    times = prayer_times()
    if not times:
        return
    due = [k for k in PRAYERS if times[k] <= hm]
    if not due:
        print('nothing due yet at', hm, times)
        return

    tok = token()
    h = {'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'}

    groups = []
    page = ''
    while True:
        url = BASE + '/groups?pageSize=100' + (('&pageToken=' + page) if page else '')
        r = requests.get(url, headers=h, timeout=25)
        r.raise_for_status()
        j = r.json()
        groups += j.get('documents', [])
        page = j.get('nextPageToken', '')
        if not page:
            break

    posted = 0
    for g in groups:
        gid = g['name'].rsplit('/', 1)[-1]
        fields = g.get('fields', {})
        tpl = {}
        if 'templates' in fields:
            mp = fields['templates'].get('mapValue', {}).get('fields', {})
            for k, v in mp.items():
                if 'arrayValue' in v:
                    tpl[k] = [x.get('stringValue', '') for x in v['arrayValue'].get('values', [])]
                elif 'stringValue' in v:
                    tpl[k] = v['stringValue']
        for k in due:
            path = '/groups/%s/chat/adhan_%s_%s' % (gid, k, day)
            if get(h, path):
                continue
            lst = tpl_list(tpl, k)
            day_num = int(day.replace('-', ''))
            text = (lst[day_num % len(lst)] if lst else '') or ('حان وقت صلاة ' + AR[k] + ' - صلّي وسجّل')
            put(h, path, {
                'uid': fstr('app'), 'bot': fbool(True), 'kind': fstr('adhan'),
                'prayer': fstr(k), 'day': fstr(day), 'name': fstr('صلاتي حياتي'),
                'text': fstr(text[:200]), 'time': fstr(times[k]), 'ts': fin(int(now.timestamp() * 1000)),
                'seen': {'arrayValue': {'values': []}},
            })
            posted += 1
            print('posted', gid, k, text[:40])
    print('done. groups=%d posted=%d' % (len(groups), posted))


if __name__ == '__main__':
    main()
