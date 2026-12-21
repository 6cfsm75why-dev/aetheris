import React, { useState, useEffect } from 'react';
import { call, on, errText } from '../api';
import { I, cx, Card, Btn, SectionTitle, Field, inputCls, Toggle, Range, Badge } from '../ui';

export default function SettingsView({ ctx }) {
  const [s, setS] = useState(ctx.settings);
  const [playit, setPlayit] = useState(null);
  const [linking, setLinking] = useState(false);
  const [showKey, setShowKey] = useState(false);
  useEffect(() => { if (!s && ctx.settings) setS(ctx.settings); }, [ctx.settings]);
  useEffect(() => {
    call('playit_status').then(setPlayit).catch(() => {});
    const un = on('tunnel', (e) => {
      if (e.state === 'linked') { setLinking(false); call('playit_status').then(setPlayit); ctx.toast('playit.gg account linked', 'success'); }
      if (e.state === 'error' && !e.id) { setLinking(false); ctx.toast(e.message, 'error'); }
    });
    return () => { un.then((u) => u()); };
  }, []);
  if (!s) return null;
  const dirty = JSON.stringify(s) !== JSON.stringify(ctx.settings);
  const save = async () => { try { const n = await call('settings_set', { settings: s }); ctx.setSettings(n); setS(n); ctx.toast('Settings saved', 'success'); } catch (e) { ctx.toast(errText(e), 'error'); } };
  return (
    <div className="mx-auto max-w-[900px] space-y-5 p-5 md:p-7">
      <Card className="p-5">
        <SectionTitle icon={I.KeyRound} right={s.ms_client_id ? <Badge className="bg-cyan-500/15 text-cyan-300 ring-cyan-400/30">Custom app</Badge> : <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">Built in</Badge>}>Microsoft sign-in</SectionTitle>
        <p className="mb-4 text-[13px] leading-relaxed text-slate-400">Aetheris signs you in through its own Azure app, so there's nothing to set up. Sign-in starts working once Mojang approves the app; until then Microsoft accounts get a "403" error.</p>
        <details className="group">
          <summary className="cursor-pointer select-none text-[13px] font-semibold text-slate-300 hover:text-white">Advanced: use a different Azure app</summary>
          <p className="mb-3 mt-2 text-[12px] text-slate-500">Only for developers testing their own app. It needs personal accounts, <b>Allow public client flows</b> on, and Mojang approval via <button className="text-emerald-300 hover:underline" onClick={() => call('open_url', { url: 'https://aka.ms/mce-reviewappid' })}>their form</button>. Leave empty to use Aetheris's app.</p>
          <Field label="Azure Application (client) ID" htmlFor="set-cid"><input id="set-cid" value={s.ms_client_id} onChange={(e) => setS({ ...s, ms_client_id: e.target.value })} placeholder="Leave empty to use Aetheris's app" className={cx(inputCls, 'font-mono')} /></Field>
        </details>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={I.Globe} right={playit?.linked ? <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">Linked</Badge> : <Badge className="bg-white/5 text-slate-400 ring-white/10">Not linked</Badge>}>playit.gg (let friends join)</SectionTitle>
        <p className="mb-4 text-[13px] text-slate-400">Link a free playit.gg account once. Aetheris then creates a tunnel for each server, so friends can join without port forwarding.</p>
        {playit?.linked ? <Btn variant="danger" onClick={async () => { await call('playit_unlink'); setPlayit(await call('playit_status')); }}><I.Unlink size={14} />Unlink playit.gg</Btn>
          : <Btn variant="primary" disabled={linking} onClick={async () => { setLinking(true); try { await call('playit_link'); } catch (e) { setLinking(false); ctx.toast(errText(e), 'error'); } }}>{linking ? <><I.LoaderCircle size={14} className="animate-spin" />Approve Aetheris in your browser…</> : <><I.Link size={14} />Link playit.gg account</>}</Btn>}
      </Card>

      <Card className="p-5">
        <SectionTitle icon={I.Library}>CurseForge (optional)</SectionTitle>
        <p className="mb-4 text-[13px] text-slate-400">Modrinth works without setup. To also search CurseForge, get a free API key at <button className="text-emerald-300 hover:underline" onClick={() => call('open_url', { url: 'https://console.curseforge.com/' })}>console.curseforge.com</button>. It stays on this PC.</p>
        <Field label="CurseForge API key" htmlFor="set-cf"><div className="relative"><input id="set-cf" type={showKey ? 'text' : 'password'} value={s.curseforge_key} onChange={(e) => setS({ ...s, curseforge_key: e.target.value })} placeholder="$2a$10$…" className={cx(inputCls, 'pr-10 font-mono')} autoComplete="off" /><button onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white" aria-label="Show key">{showKey ? <I.EyeOff size={15} /> : <I.Eye size={15} />}</button></div></Field>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={I.Camera} right={s.selfie ? <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">On</Badge> : <Badge className="bg-white/5 text-slate-400 ring-white/10">Off</Badge>}>Selfie mode</SectionTitle>
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex-1"><div className="text-[13px] font-semibold text-white">Selfie mode in game</div><div className="text-[11px] leading-relaxed text-slate-500">Turns the camera round to face you with your arm held out, like a phone selfie. Works on Vanilla, Fabric and Quilt instances, Minecraft 1.20.1 and newer. Photos go in the instance's screenshots folder.</div></div>
            <Toggle on={s.selfie} onChange={(v) => setS({ ...s, selfie: v })} label="Selfie mode" />
          </div>
          <div className={cx('flex items-center gap-3', !s.selfie && 'pointer-events-none opacity-40')}>
            <label htmlFor="set-selfie-key" className="flex-1 text-[13px] font-semibold text-slate-300">Key to open it</label>
            <select id="set-selfie-key" value={s.selfie_key} onChange={(e) => setS({ ...s, selfie_key: e.target.value })} className={cx(inputCls, 'w-32')}>
              {['F6', 'F7', 'F8', 'F9', 'F10', 'F12', 'INSERT', 'HOME', 'END', 'PAGEUP', 'PAGEDOWN', 'J', 'K', 'U', 'Y', 'Z'].map((k) => <option key={k} value={k}>{k === 'PAGEUP' ? 'Page Up' : k === 'PAGEDOWN' ? 'Page Down' : k[0] + k.slice(1).toLowerCase()}</option>)}
            </select>
          </div>
          <div className={cx('grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-xl bg-ink-950/60 p-3.5 text-[12px] text-slate-400 ring-1 ring-white/[0.06] sm:grid-cols-3', !s.selfie && 'opacity-40')}>
            {[[s.selfie_key, 'Open or close'], ['Arrow keys', 'Move the camera'], ['Shift + ↑ ↓', 'Closer or further'], ['Shift + ← →', 'Turn around you'], ['Page Up / Down', 'Tilt'], [', and .', 'Change pose'], ['G', 'Grid'], ['H', 'Hide the hints'], ['R', 'Reset the camera'], ['Enter', 'Take photo'], ['Mouse', 'Turn your head']].map(([k, t]) => (
              <div key={t} className="flex items-center gap-2"><kbd className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] text-slate-200 ring-1 ring-white/10">{k}</kbd>{t}</div>
            ))}
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={I.SlidersHorizontal}>Launcher</SectionTitle>
        <div className="space-y-5">
          <div className="flex items-center gap-3"><div className="flex-1"><div className="text-[13px] font-semibold text-white">Keep Aetheris open while playing</div><div className="text-[11px] text-slate-500">Off minimises the launcher when the game starts</div></div><Toggle on={s.keep_open} onChange={(v) => setS({ ...s, keep_open: v })} label="Keep open" /></div>
          <div><div className="mb-2 flex justify-between text-[13px]"><span className="font-semibold text-slate-300">Default memory for new instances</span><span className="font-mono text-emerald-300">{s.default_ram} GB</span></div><Range value={s.default_ram} min={2} max={Math.max(4, Math.round(ctx.sys.total_gb) - 2)} onChange={(v) => setS({ ...s, default_ram: v })} /></div>
          <div className="flex flex-wrap items-center gap-2"><Btn onClick={() => call('open_path', { kind: 'data' })}><I.FolderOpen size={14} />Open data folder</Btn><span className="truncate font-mono text-[11px] text-slate-500">{ctx.sys.data_dir}</span></div>
        </div>
      </Card>

      <div className="sticky bottom-4 flex items-center justify-between rounded-2xl border border-white/10 bg-ink-900/90 p-3 backdrop-blur-xl">
        <span className="text-xs text-slate-500">Aetheris {ctx.sys.version} · {ctx.sys.os}</span>
        <div className="flex gap-2"><Btn variant="subtle" disabled={!dirty} onClick={() => setS(ctx.settings)}>Revert</Btn><Btn variant="primary" disabled={!dirty} onClick={save}><I.Save size={14} />Save settings</Btn></div>
      </div>
    </div>
  );
}
