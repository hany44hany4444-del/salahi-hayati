"""Read-only Egyptian Survey Authority adapter. No credentials or app writes."""
import argparse
from calendar import monthrange
from datetime import date, datetime, timezone
from html.parser import HTMLParser
import json
import re
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPCookieProcessor
from zoneinfo import ZoneInfo

DAILY = 'https://www.esa.gov.eg/praytimes.aspx'
MONTHLY = 'https://www.esa.gov.eg/monthlymwaket.aspx'
ZONE = ZoneInfo('Africa/Cairo')
KEYS = ('fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha')
HEADER = ['المدينة', 'التاريخ الميلادي', 'التاريخ الهجري', 'فجر', 'شروق', 'ظهر', 'عصر', 'مغرب', 'عشاء']
DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
CITY_KEY = 'ctl00$placeholder1$DropDownList1'
MONTH_KEY = 'ctl00$placeholder1$DropDownList2'

class Grid(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.tables = 0
        self.rows = []
        self.cell = None
        self.form = False
        self.hidden = {}
        self.values = set()
        self.select = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'form' and a.get('id') == 'ctl00': self.form = True
        if self.form and tag == 'input' and a.get('type') == 'hidden' and a.get('name') in {'__VIEWSTATE','__VIEWSTATEGENERATOR','__EVENTVALIDATION'}:
            self.hidden[a['name']] = a.get('value','')
        if self.form and tag == 'select': self.select = a.get('name')
        if self.form and self.select == CITY_KEY and tag == 'option': self.values.add(a.get('value',''))
        if tag == 'table':
            if a.get('id') == 'placeholder1_GridView1': self.depth = 1; self.tables += 1
            elif self.depth: self.depth += 1
        if self.depth == 1 and tag == 'tr': self.rows.append([])
        if self.depth == 1 and tag in ('td','th') and self.rows: self.cell = []

    def handle_endtag(self, tag):
        if tag == 'select': self.select = None
        if tag == 'form': self.form = False
        if self.depth == 1 and tag in ('td','th') and self.cell is not None:
            self.rows[-1].append(' '.join(''.join(self.cell).split())); self.cell = None
        if tag == 'table' and self.depth: self.depth -= 1

    def handle_data(self, data):
        if self.cell is not None: self.cell.append(data)

def parsed(html):
    g = Grid(); g.feed(html); g.close(); return g

def clock(value):
    m = re.fullmatch(r'([0-9]{1,2}):([0-9]{1,2})\s*([صم])', value.translate(DIGITS))
    if not m: raise ValueError('Invalid ESA time')
    h, minute = map(int, m.groups()[:2])
    if not 1 <= h <= 12 or minute > 59: raise ValueError('Out-of-range ESA time')
    return f'{h % 12 + 12*(m[3] == "م"):02}:{minute:02}'

def rows(html, year, month, *, complete=False):
    g = parsed(html)
    if g.tables != 1 or not g.rows or g.rows[0] != HEADER: raise ValueError('Unrecognized ESA grid')
    out = {}
    for fields in g.rows[1:]:
        if not fields or fields[0].replace('ـ','') != 'القاهرة': continue
        if len(fields) != 9 or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', fields[1]): raise ValueError('Unrecognized Cairo row')
        d = date.fromisoformat(fields[1])
        if (d.year,d.month) != (year,month): continue
        times = [clock(v) for v in fields[3:]]
        if sorted(set(times)) != times or d.isoformat() in out: raise ValueError('Duplicate or unordered Cairo timing')
        out[d.isoformat()] = dict(zip(KEYS,times))
    if complete and len(out) != monthrange(year,month)[1]: raise ValueError('ESA did not supply the requested month and year')
    return out

def fetch_month(year, month):
    opener = build_opener(HTTPCookieProcessor())
    def get(url, form=None):
        req = Request(url, data=urlencode(form).encode() if form is not None else None, headers={"User-Agent":"SalatyHayaty-ESA/1.0"})
        with opener.open(req, timeout=8) as r:
            if r.geturl() != url: raise ValueError('Unexpected ESA redirect')
            data = r.read(2_000_001)
            if len(data)>2_000_000: raise ValueError('Oversized ESA response')
            return data.decode('utf-8-sig')
    out = {}; source = MONTHLY
    try:
        form = parsed(get(MONTHLY)); cairo = [v for v in form.values if v.replace('ـ','') == 'القاهرة']
        if len(cairo)!=1 or not {'__VIEWSTATE','__EVENTVALIDATION'} <= form.hidden.keys(): raise ValueError('Unrecognized ESA month form')
        out = rows(get(MONTHLY,{**form.hidden,CITY_KEY:cairo[0],MONTH_KEY:str(month)}),year,month,complete=True)
    except (OSError, ValueError):
        # Exact Cairo day only. Never substitute a different month, year, or source.
        source = DAILY
        try:
            today = datetime.now(ZONE).date().isoformat()
            out = {k:v for k,v in rows(get(DAILY),year,month).items() if k == today}
        except (OSError, ValueError): pass
    return {'schema':1, 'city':'Cairo', 'timezone':'Africa/Cairo', 'month':f'{year:04}-{month:02}',
            'source':source, 'updatedAt':datetime.now(timezone.utc).isoformat() if out else None,'days':out}

if __name__ == '__main__':
    ap=argparse.ArgumentParser(); ap.add_argument('month'); args=ap.parse_args()
    if not re.fullmatch(r'[0-9]{4}-(?:0[1-9]|1[0-2])', args.month): ap.error('Use YYYY-MM')
    print(json.dumps(fetch_month(*map(int,args.month.split('-'))),ensure_ascii=False))
