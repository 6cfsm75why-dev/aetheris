import os, sys, time, json, subprocess, glob, traceback
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.options import ArgOptions
from selenium.webdriver.common.keys import Keys

APP = '/home/claude/build/aetheris-app/src-tauri/target/debug/aetheris-app'
DATA = '/tmp/aetheris-e2e/data'
SHOTS = '/home/claude/e2e/shots'
os.makedirs(SHOTS, exist_ok=True)
only = sys.argv[1:]  # optional list of step names to run

o = ArgOptions()
o.set_capability('browserName', 'wry')
o.set_capability('tauri:options', {'application': APP})
d = webdriver.Remote(command_executor='http://127.0.0.1:4444', options=o)
d.set_window_size(1440, 900)
results = []

def shot(n): d.save_screenshot(f'{SHOTS}/{n}.png')
def X(t): return f"//*[contains(normalize-space(.), {json.dumps(t)}) and not(descendant::*[contains(normalize-space(.), {json.dumps(t)})])]"
def find_text(t): return d.find_element(By.XPATH, X(t))
def wait(cond, timeout=30, every=0.3, msg='condition'):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            r = cond()
            if r: return r
        except Exception as e: last = e
        time.sleep(every)
    raise TimeoutError(f'timed out waiting for {msg} ({last})')
def wait_text(t, timeout=30): return wait(lambda: [e for e in d.find_elements(By.XPATH, X(t)) if e.is_displayed()], timeout, msg=repr(t))[0]
def click_text(t, timeout=20):
    def go():
        cands = d.find_elements(By.XPATH, f"//button[normalize-space(.)={json.dumps(t)}]") + \
                d.find_elements(By.XPATH, f"//button[contains(normalize-space(.), {json.dumps(t)})]") + \
                d.find_elements(By.XPATH, f"//label[contains(normalize-space(.), {json.dumps(t)})]")
        for el in cands:
            if el.is_displayed() and el.is_enabled():
                try: el.click()
                except Exception: d.execute_script("arguments[0].click()", el)
                return True
        return False
    wait(go, timeout, msg=f'click {t!r}')
def click_css(css, timeout=20):
    wait(lambda: d.find_element(By.CSS_SELECTOR, css).is_displayed() and d.find_element(By.CSS_SELECTOR, css).click() is None, timeout, msg=css)
def body(): return d.find_element(By.TAG_NAME, 'body').text
def nav(label): d.find_element(By.XPATH, f"//aside//button[@title={json.dumps(label)}]").click(); time.sleep(0.5)
def type_into(css, text, clear=True):
    el = wait(lambda: d.find_element(By.CSS_SELECTOR, css), 10, msg=css)
    if clear:
        el.send_keys(Keys.CONTROL, 'a'); el.send_keys(Keys.BACKSPACE)
    el.send_keys(text)
def inst_dirs(): return [p for p in glob.glob(f'{DATA}/gg.aetheris.launcher/instances/*') if os.path.isdir(p)]
def inst_by_name(name):
    for p in inst_dirs():
        j = json.load(open(p + '/instance.json'))
        if j['name'] == name: return p, j
    return None, None

def step(name):
    def deco(fn):
        if only and name not in only: return fn
        t0 = time.time()
        try:
            fn(); results.append((name, 'PASS', round(time.time() - t0, 1), ''))
        except Exception as e:
            shot('FAIL-' + name)
            results.append((name, 'FAIL', round(time.time() - t0, 1), f'{type(e).__name__}: {e}'.split('\n')[0][:300]))
            traceback.print_exc()
        print(results[-1], flush=True)
        return fn
    return deco

time.sleep(2.5)

@step('welcome')
def _():
    wait_text('Welcome to Aetheris', 20); shot('01-welcome')

@step('settings')
def _():
    nav('Settings'); wait_text('Built in'); click_css('details > summary'); type_into('#set-cid', 'test-client-id-1234'); click_text('Save settings'); wait_text('Settings saved'); shot('02-settings')

@step('signin')
def _():
    d.find_element(By.XPATH, "//header//button[.//*[contains(text(),'Sign in')] or .//*[contains(text(),'No account')]]").click()
    click_text('Add Microsoft account')
    wait_text('ABCD-EFGH', 15); shot('03-devicecode')
    wait_text('Signed in as HaydenTest', 20)
    time.sleep(1.5)
    assert 'HaydenTest' in body(), 'account name not in top bar'
    shot('04-signedin')

