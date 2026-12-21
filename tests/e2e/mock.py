# Serves the mirror tree for GET, and canned JSON for POST endpoints (Microsoft/Xbox/Minecraft login, Modrinth search).
import http.server, json, os, sys, urllib.parse
R = '/home/claude/e2e/mirror'
SEARCH = json.load(open('/home/claude/e2e/search.json'))
STATE = {'token_calls': 0, 'skin': None, 'cape': 'c1'}
HT = '0123456789abcdef0123456789abcdef'
def capes():
    return [{'id': c, 'state': 'ACTIVE' if STATE['cape'] == c else 'INACTIVE', 'url': f'http://textures.minecraft.net/texture/{c}', 'alias': a} for c, a in (('c1', 'Migrator'), ('c2', 'Pan'))]
import base64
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
            return self.send_json({'id': HT, 'name': 'HaydenTest', 'skins': [STATE['skin']] if STATE['skin'] else [], 'capes': capes()})
        if u.path.startswith('/api.mojang.com/users/profiles/minecraft/'):
            n = u.path.rsplit('/', 1)[1]
            if n.lower() == 'haydentest': return self.send_json({'id': HT, 'name': 'HaydenTest'})
            if n.lower() != 'jeb_': return self.send_json({'errorMessage': 'not found'}, 404)
            return self.send_json({'id': '853c80ef3c3749fdaa49938b674adae6', 'name': 'jeb_'})
        if u.path.startswith('/sessionserver.mojang.com/session/minecraft/profile/'):
            if u.path.endswith(HT):
                tex = {'textures': {'CAPE': {'url': f"http://textures.minecraft.net/texture/{STATE['cape'] or 'none'}"}}}
                return self.send_json({'id': HT, 'name': 'HaydenTest', 'properties': [{'name': 'textures', 'value': base64.b64encode(json.dumps(tex).encode()).decode()}]})
            tex = {'textures': {'SKIN': {'url': 'http://textures.minecraft.net/texture/abc', 'metadata': {'model': 'slim'}}}}
            return self.send_json({'id': '853c80ef3c3749fdaa49938b674adae6', 'name': 'jeb_', 'properties': [{'name': 'textures', 'value': base64.b64encode(json.dumps(tex).encode()).decode()}]})
        return super().do_GET()
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0); raw = self.rfile.read(n); body = raw.decode('latin-1')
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
        if p.endswith('/minecraft/profile/skins'):
            ok = self.headers.get('Authorization') == 'Bearer MC_ACCESS_TOKEN_SECRET_0123456789abcdef' and 'name="variant"' in body and '\x89PNG' in body
            if not ok: return self.send_json({'error': 'bad upload'}, 400)
            variant = 'SLIM' if 'slim' in body.split('name="variant"')[1][:40] else 'CLASSIC'
            STATE['skin'] = {'id': 's1', 'state': 'ACTIVE', 'url': 'http://textures.minecraft.net/texture/applied', 'variant': variant}
            LOG.write(f'SKIN UPLOAD variant={variant} bytes={len(raw)}\n'); LOG.flush()
            return self.send_json({'id': '0123456789abcdef0123456789abcdef', 'name': 'HaydenTest', 'skins': [STATE['skin']]})
        self.send_json({'error': 'not mocked'}, 404)
    def do_PUT(self):
        n = int(self.headers.get('Content-Length') or 0); body = json.loads(self.rfile.read(n) or b'{}')
        if self.path.endswith('/minecraft/profile/capes/active') and self.headers.get('Authorization', '').startswith('Bearer MC_ACCESS'):
            STATE['cape'] = body.get('capeId'); LOG.write(f"CAPE EQUIP {STATE['cape']}\n"); LOG.flush()
            return self.send_json({'id': HT, 'name': 'HaydenTest', 'skins': [], 'capes': capes()})
        self.send_json({'error': 'not mocked'}, 404)
    def do_DELETE(self):
        if self.path.endswith('/minecraft/profile/capes/active'):
            STATE['cape'] = None; LOG.write('CAPE HIDE\n'); LOG.flush()
            return self.send_json({'id': HT, 'name': 'HaydenTest', 'skins': [], 'capes': capes()})
        self.send_json({'error': 'not mocked'}, 404)
http.server.ThreadingHTTPServer(('127.0.0.1', 8765), H).serve_forever()
