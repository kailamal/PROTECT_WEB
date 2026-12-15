"""Serve this project locally without caching stale HTML or scripts."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
from hashlib import sha256
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent / 'Web app' / 'shared'
RELOAD_PATH = '/__protect_reload'
RELOAD_SCRIPT = """
<script>
(() => {
    const version = '%s';
    async function checkForChanges() {
        try {
            const response = await fetch('/__protect_reload', { cache: 'no-store' });
            if (response.ok && (await response.text()) !== version) {
                window.location.reload();
                return;
            }
        } catch {
            // Keep polling while the development server is restarting.
        }
        setTimeout(checkForChanges, 1000);
    }
    setTimeout(checkForChanges, 1000);
})();
</script>
"""


def file_version():
    entries = []
    for path in ROOT.rglob('*'):
        try:
            if path.is_file():
                info = path.stat()
                entries.append((path.relative_to(ROOT).as_posix(), info.st_mtime_ns, info.st_size))
        except FileNotFoundError:
            continue
    return sha256(repr(sorted(entries)).encode()).hexdigest()


class Handler(SimpleHTTPRequestHandler):
    live_reload = False

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def do_GET(self):
        if urlsplit(self.path).path == '/':
            self.send_response(302)
            self.send_header('Location', '/signin/sign-in.html')
            self.end_headers()
            return
        if self.live_reload:
            if urlsplit(self.path).path == RELOAD_PATH:
                self.send_body(file_version().encode(), 'text/plain; charset=utf-8')
                return
            page = Path(self.translate_path(self.path))
            if page.suffix.lower() == '.html' and page.is_file():
                try:
                    version = file_version()
                    html = page.read_bytes()
                except FileNotFoundError:
                    self.send_error(404)
                    return
                script = (RELOAD_SCRIPT % version).encode()
                closing_body = html.lower().rfind(b'</body>')
                if closing_body == -1:
                    closing_body = len(html)
                self.send_body(html[:closing_body] + script + html[closing_body:],
                               'text/html; charset=utf-8')
                return

        # Force a complete response instead of validating an older cached page.
        if 'If-Modified-Since' in self.headers:
            del self.headers['If-Modified-Since']
        super().do_GET()

    def send_body(self, body, content_type):
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_request(self, code='-', size='-'):
        if urlsplit(self.path).path != RELOAD_PATH:
            super().log_request(code, size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=5501)
    parser.add_argument('--live-reload', action='store_true')
    args = parser.parse_args()
    Handler.live_reload = args.live_reload
    try:
        with ThreadingHTTPServer(('127.0.0.1', args.port), Handler) as server:
            print(f'Open http://127.0.0.1:{server.server_port}/signin/sign-in.html', flush=True)
            if args.live_reload:
                print('Watching project files for changes', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
