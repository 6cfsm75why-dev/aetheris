import json, hashlib, os, shutil, zipfile, tarfile, io
R = '/home/claude/e2e/mirror'
J = '/home/claude/e2e/java'
shutil.rmtree(R, ignore_errors=True)
def put(path, data, index=False):
    """path like 'host/a/b'. index=True stores at host/a/b/index.html (so it can also be a folder)."""
    p = os.path.join(R, path, 'index.html') if index else os.path.join(R, path)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    if isinstance(data, (dict, list)): data = json.dumps(data).encode()
    if isinstance(data, str): data = data.encode()
    open(p, 'wb').write(data)
    return hashlib.sha1(data).hexdigest(), len(data)
def jar(path): return open(os.path.join(J, path), 'rb').read()

client = jar('client.jar'); server = jar('server.jar'); fakelib = jar('fakelib.jar'); loader = jar('fabric-loader.jar')
c_sha, c_len = put('piston-data.mojang.com/v1/objects/c1/client.jar', client)
s_sha, s_len = put('piston-data.mojang.com/v1/objects/s1/server.jar', server)
l_sha, l_len = put('libraries.minecraft.net/com/example/fakelib/1.0/fakelib-1.0.jar', fakelib)
put('maven.fabricmc.net/net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar', loader)
# assets
objs = {}
for name, content in [('minecraft/lang/en_us.json', '{"a":"b"}'), ('minecraft/sounds.json', '{}'), ('icons/icon_16x16.png', 'PNGDATA')]:
    h = hashlib.sha1(content.encode()).hexdigest()
    put(f'resources.download.minecraft.net/{h[:2]}/{h}', content)
    objs[name] = {'hash': h, 'size': len(content)}
ai_sha, ai_len = put('piston-meta.mojang.com/v1/packages/ai/17.json', {'objects': objs})
log_sha, log_len = put('piston-data.mojang.com/v1/objects/lg/client-1.12.xml', '<Configuration/>')

def version(vid, java):
    return {
        'id': vid, 'type': 'release', 'mainClass': 'net.minecraft.client.main.Main',
        'assetIndex': {'id': '17', 'sha1': ai_sha, 'size': ai_len, 'url': 'https://piston-meta.mojang.com/v1/packages/ai/17.json'},
        'assets': '17', 'javaVersion': {'component': 'java-runtime', 'majorVersion': java},
        'downloads': {'client': {'sha1': c_sha, 'size': c_len, 'url': 'https://piston-data.mojang.com/v1/objects/c1/client.jar'},
                      'server': {'sha1': s_sha, 'size': s_len, 'url': 'https://piston-data.mojang.com/v1/objects/s1/server.jar'}},
        'libraries': [
            {'name': 'com.example:fakelib:1.0', 'downloads': {'artifact': {'path': 'com/example/fakelib/1.0/fakelib-1.0.jar', 'sha1': l_sha, 'size': l_len, 'url': 'https://libraries.minecraft.net/com/example/fakelib/1.0/fakelib-1.0.jar'}}},
            {'name': 'com.example:winonly:1.0', 'downloads': {'artifact': {'path': 'com/example/winonly/1.0/winonly-1.0.jar', 'sha1': '0'*40, 'size': 1, 'url': 'https://libraries.minecraft.net/does-not-exist.jar'}}, 'rules': [{'action': 'allow', 'os': {'name': 'windows'}}]},
        ],
        'logging': {'client': {'argument': '-Dlog4j.configurationFile=${path}', 'file': {'id': 'client-1.12.xml', 'sha1': log_sha, 'size': log_len, 'url': 'https://piston-data.mojang.com/v1/objects/lg/client-1.12.xml'}, 'type': 'log4j2-xml'}},
        'arguments': {
            'game': ['--username', '${auth_player_name}', '--version', '${version_name}', '--gameDir', '${game_directory}', '--assetsDir', '${assets_root}',
                     '--assetIndex', '${assets_index_name}', '--uuid', '${auth_uuid}', '--accessToken', '${auth_access_token}', '--userType', '${user_type}',
                     {'rules': [{'action': 'allow', 'features': {'is_demo_user': True}}], 'value': '--demo'}],
            'jvm': ['-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-cp', '${classpath}']},
    }
