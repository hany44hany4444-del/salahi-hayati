# -*- coding: utf-8 -*-
"""اختبار منطق بوت الصلاة من غير ما يلمس Firestore الحقيقي.

بيشغّل main() على قاعدة وهمية في الذاكرة ويتأكد إن:
  ١) رسالة الأذان بتتكتب مرة واحدة لكل صلاة في اليوم.
  ٢) المتابعة بتوصل بعد ٤٥ دقيقة، وفيها أسماء اللي ما سجّلوش بس.
  ٣) سؤال برة النطاق بياخد رد قصير مرة واحدة في اليوم.
"""
import base64, importlib.util, io, json, os, sys, types
from datetime import datetime

BASE_PATHS = {}


class Resp:
    def __init__(self, code=200, payload=None):
        self.status_code = code
        self._p = payload if payload is not None else {}

    def json(self):
        return self._p

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError('http %s' % self.status_code)


def make_requests(store, kids, logs, chat):
    m = types.ModuleType('requests')

    def get(url, headers=None, params=None, timeout=None):
        if 'api.aladhan.com' in url:
            return Resp(200, {'data': {'timings': {
                'Fajr': '05:06', 'Sunrise': '06:39', 'Dhuhr': '00:01', 'Asr': '00:02',
                'Maghrib': '00:03', 'Isha': '00:04'}}})
        path = url.split('/documents', 1)[-1]
        if path.startswith('/groups') and '/children' not in path and ('?' in path or path == '/groups'):
            return Resp(200, {'documents': [{'name': 'projects/p/databases/(default)/documents/groups/g1',
                                             'fields': {'name': {'stringValue': 'جروب'}}}]})
        if path.endswith('/children') or '/children?' in path:
            docs = [{'name': 'x/children/%s' % c['id'],
                     'fields': {'name': {'stringValue': c['name']}}} for c in kids]
            return Resp(200, {'documents': docs})
        if path in store:
            return Resp(200, {'name': path, 'fields': store[path]})
        return Resp(404)

    def post(url, headers=None, json=None, timeout=None):
        if ':runQuery' in url:
            body = json['structuredQuery']
            coll = body['from'][0]['collectionId']
            rows = []
            if coll == 'log':
                for r in logs:
                    rows.append({'document': {'name': 'log/%s' % r['childId'], 'fields': {
                        'childId': {'stringValue': r['childId']},
                        'date': {'stringValue': r['date']},
                        'prayer': {'stringValue': r['prayer']}}}})
            else:
                for c in chat:
                    rows.append({'document': {'name': 'chat/%s' % c['id'], 'fields': {
                        'uid': {'stringValue': c['uid']}, 'role': {'stringValue': c['role']},
                        'bot': {'booleanValue': c.get('bot', False)},
                        'text': {'stringValue': c['text']}, 'ts': {'integerValue': '1'}}}})
            return Resp(200, rows)
        path = url.split('/documents', 1)[-1]
        store[path] = (json or {}).get('fields', {})
        return Resp(200, {'name': path})

    def patch(url, headers=None, json=None, timeout=None):
        path = url.split('/documents', 1)[-1]
        store[path] = (json or {}).get('fields', {})
        return Resp(200, {'name': path})

    m.get, m.post, m.patch = get, post, patch
    return m


def load_bot(fake_requests):
    sys.modules['requests'] = fake_requests
    g = types.ModuleType('google')
    oauth = types.ModuleType('google.oauth2')
    sa = types.ModuleType('google.oauth2.service_account')
    tr = types.ModuleType('google.auth.transport')
    trr = types.ModuleType('google.auth.transport.requests')

    class Creds:
        token = 'fake-token'

        def __init__(self, *a, **k):
            pass

        def refresh(self, r):
            pass

    sa.Credentials = types.SimpleNamespace(from_service_account_info=lambda *a, **k: Creds())
    trr.Request = lambda: None
    sys.modules['google'] = g
    sys.modules['google.oauth2'] = oauth
    sys.modules['google.oauth2.service_account'] = sa
    sys.modules['google.auth'] = types.ModuleType('google.auth')
    sys.modules['google.auth.transport'] = tr
    sys.modules['google.auth.transport.requests'] = trr
    spec = importlib.util.spec_from_file_location('prayer_bot', 'tools/prayer_bot.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def run():
    fails = []
    store = {}
    kids = [{'id': 'k1', 'name': 'زياد'}, {'id': 'k2', 'name': 'مالك'}]
    logs = [{'childId': 'k1', 'date': '2026-12-09', 'prayer': 'isha'}]
    chat = [{'id': 'm1', 'uid': 'uid-k2', 'role': 'child', 'text': 'هو الحكم إيه في كذا؟'}]
    fake = make_requests(store, kids, logs, chat)
    bot = load_bot(fake)
    bot.fetch_month = lambda y,m: {'days':{'2026-12-09': {k:v for k,v in zip(bot.PRAYERS,['05:06','11:47','14:37','16:55','18:18'])}}}
    bot.datetime = datetime
    # الوقت بعد العشاء ب ٦٠ دقيقة
    fixed = datetime(2026, 12, 9, 19, 10, tzinfo=bot.CAIRO)
    bot.datetime = type('D', (), {'now': staticmethod(lambda tz=None: fixed),
                                  'strftime': staticmethod(lambda *a: '')})
    os.environ['PRAYER_SA_B64'] = base64.b64encode(json.dumps({'x': 1}).encode()).decode()
    bot.token = lambda: 'fake-token'
    bot.main()

    keys = list(store.keys())
    if not any('adhan_isha_2026-12-09' in k for k in keys):
        fails.append('مفيش رسالة أذان للعشاء')
    if not any('adhan_fajr_2026-12-09' in k for k in keys):
        fails.append('مفيش رسالة أذان للفجر (وقته عدّى)')
    follow = [k for k in keys if 'follow_isha_2026-12-09' in k]
    if not follow:
        fails.append('مفيش متابعة للعشاء')
    else:
        t = store[follow[0]]['text']['stringValue']
        if 'مالك' not in t:
            fails.append('المتابعة مش فيها اسم اللي ما سجّلش')
        if 'زياد' in t:
            fails.append('المتابعة فيها اسم طفل سجّل بالفعل')
    if not any('scope_' in k for k in keys):
        fails.append('مفيش رد على سؤال برة النطاق')
    # تشغيل تاني: مفيش تكرار
    n1 = len(store)
    bot.main()
    if len(store) != n1:
        fails.append('البوت كرر رسائل في التشغيل التاني')

    print('FAILS:', fails if fails else 'none')
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(run())
