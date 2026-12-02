#!/usr/bin/env python3
"""Serve the BASIS page, plus one same-origin price proxy.

The HashKey Exchange ticker sends no CORS headers, so a page cannot read it
directly from the browser. This server proxies that single public endpoint as
`/api/price`, which lets the hero card show the real exchange price. Everything
else is plain static files, so `python3 -m http.server` still works — the page
just falls back to its modelled feed when the proxy is not there.

    python3 serve.py 4190
"""
import json
import sys
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PRICE_URL = "https://api-glb.hashkey.com/quote/v1/ticker/price?symbol=HSKUSDT"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4190


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 (http.server API)
        if self.path.startswith("/api/price"):
            self.send_response(200 if self._proxy() else 502)
            self.send_header("content-type", "application/json")
            self.send_header("cache-control", "no-store")
            self.end_headers()
            self.wfile.write(self._body)
            return
        super().do_GET()

    def _proxy(self):
        try:
            req = urllib.request.Request(
                PRICE_URL,
                headers={"accept": "application/json", "user-agent": "Mozilla/5.0"},
            )
            with urllib.request.urlopen(req, timeout=8) as res:
                data = json.loads(res.read())
            price = float(data[0]["p"])
            self._body = json.dumps(
                {"price": price, "source": "HashKey Exchange", "symbol": "HSKUSDT"}
            ).encode()
            return True
        except Exception as err:  # keep the page alive, it falls back to modelled data
            self._body = json.dumps({"error": str(err)}).encode()
            return False

    def log_message(self, fmt, *args):  # quiet: the page is the output
        if "/api/price" in (args[0] if args else ""):
            sys.stderr.write("proxy %s\n" % (args[0],))


if __name__ == "__main__":
    print(f"serving on http://127.0.0.1:{PORT}  (price proxy at /api/price)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