versions = []
for vid, java in [('1.21.1', 21), ('1.16.5', 8)]:
    sha, _ = put(f'piston-meta.mojang.com/v1/packages/v/{vid}.json', version(vid, java))
    versions.append({'id': vid, 'type': 'release', 'url': f'https://piston-meta.mojang.com/v1/packages/v/{vid}.json', 'sha1': sha, 'releaseTime': '2024-08-08T00:00:00+00:00'})
put('piston-meta.mojang.com/mc/game/version_manifest_v2.json', {'latest': {'release': '1.21.1'}, 'versions': versions})

# Fabric meta
put('meta.fabricmc.net/v2/versions/loader/1.21.1', [{'loader': {'version': '0.16.9', 'stable': True}}], index=True)
put('meta.fabricmc.net/v2/versions/loader/1.16.5', [{'loader': {'version': '0.16.9', 'stable': True}}], index=True)
for mc in ['1.21.1', '1.16.5']:
    put(f'meta.fabricmc.net/v2/versions/loader/{mc}/0.16.9/profile/json', {
        'id': f'fabric-loader-0.16.9-{mc}', 'inheritsFrom': mc, 'type': 'release', 'mainClass': 'net.fabricmc.loader.impl.launch.knot.KnotClient',
        'arguments': {'game': [], 'jvm': ['-DFabricMcEmu= net.minecraft.client.main.Main ']},
        'libraries': [{'name': 'net.fabricmc:fabric-loader:0.16.9', 'url': 'https://maven.fabricmc.net/'}]})
    put(f'meta.fabricmc.net/v2/versions/loader/{mc}/0.16.9/1.0.1/server/jar', server)
put('meta.fabricmc.net/v2/versions/installer', [{'version': '1.0.1', 'stable': True}], index=True)
put('meta.quiltmc.org/v3/versions/loader/1.21.1', [], index=True)
put('maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge', {'versions': ['21.1.70', '21.1.80']})

# Fake Java JRE tarballs (wrapper scripts around the real system Java)
for major in [8, 17, 21, 25]:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as t:
        top = f'jdk-{major}.0.1+1-jre'
        def add(name, content, mode=0o644):
            ti = tarfile.TarInfo(f'{top}/{name}'); b = content.encode(); ti.size = len(b); ti.mode = mode; t.addfile(ti, io.BytesIO(b))
        add('release', f'JAVA_VERSION="{major}.0.1"\nIMPLEMENTOR="Eclipse Adoptium"\n')
        add('bin/java', '#!/bin/sh\nunset JAVA_TOOL_OPTIONS _JAVA_OPTIONS\nexec /usr/lib/jvm/java-21-openjdk-amd64/bin/java "$@"\n', 0o755)
    put(f'api.adoptium.net/v3/binary/latest/{major}/ga/linux/x64/jre/hotspot/normal/eclipse', buf.getvalue())

# Modrinth: two mods (sodium depends on fabric-api), one modpack
def modjar(mid, name, deps):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        z.writestr('fabric.mod.json', json.dumps({'schemaVersion': 1, 'id': mid, 'name': name, 'version': '1.0.0', 'depends': deps}))
    return b.getvalue()
mods = {
    'AANobbMI': ('sodium', 'Sodium', 'sodium-fabric-0.6.0.jar', modjar('sodium', 'Sodium', {'fabricloader': '*', 'fabric-api': '*'}), ['P7dR8mSH'], 'optimization'),
    'P7dR8mSH': ('fabric-api', 'Fabric API', 'fabric-api-0.110.jar', modjar('fabric-api', 'Fabric API', {'fabricloader': '*'}), [], 'library'),
    'XXdeps01': ('needs-missing', 'Needs Missing Lib', 'needs-missing-1.0.jar', modjar('needs-missing', 'Needs Missing Lib', {'some-missing-lib': '*'}), [], 'utility'),
}
hits = []
for pid, (slug, title, fname, data, deps, cat) in mods.items():
    sha, size = put(f'cdn.modrinth.com/data/{pid}/versions/v1/{fname}', data)
    proj = {'id': pid, 'slug': slug, 'project_type': 'mod', 'title': title, 'icon_url': None}
    put(f'api.modrinth.com/v2/project/{pid}', proj, index=True)
    put(f'api.modrinth.com/v2/project/{slug}', proj, index=True)
    ver = [{'id': f'{pid}-v1', 'version_number': '1.0.0', 'files': [{'url': f'https://cdn.modrinth.com/data/{pid}/versions/v1/{fname}', 'filename': fname, 'primary': True, 'hashes': {'sha1': sha}, 'size': size}],
            'dependencies': [{'project_id': d, 'dependency_type': 'required'} for d in deps]}]
    put(f'api.modrinth.com/v2/project/{pid}/version', ver)
    put(f'api.modrinth.com/v2/project/{slug}/version', ver)
    hits.append({'project_id': pid, 'slug': slug, 'title': title, 'description': f'{title} (test fixture)', 'author': 'tester', 'downloads': 123456,
                 'icon_url': '', 'categories': ['fabric', cat], 'display_categories': ['fabric', cat], 'versions': ['1.21.1'], 'project_type': 'mod', 'date_modified': '2024-01-01'})
