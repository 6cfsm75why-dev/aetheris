// Aetheris app shell: global state, backend events, sidebar, top bar, toasts and terminal drawer.
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { call, on, errText } from './api';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { I, cx, Badge, Btn, PlayerHead, InstIcon, LogViewer, Modal, Field, inputCls, CopyBtn, useOutside } from './ui';
import Home from './views/Home';
import Servers from './views/Servers';
import Browse from './views/Browse';
import ConsoleView from './views/Console';
import Tuner from './views/Tuner';
import SettingsView from './views/Settings';
// The Skins tab pulls in three.js, so it's only loaded when first opened.
const Skins = React.lazy(() => import('./views/Skins'));
const Capes = React.lazy(() => import('./views/Capes'));
const Render = React.lazy(() => import('./views/Render'));

const NAV = [
  { id: 'home', label: 'Library', icon: I.LayoutGrid },
  { id: 'servers', label: 'Servers', icon: I.Server },
  { id: 'browse', label: 'Browse', icon: I.Search },
  { id: 'skins', label: 'Skins', icon: I.Shirt },
  { id: 'capes', label: 'Capes', icon: I.Flag },
  { id: 'render', label: 'Render', icon: I.Camera },
  { id: 'console', label: 'Console', icon: I.SquareTerminal },
  { id: 'performance', label: 'Tuner', icon: I.Gauge },
];
const TITLES = { home: 'Library', servers: 'Server Studio', browse: 'Browse content', skins: 'Skins & wardrobe', capes: 'Capes', render: 'Render studio', console: 'Console & logs', performance: 'Performance & JVM tuner', settings: 'Settings' };

function Logo() {
  return (
    <svg viewBox="0 0 32 32" width="34" height="34" aria-label="Aetheris">
      <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#10B981" /><stop offset="1" stopColor="#06B6D4" /></linearGradient></defs>
      <path d="M16 2 L28 9 V23 L16 30 L4 23 V9 Z" fill="url(#lg)" opacity=".18" stroke="url(#lg)" strokeWidth="1.5" />
      <path d="M16 8 L22 19 H10 Z" fill="url(#lg)" /><path d="M16 19 V25" stroke="#06B6D4" strokeWidth="2" />
    </svg>
  );
}

class ErrorBoundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error(error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="m-6 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-6 text-rose-100">
        <div className="mb-2 text-lg font-bold">Something went wrong on this screen</div>
        <pre className="whitespace-pre-wrap font-mono text-xs text-rose-200/80">{String(this.state.error?.stack || this.state.error)}</pre>
        <button className="mt-4 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    );
  }
}

