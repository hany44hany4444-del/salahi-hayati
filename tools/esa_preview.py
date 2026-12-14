"""Local-only ESA contract preview. Not a production hosting configuration."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from time import monotonic
import json
import re
from urllib.parse import parse_qs, urlsplit
from esa_feed import fetch_month

CACHE = {}

class ESAHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        key = parse_qs(url.query).get('month',[''])[0]
        if url.path != '/esa-prayer-times.json' or not re.fullmatch(r'20[0-9]{2}-(?:0[1-9]|1[0-2])', key):
            self.send_error(404)
            return
        now = monotonic()
        expires, body = CACHE.get(key,(0,None))
        if expires <= now:
            feed = fetch_month(*map(int,key.split('-')))
            body = json.dumps(feed,ensure_ascii=False).encode()
            CACHE[key] = (now+(900 if feed['days'] else 60),body)
        self.send_response(200)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

if __name__=='__main__':
    with HTTPServer(('127.0.0.1',8188),ESAHandler) as server:
        server.serve_forever()
