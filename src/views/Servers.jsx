import React, { useState, useEffect, useRef } from 'react';
import { call, on, errText, loaderName, timeAgo, pickSave } from '../api';
import { I, cx, Card, Btn, Badge, LoaderBadge, Ring, Spark, SectionTitle, Toggle, Segmented, Range, Modal, Confirm, Field, inputCls, CopyBtn, PixelHead, LogViewer, Empty } from '../ui';

const STATUS_STYLE = {
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30', starting: 'bg-amber-500/15 text-amber-300 ring-amber-400/30',
  stopping: 'bg-amber-500/15 text-amber-300 ring-amber-400/30', offline: 'bg-slate-500/15 text-slate-400 ring-slate-400/20',
  'not-installed': 'bg-cyan-500/15 text-cyan-300 ring-cyan-400/30',
};
const STATUS_LABEL = { online: 'Online', starting: 'Starting', stopping: 'Stopping', offline: 'Offline', 'not-installed': 'Installing' };

export default function Servers({ ctx }) {
  const [activeId, setActiveId] = useState(ctx.servers[0]?.id || null);
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (!activeId && ctx.servers[0]) setActiveId(ctx.servers[0].id); if (activeId && !ctx.servers.some((s) => s.id === activeId)) setActiveId(ctx.servers[0]?.id || null); }, [ctx.servers]);
  const s = ctx.servers.find((x) => x.id === activeId);
  return (
    <div className="mx-auto max-w-[1400px] p-5 md:p-7">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        {ctx.servers.length > 0 && (
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-ink-900/80 p-1 ring-1 ring-white/[0.06]">
            {ctx.servers.map((x) => (
              <button key={x.id} onClick={() => setActiveId(x.id)} className={cx('flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition', x.id === activeId ? 'bg-ink-700 text-white' : 'text-slate-400 hover:text-white')}>
                <span className={cx('h-2 w-2 rounded-full', x.status === 'online' ? 'bg-emerald-400' : ['starting', 'stopping'].includes(x.status) ? 'bg-amber-400' : 'bg-slate-600')} />{x.name}
              </button>
            ))}
          </div>
        )}
        <Btn variant="primary" onClick={() => setCreating(true)}><I.Plus size={15} />New server</Btn>
      </div>
      {!s ? <Empty icon={I.Server} title="Host your own server" body="Create a server from scratch or from one of your instances. Aetheris downloads it, runs it and gives you an address friends can join."
        action={<Btn variant="primary" onClick={() => setCreating(true)}><I.Plus size={15} />Create a server</Btn>} />
        : <Dashboard key={s.id} ctx={ctx} s={s} />}
      {creating && <NewServerModal ctx={ctx} onClose={() => setCreating(false)} onCreated={(id) => setActiveId(id)} />}
    </div>
  );
}