@step('create_instance')
def _():
    nav('Library'); click_text('Create an instance'); click_text('Continue')
    type_into('#inst-name', 'Test Fabric')
    wait(lambda: d.find_element(By.CSS_SELECTOR, '#inst-mc').get_attribute('value') == '1.21.1', 10, msg='mc list')
    click_text('Fabric'); wait_text('Latest (0.16.9)', 10)
    click_text('Continue'); shot('05-wizard-setup')
    click_text('Create instance')
    wait_text('is ready to play', 60); shot('06-installed')
    p, j = inst_by_name('Test Fabric')
    assert j['installed'] and j['version_id'] == 'fabric-loader-0.16.9-1.21.1', j

@step('play')
def _():
    nav('Library'); click_text('PLAY')
    wait(lambda: 'STOP' in body(), 40, msg='running'); time.sleep(3); shot('07-running')
    nav('Console'); time.sleep(1.5)
    t = body()
    assert 'Setting user: HaydenTest' in t, 'user line missing'
    assert 'FakeLib loaded from classpath' in t, 'classpath wrong'
    assert 'MC_ACCESS_TOKEN_SECRET' not in t, 'token leaked in logs'
    assert 'Loading 2 mods' in t, 'fabric main class not used'
    # Selfie mode is added to the Fabric 1.21.1 instance without touching its mods folder
    assert 'Selfie mode is on: press F6 in game' in t, 'selfie not added'
    p, _ = inst_by_name('Test Fabric')
    assert 'key=F6' in open(p + '/minecraft/config/aetheris-selfie.properties').read()
    jar = f'{DATA}/gg.aetheris.launcher/selfie/aetheris-selfie-1.21.1.jar'
    assert os.path.getsize(jar) > 5000 and not any('selfie' in f for f in os.listdir(p + '/minecraft/mods'))
    shot('08-console')
    nav('Library'); click_text('STOP'); wait(lambda: 'PLAY' in body() and 'STOP' not in body(), 20, msg='stopped')

@step('crash')
def _():
    p, j = inst_by_name('Test Fabric')
    open(p + '/minecraft/crash.flag', 'w').write('1')
    nav('Library'); click_text('PLAY')
    wait_text('Minecraft crashed', 40); shot('09-crash-toast')
    click_text('Explain'); wait_text('Minecraft ran out of memory', 20); shot('10-analyzer')
    ram_before = json.load(open(p + '/instance.json'))['ram']
    click_text('Raise memory to'); wait_text('Memory set to', 10)
    assert json.load(open(p + '/instance.json'))['ram'] > ram_before
    os.remove(p + '/minecraft/crash.flag')

@step('browse_install')
def _():
    # Sodium came with the "Performance essentials" starter; it must have pulled in Fabric API as a dependency.
    nav('Browse'); wait_text('Sodium', 20); time.sleep(1); shot('11-browse')
    t = body()
    assert t.count('Installed') >= 2, 'Sodium and Fabric API should both show Installed'
    p, _ = inst_by_name('Test Fabric')
    mods = sorted(os.listdir(p + '/minecraft/mods'))
    assert 'sodium-fabric-0.6.0.jar' in mods and 'fabric-api-0.110.jar' in mods, mods

@step('prelaunch')
def _():
    nav('Browse'); type_into('#browse-q', 'Needs Missing'); wait_text('Needs Missing Lib', 15)
    card = d.find_element(By.XPATH, "//button[normalize-space(.)='Needs Missing Lib']/ancestor::div[contains(@class,'glass')][1]")
    card.find_element(By.XPATH, ".//button[contains(normalize-space(.),'Install')]").click(); wait_text('installed to', 20)
    nav('Tuner'); click_text('Run check on'); wait_text("needs 'some-missing-lib'", 15); shot('13-prelaunch')

