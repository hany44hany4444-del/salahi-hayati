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
FOLLOW_MIN = 45          # بعد الوقت بكام دقيقة نبلّغ المشرف عن اللي ما سجّلش
SCOPE_LINE = ('أنا معاك في متابعة الصلاة بس 🙏 تسجّل صلاة إيه النهاردة؟ '
              'لو عندك سؤال تاني، اسأل المشرف.')
SCOPE_WORDS = ['فتوى', 'حكم', 'حرام', 'حلال', 'يجوز', 'شيخ', 'مفتي', 'الدين']
AR_P = {'fajr': 'الفجر', 'dhuhr': 'الظهر', 'asr': 'العصر', 'maghrib': 'المغرب', 'isha': 'العشاء'}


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


def post(h, path, fields):
    r = requests.post(BASE + path, headers=h, json={'fields': fields}, timeout=25)
    r.raise_for_status()
    return r.json()


def children_of(h, gid):
    out, page = [], ''
    while True:
        url = BASE + '/groups/%s/children?pageSize=300' % gid + (('&pageToken=' + page) if page else '')
        r = requests.get(url, headers=h, timeout=25)
        if r.status_code == 404:
            return out
        r.raise_for_status()
        j = r.json()
        for d in j.get('documents', []):
            f = d.get('fields', {})
            out.append({'id': d['name'].rsplit('/', 1)[-1],
                        'name': (f.get('name', {}) or {}).get('stringValue', '')})
        page = j.get('nextPageToken', '')
        if not page:
            return out


def logged_today(h, gid, day, prayer):
    """اللي سجّلوا الصلاة دي النهاردة — بالمطابقة على childId أو uid"""
    body = {'structuredQuery': {
        'from': [{'collectionId': 'log'}],
        'where': {'compositeFilter': {'op': 'AND', 'filters': [
            {'fieldFilter': {'field': {'fieldPath': 'date'}, 'op': 'EQUAL', 'value': fstr(day)}},
            {'fieldFilter': {'field': {'fieldPath': 'prayer'}, 'op': 'EQUAL', 'value': fstr(prayer)}},
        ]}},
        'limit': 500,
    }}
    r = requests.post(BASE + '/groups/%s:runQuery' % gid, headers=h, json=body, timeout=25)
    if r.status_code == 404:
        return set()
    r.raise_for_status()
    ids = set()
    for row in r.json():
        d = (row or {}).get('document') or {}
        f = d.get('fields') or {}
        for k in ('childId', 'uid'):
            v = (f.get(k, {}) or {}).get('stringValue', '')
            if v:
                ids.add(v)
    return ids


def recent_chat(h, gid, limit=30):
    body = {'structuredQuery': {
        'from': [{'collectionId': 'chat'}],
        'orderBy': [{'field': {'fieldPath': 'ts'}, 'direction': 'DESCENDING'}],
        'limit': limit,
    }}
    r = requests.post(BASE + '/groups/%s:runQuery' % gid, headers=h, json=body, timeout=25)
    if r.status_code == 404:
        return []
    r.raise_for_status()
    out = []
    for row in r.json():
        d = (row or {}).get('document') or {}
        if not d:
            continue
        f = d.get('fields') or {}
        out.append({'id': d['name'].rsplit('/', 1)[-1],
                    'uid': (f.get('uid', {}) or {}).get('stringValue', ''),
                    'role': (f.get('role', {}) or {}).get('stringValue', ''),
                    'bot': (f.get('bot', {}) or {}).get('booleanValue', False),
                    'text': (f.get('text', {}) or {}).get('stringValue', '')})
    return out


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
        # --- متابعة: بعد الوقت بـ٤٥ دقيقة، بلّغ المشرف عن اللي ما سجّلوش ---
        kids = children_of(h, gid)
        for k in due:
            if not kids:
                break
            try:
                hh, mm = int(times[k][:2]), int(times[k][3:5])
                due_at = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
            except Exception:
                continue
            if now < due_at + timedelta(minutes=FOLLOW_MIN):
                continue
            fpath = '/groups/%s/chat/follow_%s_%s' % (gid, k, day)
            if get(h, fpath):
                continue
            done = logged_today(h, gid, day, k)
            missing = [c['name'] or 'طفل' for c in kids
                       if c['id'] not in done]
            if not missing:
                continue
            names = '، '.join(missing[:6]) + (' وغيره' if len(missing) > 6 else '')
            text = ('متابعة صلاة %s: %s لسه ما سجّلوش النهاردة. '
                    'حد يطمن عليهم.' % (AR_P[k], names))
            put(h, fpath, {
                'uid': fstr('app'), 'bot': fbool(True), 'kind': fstr('follow'),
                'prayer': fstr(k), 'day': fstr(day), 'name': fstr('صلاتي حياتي'),
                'text': fstr(text[:200]), 'time': fstr(now.strftime('%H:%M')),
                'ts': fin(int(now.timestamp() * 1000)), 'seen': {'arrayValue': {'values': []}},
            })
            print('follow-up', gid, k, len(missing))

        # --- نطاق المساعد: سؤال برة المتابعة => رد قصير ويرجع للموضوع ---
        try:
            msgs = recent_chat(h, gid)
            for m in msgs:
                if m['bot'] or m['role'] != 'child' or not m['text']:
                    continue
                t = m['text']
                if not ('?' in t or '؟' in t):
                    continue
                if not any(w in t for w in SCOPE_WORDS):
                    continue
                spath = '/groups/%s/chat/scope_%s_%s' % (gid, m['uid'], day)
                if not m['uid'] or get(h, spath):
                    continue
                put(h, spath, {
                    'uid': fstr('app'), 'bot': fbool(True), 'kind': fstr('scope'),
                    'name': fstr('صلاتي حياتي'), 'text': fstr(SCOPE_LINE),
                    'time': fstr(now.strftime('%H:%M')), 'ts': fin(int(now.timestamp() * 1000)),
                    'seen': {'arrayValue': {'values': []}},
                })
                print('scope reply', gid, m['uid'][:6])
        except Exception as e:
            print('scope check skipped:', e)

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