function Dashboard({ ctx, s }) {
  const [logs, setLogs] = useState([]);
  const [hist, setHist] = useState(() => Array(40).fill(0));
  const [eula, setEula] = useState(false);
  const [del, setDel] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const buf = useRef([]);
  const online = s.status === 'online', busy = ['starting', 'stopping'].includes(s.status) || restarting;
  const running = online || busy;
  const installTask = Object.values(ctx.tasks).filter((t) => t.kind === 'server' && t.target === s.id).slice(-1)[0];

  useEffect(() => {
    call('server_logs', { id: s.id }).then(setLogs).catch(() => {});
    const un = on('server-log', (l) => { if (l.instance === s.id) buf.current.push(l); });
    const t = setInterval(() => { if (buf.current.length) { const b = buf.current; buf.current = []; setLogs((x) => [...x, ...b].slice(-5000)); } }, 200);
    return () => { un.then((u) => u()); clearInterval(t); };
  }, [s.id]);
  useEffect(() => { setHist((h) => [...h.slice(1), running ? s.cpu : 0]); }, [s.cpu, s.uptime_ms, s.status]);

  const start = async () => {
    try { await call('server_start', { id: s.id }); ctx.refreshServers(); }
    catch (e) { const m = errText(e); if (m === 'EULA') setEula(true); else ctx.toast(m, 'error'); }
  };
  const stop = async () => { try { await call('server_stop', { id: s.id }); ctx.refreshServers(); } catch (e) { ctx.toast(errText(e), 'error'); } };
  const restart = async () => {
    setRestarting(true);
    try {
      await call('server_stop', { id: s.id });
      for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 500)); const v = await call('server_get', { id: s.id }); if (v.status === 'offline') break; }
      await call('server_start', { id: s.id });
    } catch (e) { ctx.toast(errText(e), 'error'); } finally { setRestarting(false); ctx.refreshServers(); }
  };
  const cmd = (c) => call('server_command', { id: s.id, command: c }).catch((e) => ctx.toast(errText(e), 'error'));
  const tps = s.mspt != null ? Math.min(20, 1000 / Math.max(s.mspt, 0.01)) : null;
  const maxPlayers = Number(s.max_players) || 10;
  const up = Math.floor(s.uptime_ms / 60000);
  const instFrom = ctx.instances.find((i) => i.id === s.instance_from);

  return (
    <>
      <Card className="relative mb-5 overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full blur-3xl" style={{ background: online ? 'rgba(16,185,129,.18)' : 'rgba(100,116,139,.12)' }} />
        <div className="relative flex flex-wrap items-center gap-5">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-600 ring-1 ring-white/15"><I.Server size={26} className="text-white" /></div>
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-2xl font-extrabold text-white">{s.name}</h2>
              <Badge className={STATUS_STYLE[s.status] || STATUS_STYLE.offline}>{online && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 pulse-dot" />}{busy && <I.LoaderCircle size={11} className="animate-spin" />}{restarting ? 'Restarting' : STATUS_LABEL[s.status] || s.status}</Badge></div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-400"><span className="flex items-center gap-1.5"><LoaderBadge loader={s.loader} />{s.loader_version && <span className="font-mono text-[11px]">{s.loader_version}</span>}</span><span className="font-mono">MC {s.mc}</span><span className="font-mono">port {s.port}</span><span>{s.ram} GB</span>{s.mod_count > 0 && <span>{s.mod_count} mods</span>}{online && <span>Up {Math.floor(up / 60)}h {up % 60}m</span>}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn variant="subtle" onClick={() => call('open_path', { kind: 'server', id: s.id })} title="Open server folder"><I.FolderOpen size={15} /></Btn>
            {!running && <Btn variant="subtle" onClick={() => setDel(true)} title="Delete server"><I.Trash2 size={15} /></Btn>}
            {running ? <><Btn onClick={restart} disabled={busy}><I.RotateCcw size={14} />Restart</Btn><Btn variant="danger" onClick={stop} disabled={busy}><I.Power size={14} />Stop</Btn></>
              : <Btn variant="primary" className="px-5" onClick={start} disabled={!s.installed}><I.Play size={14} fill="currentColor" />Start server</Btn>}
          </div>
        </div>
        {!s.installed && (
          <div className="relative mt-4 rounded-xl bg-ink-950/60 p-3 ring-1 ring-white/[0.06]">
            {installTask?.state === 'error' ? <div className="flex items-center gap-3 text-sm text-rose-300"><I.CircleX size={16} /><span className="flex-1">{installTask.error}</span><Btn onClick={() => call('server_install', { id: s.id }).catch((e) => ctx.toast(errText(e), 'error'))}><I.RefreshCw size={14} />Retry</Btn></div>
              : <><div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-cyan-200">Installing server files</span><span className="font-mono text-slate-500">{installTask?.detail}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-ink-700"><div className={cx('h-full rounded-full', installTask?.total ? 'bg-cyan-400' : 'shimmer bg-cyan-400/40')} style={{ width: installTask?.total ? (installTask.done / installTask.total) * 100 + '%' : '100%' }} /></div></>}
          </div>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4"><Ring value={running ? s.cpu : 0} max={100} label="CPU" sub={running ? `${Math.round(s.cpu)}%` : '—'} color="#10B981" /></Card>
            <Card className="p-4"><Ring value={s.ram_gb} max={s.ram} label={`RAM of ${s.ram} GB`} sub={running ? `${s.ram_gb.toFixed(1)}G` : '—'} color="#06B6D4" /></Card>
            <Card className="p-4"><Ring value={s.players.length} max={maxPlayers} label="Players" sub={`${s.players.length}/${maxPlayers}`} color="#A78BFA" /></Card>
            <Card className="p-4"><Ring value={tps ?? 0} max={20} label={tps != null ? 'Ticks per second' : 'TPS'} sub={online ? (tps != null ? tps.toFixed(1) : s.lag ? 'Lagging' : '—') : '—'} color={tps != null && tps < 18 ? '#F59E0B' : '#34D399'} /></Card>
          </div>
          <Card className="px-4 pb-2 pt-3"><div className="flex items-center justify-between text-xs font-semibold text-slate-400"><span>CPU, recent</span><span className="font-mono text-slate-500">{online ? 'live' : 'idle'}{s.mspt != null && ` · ${s.mspt.toFixed(1)} ms/tick`}</span></div><Spark data={hist} /></Card>
          <div className="h-[440px]"><ServerConsole s={s} logs={logs} onCommand={cmd} onClear={() => setLogs([])} /></div>
          <Card className="p-4">
            <SectionTitle icon={I.Users} right={<span className="font-mono text-xs text-slate-500">{s.players.length} online</span>}>Players</SectionTitle>
            {s.players.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">{online ? 'Nobody is online yet. Share your address.' : 'Start the server to see players.'}</p> : (
              <div className="grid gap-2 sm:grid-cols-2">
                {s.players.map((p) => (
                  <div key={p.name} className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-2.5 ring-1 ring-white/[0.05]">
                    <PixelHead name={p.name} size={34} />
                    <div className="min-w-0 flex-1"><div className="flex items-center gap-1.5 truncate text-sm font-bold text-white">{p.name}{p.op && <I.Crown size={13} className="text-amber-300" />}</div><div className="text-[11px] text-slate-500">joined {timeAgo(p.joined)}</div></div>
                    <Btn variant="subtle" className="px-2 py-1.5 text-xs" onClick={() => cmd(`${p.op ? 'deop' : 'op'} ${p.name}`)}>{p.op ? 'Deop' : 'Op'}</Btn>
                    <Btn variant="danger" className="px-2 py-1.5 text-xs" onClick={() => cmd(`kick ${p.name}`)}>Kick</Btn>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-5">
          <TunnelCard ctx={ctx} s={s} />
          <SettingsCard ctx={ctx} s={s} running={running} />
          <WhitelistCard ctx={ctx} s={s} />
          {instFrom && (
            <Card className="p-5">
              <SectionTitle icon={I.RefreshCw}>Give friends the same mods</SectionTitle>
              <p className="mb-3 text-[13px] text-slate-400">Export {instFrom.name} as a .mrpack. Friends import it in Aetheris (or any Modrinth-compatible launcher) and get the exact same mods.</p>
              <Btn className="w-full" onClick={async () => { const dest = await pickSave(`${instFrom.name.replace(/[^\w\- ]/g, '')}.mrpack`, [{ name: 'Modrinth modpack', extensions: ['mrpack'] }]); if (!dest) return; try { ctx.toast(await call('mrpack_export', { id: instFrom.id, dest }), 'success'); } catch (e) { ctx.toast(errText(e), 'error'); } }}><I.Share2 size={14} />Export modpack file</Btn>
            </Card>
          )}
        </div>
      </div>
      {eula && (
        <Modal title="Minecraft EULA" onClose={() => setEula(false)} width={520}
          footer={<><Btn variant="subtle" onClick={() => setEula(false)}>Cancel</Btn><Btn variant="primary" onClick={async () => { await call('server_accept_eula', { id: s.id }); setEula(false); await ctx.refreshServers(); start(); }}><I.Check size={14} />I agree, start the server</Btn></>}>
          <p className="text-[14px] leading-relaxed text-slate-300">To run a Minecraft server you must agree to the Minecraft End User License Agreement. Aetheris won't accept it for you.</p>
          <Btn className="mt-4" onClick={() => call('open_url', { url: 'https://aka.ms/MinecraftEULA' })}><I.ExternalLink size={14} />Read the EULA</Btn>
        </Modal>
      )}
      {del && <Confirm title={`Delete ${s.name}?`} danger confirmLabel="Delete permanently" onClose={() => setDel(false)} body={<>This deletes the server folder, including its <b>world</b>. It can't be undone.</>}
        onConfirm={async () => { try { await call('server_delete', { id: s.id }); ctx.refreshServers(); } catch (e) { ctx.toast(errText(e), 'error'); } }} />}
    </>
  );
}

function ServerConsole({ s, logs, onCommand, onClear }) {
  const [cmd, setCmd] = useState('');
  const [hist, setHist] = useState([]);
  const [hi, setHi] = useState(-1);
  const submit = (e) => { e.preventDefault(); if (!cmd.trim()) return; onCommand(cmd.trim()); setHist([cmd.trim(), ...hist].slice(0, 40)); setHi(-1); setCmd(''); };
  const key = (e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); const n = Math.min(hist.length - 1, hi + 1); if (hist[n]) { setHi(n); setCmd(hist[n]); } }
    if (e.key === 'ArrowDown') { e.preventDefault(); const n = hi - 1; setHi(n); setCmd(n >= 0 ? hist[n] : ''); }
    if (e.key === 'Tab') { e.preventDefault(); const cmds = ['help', 'list', 'say ', 'op ', 'deop ', 'kick ', 'ban ', 'pardon ', 'time set ', 'weather ', 'gamemode ', 'difficulty ', 'whitelist ', 'tp ', 'give ', 'save-all', 'stop', 'tick query', 'seed']; const m = cmds.find((c) => c.startsWith(cmd)); if (m) setCmd(m); }
  };
  const online = s.status === 'online' || s.status === 'starting';
  return (
    <LogViewer lines={logs} onClear={onClear} empty="Server output appears here when it starts."
      footer={<form onSubmit={submit} className="flex items-center gap-2 border-t border-white/[0.06] bg-white/[0.02] px-3 py-2">
        <I.ChevronRight size={15} className="text-emerald-400" />
        <input id="srv-cmd" value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={key} disabled={!online} placeholder={online ? 'Type a server command: help, list, say hi, time set night…' : 'Start the server to send commands'} className="flex-1 bg-transparent font-mono text-[13px] text-white placeholder:text-slate-600 focus:outline-none" autoComplete="off" spellCheck="false" />
        <button type="submit" disabled={!online} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-white/5 hover:text-emerald-300 disabled:opacity-30" aria-label="Send command"><I.Send size={14} /></button>
      </form>} />
  );
}

function TunnelCard({ ctx, s }) {
  const [provider, setProvider] = useState(s.tunnel?.provider || 'playit');
  const [phase, setPhase] = useState(s.tunnel?.enabled ? 'live' : 'off');
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const [playit, setPlayit] = useState(null);
  const [linking, setLinking] = useState(false);
  useEffect(() => {
    call('playit_status').then(setPlayit).catch(() => {});
    const un = on('tunnel', (e) => {
      if (e.state === 'linked') { setLinking(false); call('playit_status').then(setPlayit); }
      if (e.id && e.id !== s.id) return;
      if (e.state === 'connecting') { setPhase('connecting'); setStep(e.step); }
      if (e.state === 'error' && e.id) { setPhase('off'); setErr(e.message); }
      if (e.state === 'error' && !e.id) setLinking(false);
    });
    return () => { un.then((u) => u()); };
  }, [s.id]);
  useEffect(() => { if (s.tunnel?.enabled) setPhase('live'); }, [s.tunnel?.enabled]);
  const toggle = async (onv) => {
    setErr('');
    if (!onv) { try { await call('tunnel_disable', { id: s.id }); setPhase('off'); ctx.refreshServers(); } catch (e) { ctx.toast(errText(e), 'error'); } return; }
    setPhase('connecting'); setStep('Starting');
    try { await call('tunnel_enable', { id: s.id, provider }); setPhase('live'); ctx.refreshServers(); ctx.toast('Your server address is live', 'success'); }
    catch (e) { setPhase('off'); setErr(errText(e)); }
  };
  const providers = { playit: { name: 'playit.gg', sub: 'Free tunnel, works on any network', icon: I.Globe }, upnp: { name: 'UPnP', sub: 'Opens a port on your router; shows your home IP', icon: I.Router } };
  const needLink = provider === 'playit' && playit && !playit.linked;
  return (
    <Card className="p-5">
      <SectionTitle icon={I.Globe} right={<Toggle on={phase !== 'off'} disabled={phase === 'connecting' || needLink} onChange={toggle} label="Public address" id="tunnel-toggle" />}>Let friends join</SectionTitle>
      <p className="mb-4 text-[13px] text-slate-400">No port forwarding needed. Aetheris creates an address you can share.</p>
      <div className="mb-4 grid gap-2">
        {Object.entries(providers).map(([k, p]) => (
          <button key={k} disabled={phase !== 'off'} onClick={() => setProvider(k)} className={cx('flex items-center gap-3 rounded-lg p-2.5 text-left ring-1 transition disabled:cursor-not-allowed', provider === k ? 'bg-cyan-500/10 ring-cyan-400/40' : 'ring-white/[0.06] hover:bg-white/[0.03]', phase !== 'off' && provider !== k && 'opacity-40')}>
            <p.icon size={16} className={provider === k ? 'text-cyan-300' : 'text-slate-500'} />
            <div className="flex-1"><div className="text-[13px] font-bold text-white">{p.name}</div><div className="text-[11px] text-slate-500">{p.sub}</div></div>
            {k === 'playit' && <Badge className="bg-emerald-500/10 text-emerald-300 ring-emerald-400/25">Recommended</Badge>}
          </button>
        ))}
      </div>
      {needLink && <div className="mb-3 rounded-lg bg-ink-950/60 p-3 text-xs text-slate-400 ring-1 ring-white/[0.06]">Link a free playit.gg account first (one time).<Btn variant="primary" className="mt-2 w-full" disabled={linking} onClick={async () => { setLinking(true); try { await call('playit_link'); } catch (e) { setLinking(false); ctx.toast(errText(e), 'error'); } }}>{linking ? <><I.LoaderCircle size={14} className="animate-spin" />Approve in your browser…</> : <><I.Link size={14} />Link playit.gg</>}</Btn></div>}
      {phase === 'connecting' && <div className="flex items-center gap-2.5 rounded-lg bg-ink-950/70 p-3 font-mono text-xs text-cyan-300 ring-1 ring-cyan-400/20"><I.LoaderCircle size={14} className="animate-spin" />{step}…</div>}
      {phase === 'live' && s.tunnel?.address && (
        <div className="fade-up rounded-xl bg-gradient-to-br from-emerald-500/15 to-cyan-500/10 p-4 ring-1 ring-emerald-400/30">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400 pulse-dot" />Server address</div>
          <div className="break-all font-mono text-[15px] font-semibold text-white">{s.tunnel.address}</div>
          <div className="mt-3 flex flex-wrap items-center gap-2"><CopyBtn text={s.tunnel.address} label="Copy address" /><span className="text-[11px] text-slate-400">via {providers[s.tunnel.provider]?.name}</span></div>
          {s.status !== 'online' && <p className="mt-2 text-[11px] text-amber-300">Start the server so friends can connect.</p>}
        </div>
      )}
      {phase === 'off' && !err && <div className="rounded-lg bg-ink-950/50 p-3 text-xs text-slate-500">Off. Players on your home network can join using this PC's local IP and port {s.port}.</div>}
      {err && <div className="rounded-lg bg-rose-500/10 p-3 text-xs text-rose-200 ring-1 ring-rose-400/25">{err}</div>}
    </Card>
  );
}

const PROP_DEFAULTS = { 'max-players': '10', difficulty: 'normal', gamemode: 'survival', 'view-distance': '10', pvp: 'true', 'white-list': 'false', 'online-mode': 'true', 'enable-command-block': 'false', motd: '' };

function SettingsCard({ ctx, s, running }) {
  const [props, setProps] = useState(null);
  const [orig, setOrig] = useState(null);
  const [ram, setRam] = useState(s.ram);
  const load = () => call('server_properties', { id: s.id }).then((p) => { const v = { ...PROP_DEFAULTS, ...p }; setProps(v); setOrig(v); }).catch(() => {});
  useEffect(() => { load(); setRam(s.ram); }, [s.id]);
  if (!props) return null;
  const set = (k, v) => setProps({ ...props, [k]: String(v) });
  const dirty = JSON.stringify(props) !== JSON.stringify(orig) || ram !== s.ram;
  const vd = Number(props['view-distance']) || 10;
  const save = async () => {
    try { await call('server_set_properties', { id: s.id, props, ram, name: null }); setOrig(props); ctx.refreshServers(); ctx.toast(running ? 'Saved. Restart the server to apply everything.' : 'Settings saved', 'success'); }
    catch (e) { ctx.toast(errText(e), 'error'); }
  };
  const bool = (k) => props[k] === 'true';
  return (
    <Card className="p-5">
      <SectionTitle icon={I.SlidersHorizontal} right={dirty && <Badge className="bg-amber-500/10 text-amber-300 ring-amber-400/25">Unsaved</Badge>}>Server settings</SectionTitle>
      <div className="space-y-5">
        <div><div className="mb-2 flex justify-between text-[13px]"><label htmlFor="cfg-max" className="font-semibold text-slate-300">Max players</label><span className="font-mono text-emerald-300">{props['max-players']}</span></div><Range id="cfg-max" value={Number(props['max-players']) || 10} min={1} max={100} onChange={(v) => set('max-players', v)} /></div>
        <div><div className="mb-2 flex justify-between text-[13px]"><label htmlFor="cfg-vd" className="font-semibold text-slate-300">View distance</label><span className="font-mono text-emerald-300">{vd} chunks</span></div><Range id="cfg-vd" value={vd} min={3} max={32} color={vd > 16 ? '#F59E0B' : '#10B981'} onChange={(v) => set('view-distance', v)} />{vd > 16 && <p className="mt-1.5 text-[11px] text-amber-300">Above 16 chunks costs a lot of server CPU.</p>}</div>
        <div><div className="mb-2 flex justify-between text-[13px]"><label htmlFor="cfg-ram" className="font-semibold text-slate-300">Server memory</label><span className="font-mono text-emerald-300">{ram} GB</span></div><Range id="cfg-ram" value={ram} min={1} max={Math.max(2, Math.round(ctx.sys.total_gb) - 2)} onChange={setRam} /></div>
        <div><div className="mb-2 text-[13px] font-semibold text-slate-300">Difficulty</div><Segmented value={props.difficulty} onChange={(v) => set('difficulty', v)} options={['peaceful', 'easy', 'normal', 'hard']} size="sm" /></div>
        <div><div className="mb-2 text-[13px] font-semibold text-slate-300">Default game mode</div><Segmented value={props.gamemode} onChange={(v) => set('gamemode', v)} options={['survival', 'creative', 'adventure', 'spectator']} size="sm" /></div>
        <Field label="Server message (MOTD)" htmlFor="cfg-motd"><input id="cfg-motd" className={inputCls} value={props.motd} onChange={(e) => set('motd', e.target.value)} /></Field>
        <div className="divide-y divide-white/[0.05] rounded-xl bg-ink-950/50 ring-1 ring-white/[0.05]">
          {[['pvp', 'PvP', 'Players can damage each other'], ['white-list', 'Whitelist', 'Only listed players can join'], ['online-mode', 'Online mode', 'Verify accounts with Microsoft (keep on)'], ['enable-command-block', 'Command blocks', 'Allow command blocks to run']].map(([k, t, d]) => (
            <div key={k} className="flex items-center gap-3 px-3.5 py-3"><div className="flex-1"><div className="text-[13px] font-semibold text-white">{t}</div><div className="text-[11px] text-slate-500">{d}</div></div><Toggle on={bool(k)} onChange={(v) => set(k, v)} label={t} id={'cfg-' + k} /></div>
          ))}
        </div>
        <div className="flex gap-2"><Btn variant="primary" className="flex-1" disabled={!dirty} onClick={save}><I.Save size={14} />Save settings</Btn><Btn disabled={!dirty} onClick={() => { setProps(orig); setRam(s.ram); }}>Revert</Btn></div>
      </div>
    </Card>
  );
}

function WhitelistCard({ ctx, s }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async (n, add) => { setBusy(true); try { await call('server_whitelist', { id: s.id, name: n, add }); setName(''); ctx.refreshServers(); } catch (e) { ctx.toast(errText(e), 'error'); } finally { setBusy(false); } };
  return (
    <Card className="p-5">
      <SectionTitle icon={I.ShieldCheck}>Whitelist</SectionTitle>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) change(name.trim(), true); }} className="mb-3 flex gap-2"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Player name" className={inputCls} /><Btn type="submit" variant="primary" disabled={busy || !name.trim()}><I.Plus size={14} /></Btn></form>
      {s.whitelist.length === 0 ? <p className="text-xs text-slate-500">Nobody yet. Turn on Whitelist in settings to only allow these players.</p> : (
        <div className="flex flex-wrap gap-2">{s.whitelist.map((n) => <span key={n} className="flex items-center gap-1.5 rounded-lg bg-white/[0.04] py-1 pl-1 pr-2 text-xs font-semibold text-slate-200 ring-1 ring-white/[0.06]"><PixelHead name={n} size={18} />{n}<button onClick={() => change(n, false)} className="text-slate-500 hover:text-rose-300" aria-label={`Remove ${n}`}><I.X size={12} /></button></span>)}</div>
      )}
    </Card>
  );
}

function NewServerModal({ ctx, onClose, onCreated }) {
  const eligible = ctx.instances.filter((i) => i.loader !== 'quilt');
  const [from, setFrom] = useState(eligible[0]?.id || '');
  const [name, setName] = useState('');
  const [mc, setMc] = useState(ctx.mcVersions[0]?.id || '');
  const [loader, setLoader] = useState('vanilla');
  const used = ctx.servers.map((x) => x.port);
  let p = 25565; while (used.includes(p)) p++;
  const [port, setPort] = useState(p);
  const [ram, setRam] = useState(4);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inst = ctx.instances.find((i) => i.id === from);
  const create = async () => {
    setBusy(true); setErr('');
    try {
      const v = await call('server_create', { data: { name: name || (inst ? `${inst.name} server` : 'My server'), mc: inst ? inst.mc : mc, loader: inst ? inst.loader : loader, loader_version: inst ? inst.loader_version : '', port: Number(port), ram, instance_from: inst ? inst.id : null, icon: 'Server' } });
      await ctx.refreshServers(); onCreated(v.id); onClose();
      ctx.toast('Server created. Downloading its files…', 'success');
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Modal title="New server" sub="Aetheris downloads and runs it for you" onClose={onClose} busy={busy}
      footer={<><Btn variant="subtle" onClick={onClose} disabled={busy}>Cancel</Btn><Btn variant="primary" disabled={busy || (!inst && !mc)} onClick={create}>{busy ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.Server size={14} />}Create server</Btn></>}>
      {err && <div className="mb-4 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-200 ring-1 ring-rose-400/25">{err}</div>}
      <div className="space-y-5">
        <Field label="Base it on" htmlFor="ns-from" hint={inst ? `Copies ${inst.name}'s mods and config. Client-only mods like shaders and minimaps are switched off on the server.` : 'A plain server with the version you choose.'}>
          <select id="ns-from" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls}><option value="">Nothing (fresh server)</option>{eligible.map((i) => <option key={i.id} value={i.id}>{i.name} · {loaderName(i.loader)} {i.mc}</option>)}</select>
        </Field>
        <Field label="Name" htmlFor="ns-name"><input id="ns-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={inst ? `${inst.name} server` : 'My server'} /></Field>
        {!inst && (
          <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <Field label="Minecraft" htmlFor="ns-mc"><select id="ns-mc" value={mc} onChange={(e) => setMc(e.target.value)} className={cx(inputCls, 'font-mono')}>{ctx.mcVersions.map((v) => <option key={v.id}>{v.id}</option>)}</select></Field>
            <div><div className="mb-1.5 text-xs font-bold text-slate-400">Server type</div><Segmented value={loader} onChange={setLoader} options={['vanilla', 'fabric', 'neoforge', 'forge'].map((v) => ({ value: v, label: loaderName(v) }))} size="sm" /></div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <Field label="Port" htmlFor="ns-port"><input id="ns-port" type="number" min="1024" max="65535" className={cx(inputCls, 'font-mono')} value={port} onChange={(e) => setPort(e.target.value)} /></Field>
          <div><div className="mb-2 flex justify-between text-xs font-bold text-slate-400"><span>Memory</span><span className="font-mono text-emerald-300">{ram} GB</span></div><Range value={ram} min={1} max={Math.max(2, Math.round(ctx.sys.total_gb) - 2)} onChange={setRam} /></div>
        </div>
      </div>
    </Modal>
  );
}
