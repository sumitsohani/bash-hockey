#!/usr/bin/env python3
"""Serve the game: python3 serve.py [port] [--lan]. --lan also lets other devices on your Wi-Fi open it."""
import http.server, os, sys

os.chdir(os.path.dirname(os.path.abspath(__file__)))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
port = int(args[0]) if args else 8820


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.woff2': 'font/woff2'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')  # always revalidate, so edits show up on reload
        super().end_headers()

    def log_message(self, fmt, *a):
        if len(a) > 1 and str(a[1])[:1] in '45':
            super().log_message(fmt, *a)


host = '0.0.0.0' if '--lan' in sys.argv else '127.0.0.1'
print(f'BASH hockey on http://localhost:{port}', flush=True)
http.server.ThreadingHTTPServer((host, port), Handler).serve_forever()
