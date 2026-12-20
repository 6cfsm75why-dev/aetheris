# Serves the mirror tree for GET, and canned JSON for POST endpoints (Microsoft/Xbox/Minecraft login, Modrinth search).
import http.server, json, os, sys, urllib.parse
R = '/home/claude/e2e/mirror'
SEARCH = json.load(open('/home/claude/e2e/search.json'))
STATE = {'token_calls': 0}
LOG = open('/home/claude/e2e/mock.log', 'a')
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=R, **k)
    def log_message(self, f, *a): LOG.write(f'{self.command} {self.path}\n'); LOG.flush()
    def send_json(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path.startswith('/api.modrinth.com/v2/search'):
            q = urllib.parse.parse_qs(u.query); facets = q.get('facets', ['[]'])[0]
            kind = 'modpack' if 'project_type:modpack' in facets else 'mod'
            hits = [h for h in SEARCH[kind] if q.get('query', [''])[0].lower() in h['title'].lower()]
            return self.send_json({'hits': hits, 'total_hits': len(hits), 'offset': 0, 'limit': 30})
        if u.path == '/api.minecraftservices.com/minecraft/profile':
            return self.send_json({'id': '0123456789abcdef0123456789abcdef', 'name': 'HaydenTest', 'skins': []})
        return super().do_GET()
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0); body = self.rfile.read(n).decode()
        LOG.write(f'POST {self.path} {body[:200]}\n'); LOG.flush()
        p = self.path
        if p.endswith('/oauth2/v2.0/devicecode'):
            return self.send_json({'device_code': 'dc123', 'user_code': 'ABCD-EFGH', 'verification_uri': 'https://www.microsoft.com/link', 'expires_in': 900, 'interval': 1, 'message': 'Go to the link'})
        if p.endswith('/oauth2/v2.0/token'):
            if 'refresh_token' in body: return self.send_json({'access_token': 'ms-access-2', 'refresh_token': 'ms-refresh-2', 'expires_in': 3600})
            STATE['token_calls'] += 1
            if STATE['token_calls'] < 2: return self.send_json({'error': 'authorization_pending'}, 400)
            return self.send_json({'access_token': 'ms-access-1', 'refresh_token': 'ms-refresh-1', 'expires_in': 3600})
        if p.endswith('/user/authenticate'): return self.send_json({'Token': 'xbl-token', 'DisplayClaims': {'xui': [{'uhs': 'uhs123'}]}})
        if p.endswith('/xsts/authorize'): return self.send_json({'Token': 'xsts-token', 'DisplayClaims': {'xui': [{'uhs': 'uhs123', 'xid': '2535000'}]}})
        if p.endswith('/authentication/login_with_xbox'): return self.send_json({'access_token': 'MC_ACCESS_TOKEN_SECRET_0123456789abcdef', 'expires_in': 86400})
        if p.endswith('/v2/version_files'): return self.send_json({})
        self.send_json({'error': 'not mocked'}, 404)
http.server.ThreadingHTTPServer(('127.0.0.1', 8765), H).serve_forever()