# modpack
idx = {'formatVersion': 1, 'game': 'minecraft', 'versionId': '2.0.0', 'name': 'Test Pack', 'summary': 'A fixture pack',
       'files': [{'path': 'mods/sodium-fabric-0.6.0.jar', 'hashes': {'sha1': hashlib.sha1(mods['AANobbMI'][3]).hexdigest()}, 'env': {'client': 'required', 'server': 'required'},
                  'downloads': ['https://cdn.modrinth.com/data/AANobbMI/versions/v1/sodium-fabric-0.6.0.jar'], 'fileSize': len(mods['AANobbMI'][3])}],
       'dependencies': {'minecraft': '1.21.1', 'fabric-loader': '0.16.9'}}
b = io.BytesIO()
with zipfile.ZipFile(b, 'w') as z:
    z.writestr('modrinth.index.json', json.dumps(idx)); z.writestr('overrides/config/testpack.txt', 'hello from overrides')
psha, psize = put('cdn.modrinth.com/data/PACK0001/versions/p2/test-pack-2.0.0.mrpack', b.getvalue())
open('/home/claude/e2e/test-pack.mrpack', 'wb').write(b.getvalue())
pproj = {'id': 'PACK0001', 'slug': 'test-pack', 'project_type': 'modpack', 'title': 'Test Pack', 'icon_url': None}
put('api.modrinth.com/v2/project/PACK0001', pproj, index=True)
put('api.modrinth.com/v2/project/PACK0001/version', [{'id': 'p2', 'version_number': '2.0.0', 'files': [{'url': 'https://cdn.modrinth.com/data/PACK0001/versions/p2/test-pack-2.0.0.mrpack', 'filename': 'test-pack-2.0.0.mrpack', 'primary': True, 'hashes': {'sha1': psha}, 'size': psize}], 'dependencies': []}])
packhit = dict(hits[0], project_id='PACK0001', slug='test-pack', title='Test Pack', project_type='modpack', description='Fixture modpack')
json.dump({'mod': hits, 'modpack': [packhit]}, open('/home/claude/e2e/search.json', 'w'))
print('fixtures ok')

# Skins: two 64x64 slim-arm test skins served as textures.minecraft.net/texture/{abc,applied}
from PIL import Image
import random as _r
_r.seed(3)
for _name, _base in [('abc', (40, 120, 200)), ('applied', (200, 80, 60))]:
    _im = Image.new('RGBA', (64, 64), (0, 0, 0, 0)); _px = _im.load()
    for _y in range(64):
        for _x in range(64):
            _px[_x, _y] = tuple(min(255, max(0, c + _r.randint(-20, 20))) for c in _base) + (255,)
    for _y in range(20, 32):
        for _x in (54, 55): _px[_x, _y] = (0, 0, 0, 0)
    os.makedirs(f'{R}/textures.minecraft.net/texture', exist_ok=True)
    _im.save(f'{R}/textures.minecraft.net/texture/{_name}', format='PNG')
print('skin textures written')

# Capes: Mojang capes c1/c2 (64x32) and an OptiFine cape (46x22) for HaydenTest
os.makedirs(f'{R}/s.optifine.net/capes', exist_ok=True)
def _cape(path, col, w=64, h=32):
    im = Image.new('RGBA', (w, h), (40, 40, 40, 255))
    for y in range(1, 17):
        for x in range(1, 11): im.putpixel((x, y), col + (255,))
    im.save(path, format='PNG')
_cape(f'{R}/textures.minecraft.net/texture/c1', (60, 120, 220))
_cape(f'{R}/textures.minecraft.net/texture/c2', (230, 180, 40))
_cape(f'{R}/s.optifine.net/capes/HaydenTest.png', (200, 30, 30), 46, 22)
print('cape textures written')
