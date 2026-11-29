"""Static file server for the resident website and the admin site (used by start.command).

Same as `python -m http.server`, but every response says `Cache-Control: no-cache`, so browsers (Safari especially)
always check for a newer file instead of quietly reusing an old copy after the code changes.

    python3 serve.py <port> <folder>
"""
import functools
import http.server
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache, must-revalidate")
        super().end_headers()

    def log_message(self, *args):          # keep the start.command window quiet
        pass


if __name__ == "__main__":
    port, folder = int(sys.argv[1]), sys.argv[2]
    handler = functools.partial(NoCacheHandler, directory=folder)
    http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