export default function App() {
  const [view, setView] = useState('home');
  const [sys, setSys] = useState({ total_gb: 8, used_gb: 0, cpu_count: 4 });
  const [settings, setSettings] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [instances, setInstances] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [games, setGames] = useState({}); // id -> {state, message, analysis, startedAt}
  const [logs, setLogs] = useState({});
  const [tasks, setTasks] = useState({});
  const [servers, setServers] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [drawer, setDrawer] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [mcVersions, setMcVersions] = useState([]);
  const [focus, setFocus] = useState({ browse: null, perf: null, console: null, explain: false });
  const logBuf = useRef({});
  const mainRef = useRef(null);

  const toast = useCallback((msg, kind = 'info', action) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, msg, kind, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 9000 : 5000);
  }, []);
  const notify = useCallback((n) => setNotifications((ns) => [{ id: Math.random().toString(36).slice(2), time: Date.now(), ...n }, ...ns].slice(0, 40)), []);

  const refreshInstances = useCallback(async () => {
    try {
      const list = await call('instances_list');
      setInstances(list);
      setSelectedId((s) => (s && list.some((i) => i.id === s) ? s : list[0]?.id || null));
    } catch (e) { toast(errText(e), 'error'); }
  }, []);
  const refreshServers = useCallback(async () => { try { setServers(await call('servers_list')); } catch {} }, []);
  const refreshAccounts = useCallback(async () => { try { setAccounts(await call('accounts_list')); } catch {} }, []);

  // initial load
  useEffect(() => {
    call('system_info').then(setSys).catch(() => {});
    call('settings_get').then(setSettings).catch(() => {});
    refreshAccounts();
    refreshInstances();
    refreshServers();
    call('mc_versions', { snapshots: false }).then(setMcVersions).catch(() => setMcVersions([]));
  }, []);

  // backend events
  useEffect(() => {
    const subs = [
      on('task', (t) => {
        setTasks((m) => ({ ...m, [t.id]: t }));
        if (t.state === 'done' && ['install', 'mod', 'pack', 'update', 'server'].includes(t.kind)) { refreshInstances(); refreshServers(); }
        if (t.state === 'done' && ['pack', 'update', 'java'].includes(t.kind)) notify({ icon: 'CircleCheck', title: t.name, body: 'Finished', tone: 'bg-emerald-500/10 text-emerald-300' });
        if (t.state === 'error') { notify({ icon: 'TriangleAlert', title: `${t.name} failed`, body: t.error, tone: 'bg-rose-500/10 text-rose-300' }); }
      }),
      on('game', (g) => {
        setGames((m) => ({ ...m, [g.id]: { ...g, startedAt: g.state === 'running' ? Date.now() : m[g.id]?.startedAt } }));
        if (['running', 'stopped', 'crashed', 'error'].includes(g.state)) refreshInstances();
        if (g.state === 'error') toast(g.message, 'error');
        if (g.state === 'crashed') {
          notify({ icon: 'TriangleAlert', title: 'Minecraft crashed', body: g.analysis?.title || `Exit code ${g.code}`, tone: 'bg-rose-500/10 text-rose-300' });
          toast(`Minecraft crashed: ${g.analysis?.title || 'see the console'}`, 'error', { label: 'Explain', fn: () => go('console', { console: g.id, explain: true }) });
        }
      }),
      on('game-log', (l) => { (logBuf.current[l.instance] ||= []).push(l); }),
      on('server', (s) => {
        refreshServers();
        if (s.status === 'online') notify({ icon: 'Server', title: 'Server online', body: 'Players can join now', tone: 'bg-emerald-500/10 text-emerald-300' });
        if (s.status === 'crashed') toast('The server stopped unexpectedly. Check its console.', 'error');
        if (s.status === 'error' && s.message) toast(s.message, 'error');
      }),
      on('server-player', (p) => notify({ icon: 'UserPlus', title: `${p.name} joined`, body: 'Your server', tone: 'bg-emerald-500/10 text-emerald-300' })),
    ];
    const flush = setInterval(() => {
      const buf = logBuf.current;
      const keys = Object.keys(buf);
      if (!keys.length) return;
      logBuf.current = {};
      setLogs((m) => {
        const n = { ...m };
        for (const k of keys) { const arr = (n[k] || []).concat(buf[k]); n[k] = arr.length > 8000 ? arr.slice(-6000) : arr; }
        return n;
      });
    }, 250);
    const sysT = setInterval(() => call('system_info').then(setSys).catch(() => {}), 2500);
    return () => { subs.forEach((p) => p.then((un) => un())); clearInterval(flush); clearInterval(sysT); };
  }, []);

  // poll servers while any are running or the Servers view is open
  const anyServerUp = servers.some((s) => ['online', 'starting', 'stopping'].includes(s.status));
  useEffect(() => {
    if (view !== 'servers' && !anyServerUp) return;
    const t = setInterval(refreshServers, 1500);
    return () => clearInterval(t);
  }, [view, anyServerUp]);

  useEffect(() => {
    const h = (e) => { if (e.key === '`' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); setDrawer((d) => !d); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, []);

  const go = (v, f = {}) => { setFocus((x) => ({ ...x, ...f })); setView(v); if (mainRef.current) mainRef.current.scrollTop = 0; };

  const loadLogs = useCallback(async (id) => {
    try { const l = await call('game_logs', { id }); setLogs((m) => ({ ...m, [id]: l })); } catch {}
  }, []);

  const launch = async (id) => {
    if (!accounts.some((a) => a.active)) { toast('Add a Minecraft account first.', 'info', { label: 'Sign in', fn: () => setSignIn(true) }); return; }
    setSelectedId(id);
    setGames((m) => ({ ...m, [id]: { state: 'installing', message: 'Checking game files' } }));
    try { await call('launch_instance', { id }); } catch (e) { setGames((m) => ({ ...m, [id]: { state: 'error', message: errText(e) } })); }
  };
  const stop = (id) => call('stop_instance', { id }).catch((e) => toast(errText(e), 'error'));

  const ctx = {
    view, go, sys, settings, setSettings, accounts, refreshAccounts, instances: instances || [], loaded: instances !== null, selectedId, setSelectedId,
    refreshInstances, games, logs, setLogs, loadLogs, tasks, servers, refreshServers, toast, notify, launch, stop, mcVersions, focus, setFocus,
    openSignIn: () => setSignIn(true),
  };

  const runningGame = Object.entries(games).find(([, g]) => g.state === 'running')?.[0];
  const drawerId = runningGame || selectedId;
  useEffect(() => { if (drawer && drawerId && !logs[drawerId]) loadLogs(drawerId); }, [drawer, drawerId]);

  return (
    <div className="flex h-screen overflow-clip bg-ink-950 text-slate-200">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(6,182,212,.07),transparent_50%),radial-gradient(ellipse_at_bottom_left,rgba(16,185,129,.06),transparent_50%)]" />
      {/* sidebar */}
      <aside className="relative flex w-[76px] shrink-0 flex-col items-center border-r border-white/[0.06] bg-ink-950/90 py-4">
        <Logo />
        <nav className="mt-6 flex flex-col gap-1.5">
          {NAV.map((n) => {
            const active = view === n.id;
            return (
              <button key={n.id} onClick={() => go(n.id)} title={n.label} className={cx('group relative flex h-14 w-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold transition', active ? 'bg-emerald-500/10 text-emerald-300' : 'text-slate-500 hover:bg-white/[0.04] hover:text-slate-200')}>
                {active && <span className="absolute -left-[11px] h-7 w-1 rounded-r bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,.9)]" />}
                <n.icon size={19} />{n.label}
                {n.id === 'servers' && anyServerUp && <span className="absolute right-2.5 top-2 h-2 w-2 rounded-full bg-emerald-400 pulse-dot" />}
                {n.id === 'console' && runningGame && <span className="absolute right-2.5 top-2 h-2 w-2 rounded-full bg-cyan-400" />}
              </button>
            );
          })}
        </nav>
        <div className="my-4 h-px w-8 bg-white/[0.08]" />
        <div className="flex flex-1 flex-col items-center gap-2 overflow-y-auto scroll-thin">
          {(instances || []).slice(0, 6).map((i) => (
            <button key={i.id} onClick={() => { setSelectedId(i.id); go('home'); }} title={i.name} className={cx('relative rounded-xl transition', selectedId === i.id ? 'ring-2 ring-emerald-400/80 ring-offset-2 ring-offset-ink-950' : 'opacity-70 hover:opacity-100')}>
              <InstIcon inst={i} size={38} />
              {games[i.id]?.state === 'running' && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-ink-950 bg-cyan-400" />}
            </button>
          ))}
        </div>
        <button onClick={() => go('settings')} title="Settings" className={cx('mt-2 flex h-12 w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold', view === 'settings' ? 'bg-emerald-500/10 text-emerald-300' : 'text-slate-500 hover:text-white')}><I.Settings size={18} />Settings</button>
      </aside>

      <div className="relative flex min-w-0 flex-1 flex-col overflow-clip">
        <TopBar ctx={ctx} title={TITLES[view]} sys={sys} tasks={tasks} setTasks={setTasks} notifications={notifications} setNotifications={setNotifications}
          drawer={drawer} setDrawer={setDrawer} runningGame={runningGame} />
        <main ref={mainRef} className={cx('relative flex-1 overflow-y-auto scroll-thin', view === 'console' && 'overflow-hidden', (view === 'skins' || view === 'capes' || view === 'render') && 'lg:overflow-hidden')}>
          <ErrorBoundary key={view}><div className="fade-up h-full">
            {view === 'home' && <Home ctx={ctx} />}
            {view === 'servers' && <Servers ctx={ctx} />}
            {view === 'browse' && <Browse ctx={ctx} />}
            {view === 'skins' && <React.Suspense fallback={<div className="grid h-full place-items-center text-slate-600"><I.LoaderCircle size={22} className="animate-spin" /></div>}><Skins ctx={ctx} /></React.Suspense>}
            {view === 'capes' && <React.Suspense fallback={<div className="grid h-full place-items-center text-slate-600"><I.LoaderCircle size={22} className="animate-spin" /></div>}><Capes ctx={ctx} /></React.Suspense>}
            {view === 'render' && <React.Suspense fallback={<div className="grid h-full place-items-center text-slate-600"><I.LoaderCircle size={22} className="animate-spin" /></div>}><Render ctx={ctx} /></React.Suspense>}
            {view === 'console' && <ConsoleView ctx={ctx} />}
            {view === 'performance' && <Tuner ctx={ctx} />}
            {view === 'settings' && <SettingsView ctx={ctx} />}
          </div></ErrorBoundary>
        </main>
        <div className={cx('absolute inset-x-0 bottom-0 z-20 border-t border-cyan-400/20 bg-ink-950/95 backdrop-blur-xl transition-transform duration-300', drawer ? 'translate-y-0' : 'invisible translate-y-full')} style={{ height: '42%' }}>
          <div className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-slate-300"><I.Terminal size={14} className="text-cyan-400" />{(instances || []).find((i) => i.id === drawerId)?.name || 'No instance'} · live log<span className="ml-2 font-mono font-normal text-slate-600">press ` to toggle</span><button onClick={() => setDrawer(false)} className="ml-auto text-slate-500 hover:text-white" aria-label="Close drawer"><I.ChevronDown size={16} /></button></div>
          <div className="h-[calc(100%-36px)] px-3 pb-3">{drawer && <LogViewer lines={logs[drawerId] || []} compact empty="Launch the game to see its log here." />}</div>
        </div>
      </div>

      {signIn && <SignInModal ctx={ctx} onClose={() => setSignIn(false)} />}

      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[380px] max-w-[calc(100vw-40px)] flex-col gap-2">
        {toasts.map((t) => {
          const [c, Ic] = { success: ['bg-emerald-500/15 text-emerald-300', I.CircleCheck], error: ['bg-rose-500/15 text-rose-300', I.CircleX], info: ['bg-cyan-500/15 text-cyan-300', I.Info] }[t.kind] || ['bg-cyan-500/15 text-cyan-300', I.Info];
          return (
            <div key={t.id} className="fade-up pointer-events-auto flex items-center gap-3 rounded-xl border border-white/10 bg-ink-900/95 p-3 shadow-2xl backdrop-blur-xl">
              <div className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg', c)}><Ic size={16} /></div>
              <div className="flex-1 text-[13px] font-medium text-slate-200">{t.msg}</div>
              {t.action && <Btn variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => { t.action.fn(); setToasts((ts) => ts.filter((x) => x.id !== t.id)); }}>{t.action.label}</Btn>}
              <button onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))} className="text-slate-500 hover:text-white" aria-label="Dismiss"><I.X size={14} /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TopBar({ ctx, title, sys, tasks, setTasks, notifications, setNotifications, drawer, setDrawer, runningGame }) {
  const [open, setOpen] = useState(null);
  const [offline, setOffline] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(null), !!open);
  const list = Object.values(tasks).reverse();
  const active = list.filter((t) => t.state === 'running');
  const unread = notifications.filter((n) => !n.read).length;
  const ramPct = sys.total_gb ? (sys.used_gb / sys.total_gb) * 100 : 0;
  const account = ctx.accounts.find((a) => a.active);
  return (
    <header ref={ref} data-tauri-drag-region className="relative z-30 flex h-14 shrink-0 select-none items-center gap-3 border-b border-white/[0.06] bg-ink-950/70 pl-5 backdrop-blur-xl">
      <h1 data-tauri-drag-region className="text-[15px] font-bold text-white">{title}</h1>
      {runningGame && <Badge className="ml-1 bg-cyan-500/10 text-cyan-300 ring-cyan-400/25"><span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />In game</Badge>}
      <div data-tauri-drag-region className="h-full flex-1" />
      <div className="flex items-center gap-2">
        <button onClick={() => setDrawer(!drawer)} title="Terminal drawer (`)" className={cx('hidden h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset sm:flex', drawer ? 'bg-cyan-500/10 text-cyan-300 ring-cyan-400/30' : 'text-slate-400 ring-white/[0.08] hover:text-white')}><I.Terminal size={15} /><span className="font-mono">`</span></button>
        <div className="hidden h-9 items-center gap-2 rounded-full bg-white/[0.04] px-3 ring-1 ring-inset ring-white/[0.08] md:flex" title="Memory in use on this PC">
          <I.MemoryStick size={14} className="text-emerald-400" />
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-700"><div className={cx('h-full rounded-full transition-all duration-700', ramPct > 80 ? 'bg-amber-400' : 'bg-emerald-400')} style={{ width: ramPct + '%' }} /></div>
          <span className="font-mono text-[11px] text-slate-300">{sys.used_gb.toFixed(1)}/{Math.round(sys.total_gb)} GB</span>
        </div>
        {/* downloads */}
        <div className="relative">
          <button onClick={() => setOpen(open === 'dl' ? null : 'dl')} className="relative grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-inset ring-white/[0.08] hover:text-white" aria-label="Downloads">
            {active.length ? <I.LoaderCircle size={16} className="animate-spin text-cyan-400" /> : <I.ArrowDownToLine size={16} />}
            {active.length > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-cyan-500 px-1 text-[10px] font-bold text-ink-950">{active.length}</span>}
          </button>
          {open === 'dl' && (
            <div className="fade-up absolute right-0 top-11 w-[340px] rounded-xl border border-white/10 bg-ink-900/95 p-3 shadow-2xl backdrop-blur-xl">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">Downloads & installs
                {list.some((t) => t.state !== 'running') && <button onClick={() => setTasks((m) => Object.fromEntries(Object.entries(m).filter(([, t]) => t.state === 'running')))} className="text-[11px] font-semibold text-emerald-400">Clear finished</button>}
              </div>
              {list.length === 0 && <p className="py-6 text-center text-xs text-slate-500">Nothing yet. Installs and downloads show up here.</p>}
              <div className="max-h-80 space-y-2 overflow-y-auto scroll-thin">
                {list.slice(0, 12).map((d) => {
                  const pct = d.total ? Math.min(100, (d.done / d.total) * 100) : d.state === 'done' ? 100 : 0;
                  return (
                    <div key={d.id} className="rounded-lg bg-white/[0.03] p-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs"><span className="truncate font-semibold text-slate-200">{d.name}</span><span className={cx('font-mono text-[11px]', d.state === 'error' ? 'text-rose-400' : 'text-slate-500')}>{d.state === 'done' ? 'done' : d.state === 'error' ? 'failed' : d.total ? Math.round(pct) + '%' : '…'}</span></div>
                      <div className={cx('mt-0.5 text-[11px]', d.state === 'error' ? 'text-rose-300/80' : 'truncate text-slate-500')}>{d.state === 'error' ? d.error : d.detail}</div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-ink-700"><div className={cx('h-full rounded-full transition-all', d.state === 'error' ? 'bg-rose-400' : d.state === 'done' ? 'bg-emerald-400' : d.total ? 'bg-cyan-400' : 'shimmer bg-cyan-400/40')} style={{ width: (d.total || d.state !== 'running' ? pct : 100) + '%' }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {/* notifications */}
        <div className="relative">
          <button onClick={() => { setOpen(open === 'bell' ? null : 'bell'); }} className="relative grid h-9 w-9 place-items-center rounded-lg text-slate-400 ring-1 ring-inset ring-white/[0.08] hover:text-white" aria-label="Notifications">
            <I.Bell size={16} />{unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-ink-950" />}
          </button>
          {open === 'bell' && (
            <div className="fade-up absolute right-0 top-11 w-[340px] rounded-xl border border-white/10 bg-ink-900/95 p-2 shadow-2xl backdrop-blur-xl">
              <div className="flex items-center justify-between px-2 py-1.5"><span className="text-xs font-bold text-slate-300">Notifications</span><button onClick={() => setNotifications((ns) => ns.map((n) => ({ ...n, read: true })))} className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300">Mark all read</button></div>
              <div className="max-h-80 overflow-y-auto scroll-thin">
                {notifications.length === 0 && <p className="py-6 text-center text-xs text-slate-500">You're all caught up.</p>}
                {notifications.map((n) => { const Ic = I[n.icon] || I.Info; return (
                  <button key={n.id} onClick={() => setNotifications((ns) => ns.map((x) => x.id === n.id ? { ...x, read: true } : x))} className="flex w-full gap-3 rounded-lg p-2 text-left hover:bg-white/[0.04]">
                    <div className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg', n.tone || 'bg-white/5 text-slate-300')}><Ic size={15} /></div>
                    <div className="min-w-0 flex-1"><div className="text-[13px] font-semibold text-slate-200">{n.title}</div><div className="break-words text-xs text-slate-500">{n.body}</div><div className="mt-0.5 font-mono text-[10px] text-slate-600">{new Date(n.time).toLocaleTimeString()}</div></div>
                    {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />}
                  </button>
                ); })}
              </div>
            </div>
          )}
        </div>
        {/* account */}
        <div className="relative">
          <button onClick={() => setOpen(open === 'acc' ? null : 'acc')} className="flex h-9 items-center gap-2 rounded-lg pl-1 pr-2 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.04]">
            {account ? <PlayerHead name={account.name} skin={account.skin_url} size={28} /> : <div className="grid h-7 w-7 place-items-center rounded-md bg-ink-700"><I.User size={15} /></div>}
            <div className="hidden text-left leading-tight lg:block"><div className="text-xs font-bold text-white">{account?.name || 'Sign in'}</div><div className="text-[10px] text-slate-500">{account ? (account.kind === 'msa' ? 'Microsoft account' : 'Offline (testing)') : 'No account'}</div></div>
            <I.ChevronDown size={14} className="text-slate-500" />
          </button>
          {open === 'acc' && (
            <div className="fade-up absolute right-0 top-11 w-72 rounded-xl border border-white/10 bg-ink-900/95 p-2 shadow-2xl backdrop-blur-xl">
              <div className="px-2 py-1.5 text-[11px] font-bold text-slate-500">Minecraft accounts</div>
              {ctx.accounts.length === 0 && <p className="px-2 pb-2 text-xs text-slate-500">No accounts yet.</p>}
              {ctx.accounts.map((a) => (
                <div key={a.uuid} className="group flex items-center gap-2.5 rounded-lg p-2 hover:bg-white/[0.04]">
                  <button className="flex flex-1 items-center gap-2.5 text-left" onClick={async () => { await call('account_set_active', { uuid: a.uuid }); ctx.refreshAccounts(); setOpen(null); }}>
                    <PlayerHead name={a.name} skin={a.skin_url} size={30} />
                    <div className="flex-1"><div className="text-[13px] font-semibold text-slate-200">{a.name}</div><div className="text-[11px] text-slate-500">{a.kind === 'msa' ? 'Microsoft account' : 'Offline · testing only'}</div></div>
                    {a.active && <I.Check size={15} className="text-emerald-400" />}
                  </button>
                  <button title="Remove account" onClick={async () => { await call('account_remove', { uuid: a.uuid }); ctx.refreshAccounts(); }} className="hidden text-slate-500 hover:text-rose-300 group-hover:block"><I.X size={14} /></button>
                </div>
              ))}
              <div className="my-1 h-px bg-white/[0.06]" />
              <button onClick={() => { setOpen(null); ctx.openSignIn(); }} className="flex w-full items-center gap-2 rounded-lg p-2 text-[13px] font-semibold text-slate-300 hover:bg-white/[0.04] hover:text-white"><I.UserPlus size={15} />Add Microsoft account</button>
              {ctx.accounts.some((a) => a.kind === 'msa') && <button onClick={() => { setOpen(null); setOffline(true); }} className="flex w-full items-center gap-2 rounded-lg p-2 text-[13px] font-semibold text-slate-500 hover:bg-white/[0.04] hover:text-white"><I.FlaskConical size={15} />Add offline account (testing)</button>}
            </div>
          )}
        </div>
      </div>
      <WindowControls />
      {offline && <OfflineModal ctx={ctx} onClose={() => setOffline(false)} />}
    </header>
  );
}

function OfflineModal({ ctx, onClose }) {
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  return (
    <Modal title="Offline account" sub="For testing mods and servers on this PC" onClose={onClose} width={440}
      footer={<><Btn variant="subtle" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={async () => { try { await call('account_add_offline', { name }); ctx.refreshAccounts(); onClose(); } catch (e) { setErr(errText(e)); } }}>Add</Btn></>}>
      <Field label="Player name" htmlFor="off-name" hint="Offline accounts can't join online-mode servers."><input id="off-name" autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Steve" /></Field>
      {err && <p className="mt-3 text-sm text-rose-300">{err}</p>}
    </Modal>
  );
}

function SignInModal({ ctx, onClose }) {
  const [code, setCode] = useState(null);
  const [state, setState] = useState('starting');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let un;
    on('auth', (e) => {
      setState(e.state); setMsg(e.message);
      if (e.state === 'success') { ctx.refreshAccounts(); ctx.toast(e.message, 'success'); setTimeout(onClose, 900); }
    }).then((u) => (un = u));
    call('auth_start').then((c) => { setCode(c); setState('waiting'); }).catch((e) => { setState('error'); setMsg(errText(e)); });
    return () => { un && un(); };
  }, []);
  const close = () => { if (state === 'waiting' || state === 'working') call('auth_cancel'); onClose(); };
  const needsSetup = state === 'error' && /Client ID|Settings/.test(msg);
  return (
    <Modal title="Sign in with Microsoft" sub="Your password is entered on Microsoft's website, never in Aetheris" onClose={close} width={500}
      footer={<><Btn variant="subtle" onClick={close}>{state === 'success' ? 'Close' : 'Cancel'}</Btn>{needsSetup && <Btn variant="primary" onClick={() => { onClose(); ctx.go('settings'); }}>Open Settings</Btn>}</>}>
      {state === 'starting' && <div className="flex items-center gap-3 py-8 text-slate-400"><I.LoaderCircle size={18} className="animate-spin" />Contacting Microsoft…</div>}
      {(state === 'waiting' || state === 'working') && code && (
        <div className="space-y-5 text-center">
          <p className="text-sm text-slate-300">1. Open <b className="text-white">{code.verification_uri}</b> in your browser<br />2. Enter this code and sign in</p>
          <div className="mx-auto w-fit rounded-xl bg-ink-950 px-6 py-4 font-mono text-3xl font-semibold tracking-[0.25em] text-emerald-300 ring-1 ring-emerald-400/30">{code.user_code}</div>
          <div className="flex justify-center gap-2"><CopyBtn text={code.user_code} label="Copy code" /><Btn variant="primary" onClick={() => call('open_url', { url: code.verification_uri })}><I.ExternalLink size={14} />Open sign-in page</Btn></div>
          <div className="flex items-center justify-center gap-2 text-xs text-slate-500"><I.LoaderCircle size={13} className="animate-spin" />{state === 'working' ? msg : 'Waiting for you to finish in the browser…'}</div>
        </div>
      )}
      {state === 'success' && <div className="flex items-center gap-3 py-8 text-emerald-300"><I.CircleCheck size={20} />{msg}</div>}
      {(state === 'error' || state === 'cancelled') && <div className="rounded-xl bg-rose-500/10 p-4 text-sm leading-relaxed text-rose-200 ring-1 ring-rose-400/25">{msg}</div>}
    </Modal>
  );
}

// Our own minimise / maximise / close buttons, since the window has no Windows title bar.
function WindowControls() {
  const [maxed, setMaxed] = useState(false);
  useEffect(() => {
    let win; try { win = getCurrentWindow(); } catch { return; }
    const sync = () => win.isMaximized().then(setMaxed).catch(() => {});
    sync();
    let un; win.onResized(sync).then((f) => { un = f; }).catch(() => {});
    return () => { if (un) un(); };
  }, []);
  const act = (fn) => () => { try { fn(getCurrentWindow()); } catch {} };
  const base = 'grid h-14 w-12 place-items-center text-slate-400 transition-colors';
  return (
    <div className="ml-3 flex h-full items-stretch border-l border-white/[0.06]">
      <button onClick={act((w) => w.minimize())} className={cx(base, 'hover:bg-white/[0.06] hover:text-white')} aria-label="Minimise window" title="Minimise"><I.Minus size={16} /></button>
      <button onClick={act((w) => w.toggleMaximize())} className={cx(base, 'hover:bg-white/[0.06] hover:text-white')} aria-label={maxed ? 'Restore window' : 'Maximise window'} title={maxed ? 'Restore' : 'Maximise'}>{maxed ? <I.Copy size={13} className="-scale-x-100" /> : <I.Square size={13} />}</button>
      <button onClick={act((w) => w.close())} className={cx(base, 'hover:bg-rose-600 hover:text-white')} aria-label="Close window" title="Close"><I.X size={17} /></button>
    </div>
  );
}