@step('manage_mods')
def _():
    nav('Library'); click_text('Mods'); wait_text('Needs Missing Lib', 10)
    row = d.find_element(By.XPATH, "//div[contains(@class,'divide-y')]/div[.//*[contains(text(),'Needs Missing Lib')]]")
    row.find_element(By.CSS_SELECTOR, "button[role=switch]").click(); time.sleep(1)
    p, _ = inst_by_name('Test Fabric')
    assert 'needs-missing-1.0.jar.disabled' in os.listdir(p + '/minecraft/mods'), os.listdir(p + '/minecraft/mods')
    shot('14-manage'); d.find_element(By.CSS_SELECTOR, "button[aria-label=Close]").click()

@step('modpack')
def _():
    nav('Browse'); click_text('Modpacks'); wait_text('Test Pack', 15)
    click_text('Create instance'); wait_text('added to your library', 40); time.sleep(4)
    p, j = inst_by_name('Test Pack')
    assert p and os.path.exists(p + '/minecraft/mods/sodium-fabric-0.6.0.jar') and os.path.exists(p + '/minecraft/config/testpack.txt'), p
    assert j['pack']['version_number'] == '2.0.0'
    wait(lambda: json.load(open(p + '/instance.json'))['installed'], 40, msg='pack installed')
    shot('15-modpack')

@step('java8_auto')
def _():
    nav('Library'); click_text('New instance'); click_text('Continue')
    type_into('#inst-name', 'Old School')
    sel = d.find_element(By.CSS_SELECTOR, '#inst-mc'); sel.click(); sel.find_element(By.XPATH, "option[@value='1.16.5']").click()
    click_text('Vanilla'); click_text('Continue'); click_text('Create instance')
    wait_text('Old School is ready to play', 60)
    assert os.path.exists(f'{DATA}/gg.aetheris.launcher/runtimes/temurin-8/release'), 'java 8 not downloaded'
    click_text('PLAY'); wait(lambda: 'STOP' in body(), 40, msg='running 1.16.5'); time.sleep(2)
    nav('Console'); assert 'Fake Minecraft 1.16.5' in body(); shot('16-java8')
    nav('Library'); click_text('STOP'); time.sleep(2)

@step('server')
def _():
    nav('Servers'); click_text('Create a server')
    sel = d.find_element(By.CSS_SELECTOR, '#ns-from'); sel.click(); sel.find_element(By.XPATH, "option[@value='']").click()
    type_into('#ns-name', 'Test SMP'); click_text('Create server')
    wait(lambda: 'Start server' in body() and d.find_element(By.XPATH, "//button[contains(.,'Start server')]").is_enabled(), 60, msg='server installed')
    click_text('Start server'); wait_text('Minecraft EULA', 10); shot('17-eula')
    click_text('I agree, start the server')
    wait_text('Steve_Test', 30); time.sleep(6); shot('18-server-online')
    t = body()
    assert 'Online' in t
    assert '20.0' in t, 'TPS not computed from tick query'
    assert 'Target tick rate' not in t, 'tick query output should be hidden'
    type_into('#srv-cmd', 'say hello friends'); d.find_element(By.CSS_SELECTOR, '#srv-cmd').send_keys(Keys.ENTER)
    wait_text('[Server] hello friends', 10)
    click_text('Op'); time.sleep(3)
    sd = glob.glob(f'{DATA}/gg.aetheris.launcher/servers/*')[0]
    assert 'Steve_Test' in open(sd + '/ops.json').read()
    # settings
    click_text('peaceful'); click_text('Save settings'); time.sleep(1)
    assert 'difficulty=peaceful' in open(sd + '/server.properties').read()
    shot('19-server-ops')
    click_text('Stop'); wait_text('Server stopped (exit code 0)', 30); shot('20-server-stopped')

@step('server_from_instance')
def _():
    nav('Servers'); click_text('New server')
    sel = d.find_element(By.CSS_SELECTOR, '#ns-from'); sel.click(); sel.find_element(By.XPATH, "option[contains(.,'Test Fabric')]").click()
    click_text('Create server')
    wait(lambda: any(os.path.exists(p + '/fabric-server-launch.jar') for p in glob.glob(f'{DATA}/gg.aetheris.launcher/servers/*')), 60, msg='fabric server')
    p = [p for p in glob.glob(f'{DATA}/gg.aetheris.launcher/servers/*') if os.path.exists(p + '/fabric-server-launch.jar')][0]
    assert os.path.exists(p + '/mods/fabric-api-0.110.jar')
    assert os.path.exists(p + '/mods/sodium-fabric-0.6.0.jar.client-only'), os.listdir(p + '/mods')
    shot('21-fabric-server')

@step('skins')
def _():
    nav('Skins'); wait_text('Wardrobe'); wait_text('Aetheris Explorer')
    time.sleep(3); shot('23-skins')
    assert 'preview couldn' not in body(), '3D preview failed to start'
    # copy a player's skin by name
    click_text('From player'); type_into('#skin-player', 'jeb_'); d.find_element(By.CSS_SELECTOR, '#skin-player').send_keys(Keys.ENTER)
    wait_text("Saved jeb_'s skin to your wardrobe", 20)
    idx = json.load(open(f'{DATA}/gg.aetheris.launcher/skins/skins.json'))
    assert len(idx) == 1 and idx[0]['variant'] == 'slim' and idx[0]['source'] == 'player:jeb_', idx
    assert os.path.getsize(f"{DATA}/gg.aetheris.launcher/skins/{idx[0]['id']}.png") > 100
    # poses
    for pose in ['Dance', 'Sit', 'Victory']:
        d.find_element(By.XPATH, f"//button[@role='radio' and normalize-space(.)={json.dumps(pose)}]").click(); time.sleep(0.8)
    assert d.find_element(By.XPATH, "//button[@role='radio' and normalize-space(.)='Victory']").get_attribute('aria-checked') == 'true'
    shot('24-skins-pose')
    # rename
    d.find_element(By.XPATH, "//section//button[@title='Rename']").click()
    inp = d.find_element(By.CSS_SELECTOR, "input[aria-label='Skin name']"); inp.send_keys(Keys.CONTROL, 'a'); inp.send_keys('Jeb style', Keys.ENTER)
    wait(lambda: json.load(open(f'{DATA}/gg.aetheris.launcher/skins/skins.json'))[0]['name'] == 'Jeb style', 10, msg='rename saved')
    # wear it
    click_text('Wear this skin')
    wait_text('Skin changed for HaydenTest', 20)
    assert 'SKIN UPLOAD variant=SLIM' in open('/home/claude/e2e/mock.log').read()
    acc = json.load(open(f'{DATA}/gg.aetheris.launcher/accounts.json'))
    a = [x for x in acc if x['kind'] == 'msa'][0]
    assert a['skin_url'].endswith('/applied') and a['skin_variant'] == 'slim', a
    wait_text('On profile', 20); shot('25-skins-worn')

@step('capes')
def _():
    nav('Capes'); wait_text("HaydenTest's capes", 15)
    wait_text('Migrator', 20); wait_text('OptiFine cape', 20)
    assert 'Wearing' in body(), 'active official cape marked'
    time.sleep(2); shot('26-capes')
    # switch the official cape
    click_text('Pan'); click_text('Wear this cape')
    wait_text('Cape changed', 20)
    assert 'CAPE EQUIP c2' in open('/home/claude/e2e/mock.log').read()
    # design and save a cape
    click_text('Design a cape'); wait_text('Cape designer')
    d.find_element(By.CSS_SELECTOR, "button[aria-label='Colour #ec4899']").click()
    for x in range(1, 6): d.find_element(By.CSS_SELECTOR, f"button[aria-label='Pixel {x}, 15']").click()
    shot('27-cape-designer')
    click_text('Save cape')
    wait(lambda: os.path.exists(f'{DATA}/gg.aetheris.launcher/capes/capes.json'), 15, msg='cape saved')
    idx = json.load(open(f'{DATA}/gg.aetheris.launcher/capes/capes.json'))
    assert len(idx) == 1 and idx[0]['source'] == 'designer', idx
    png = open(f"{DATA}/gg.aetheris.launcher/capes/{idx[0]['id']}.png", 'rb').read()
    assert png[:8] == b'\x89PNG\r\n\x1a\n' and int.from_bytes(png[16:20], 'big') == 64 and int.from_bytes(png[20:24], 'big') == 32
    # elytra view and the wear-in-game guide
    d.find_element(By.XPATH, "//button[normalize-space(.)='Elytra']").click(); time.sleep(1.5); shot('28-cape-elytra')
    click_text('Wear in game'); wait_text('Upload it to MinecraftCapes'); click_text('Done')
    # look up another player
    inp = d.find_element(By.CSS_SELECTOR, "input[aria-label='Player name']"); inp.send_keys('jeb_', Keys.ENTER)
    wait_text('jeb_ has no capes from these services', 20)

@step('render')
def _():
    nav('Render'); wait_text('Render studio'); wait_text('Profile picture')
    time.sleep(3); shot('29-render')
    click_text('Victory'); click_text('Full body'); click_text('Neon')
    # shape the pose by hand: turn the head with its slider
    click_text('Pose it yourself'); wait_text('Right arm')
    d.execute_script("""const s=[...document.querySelectorAll('input[type=range]')][0];
      const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(s,'40'); s.dispatchEvent(new Event('input',{bubbles:true}));""")
    wait_text('Custom')
    d.find_element(By.XPATH, "//button[normalize-space(.)='512']").click()
    d.find_element(By.XPATH, "//button[normalize-space(.)='Render picture' and not(@disabled)]").click()
    wait_text('Your render', 60)
    w = d.execute_script("return document.querySelector('img[alt=\"Rendered player\"]').naturalWidth")
    h = d.execute_script("return document.querySelector('img[alt=\"Rendered player\"]').naturalHeight")
    assert (w, h) == (410, 512), (w, h)
    shot('30-render-result')
    # the backend writes the PNG where the user picks (the dialog itself can't be driven here)
    out = d.execute_async_script("""const done=arguments[0]; const src=document.querySelector('img[alt="Rendered player"]').src;
      window.__TAURI_INTERNALS__.invoke('image_save',{dataUrlIn:src,path:'/tmp/aetheris-e2e/render-test'}).then(done,e=>done('ERR '+e));""")
    assert out.endswith('render-test.png'), out
    png = open('/tmp/aetheris-e2e/render-test.png', 'rb').read()
    assert png[:8] == b'\x89PNG\r\n\x1a\n' and int.from_bytes(png[16:20], 'big') == 410
    click_css("button[aria-label='Close']")

@step('hdri')
def _():
    # add your own HDRI: it becomes the background and lights the player
    import base64
    b64 = base64.b64encode(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sky.hdr'), 'rb').read()).decode()
    d.execute_script("""const bytes=Uint8Array.from(atob(arguments[0]),c=>c.charCodeAt(0));
      const dt=new DataTransfer(); dt.items.add(new File([bytes],'sky.hdr'));
      const inp=document.querySelector("input[aria-label='Choose an HDRI file']"); inp.files=dt.files;
      inp.dispatchEvent(new Event('change',{bubbles:true}));""", b64)
    wait_text('Added sky.hdr', 30); wait_text('Rotate'); wait_text('Add the lighting preset too')
    time.sleep(2); shot('31-hdri')
    d.find_element(By.XPATH, "//button[normalize-space(.)='Render picture' and not(@disabled)]").click()
    wait_text('Your render', 60)
    # the sky from the HDRI is at the top of the picture: blue-ish, not the studio's dark grey
    px = d.execute_async_script("""const done=arguments[0]; const i=document.querySelector('img[alt="Rendered player"]');
      const c=document.createElement('canvas'); c.width=i.naturalWidth; c.height=i.naturalHeight; const g=c.getContext('2d'); g.drawImage(i,0,0);
      done([...g.getImageData(8,8,1,1).data]);""")
    assert px[2] > 120 and px[2] > px[0], px
    shot('32-hdri-result')
    click_css("button[aria-label='Close']")
    # it's still there after a reload
    d.refresh(); time.sleep(1); nav('Render'); wait_text('sky', 20); wait_text('Rotate', 20)
    d.find_element(By.CSS_SELECTOR, "button[aria-label='Remove sky.hdr']").click()
    wait(lambda: 'Rotate' not in body(), 10, msg='HDRI removed')

@step('restart_persist')
def _():
    d.refresh(); wait_text('Old School', 15); wait_text('Test Fabric', 15)
    shot('22-after-reload')

d.quit()
print('\n=== RESULTS ===')
for r in results: print(f'{r[1]:4}  {r[0]:22} {r[2]:6}s  {r[3]}')
