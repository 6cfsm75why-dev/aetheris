import React, { useState, useEffect, useRef } from 'react';
import { call, errText, fmtNum, loaderName } from '../api';
import { I, cx, Card, Btn, Segmented, Empty, LoaderBadge } from '../ui';

const KINDS = [{ value: 'mod', label: 'Mods' }, { value: 'modpack', label: 'Modpacks' }, { value: 'shader', label: 'Shaders' }, { value: 'resourcepack', label: 'Resource packs' }];
const CATS = [['', 'All'], ['optimization', 'Optimization'], ['magic', 'Magic'], ['technology', 'Tech'], ['adventure', 'Adventure'], ['utility', 'Utility'], ['worldgen', 'World Gen'], ['storage', 'Storage'], ['decoration', 'Decoration'], ['library', 'Library']];

export default function Browse({ ctx }) {
  const f = ctx.focus.browse || {};
  const [kind, setKind] = useState(f.kind || 'mod');
  const [source, setSource] = useState('modrinth');
  const [q, setQ] = useState('');
  const [qd, setQd] = useState('');
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState('relevance');
  const [targetId, setTargetId] = useState(f.target || ctx.selectedId || ctx.instances[0]?.id || '');
  const target = ctx.instances.find((i) => i.id === targetId);
  const [matchTarget, setMatchTarget] = useState(true);
  const [res, setRes] = useState({ hits: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [installed, setInstalled] = useState([]);
  const [busy, setBusy] = useState({});
  const seq = useRef(0);

  useEffect(() => { const t = setTimeout(() => setQd(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { if (ctx.focus.browse) ctx.setFocus((x) => ({ ...x, browse: null })); }, []);
  const loadInstalled = () => targetId && call('content_installed', { id: targetId }).then(setInstalled).catch(() => {});
  useEffect(() => { loadInstalled(); }, [targetId]);

  const filters = () => ({
    source, query: qd, kind,
    loader: matchTarget && target && kind === 'mod' && target.loader !== 'vanilla' ? target.loader : null,
    version: matchTarget && target && kind !== 'modpack' ? target.mc : null,
    category: kind === 'mod' || kind === 'modpack' ? cat || null : null, sort,
  });
  const search = async (offset = 0) => {
    const my = ++seq.current;
    setLoading(true); setErr('');
    try {
      const r = await call('content_search', { q: { ...filters(), offset } });
      if (my !== seq.current) return;
      setRes((old) => (offset ? { hits: [...old.hits, ...r.hits], total: r.total } : r));
    } catch (e) { if (my === seq.current) { setErr(errText(e)); if (!offset) setRes({ hits: [], total: 0 }); } }
    finally { if (my === seq.current) setLoading(false); }
  };
  useEffect(() => { search(0); }, [qd, kind, source, cat, sort, targetId, matchTarget]);

  const installedIds = new Set(installed.map((e) => e.project_id));
  const isInstalled = (h) => installedIds.has(h.source === 'curseforge' ? `cf-${h.id}` : h.id);
  const compat = (h) => {
    if (!target || kind === 'modpack') return null;
    if (kind === 'mod') {
      if (target.loader === 'vanilla') return { ok: false, t: 'Vanilla instances can\u2019t load mods' };
      const ok = h.loaders.includes(target.loader) || (target.loader === 'quilt' && h.loaders.includes('fabric'));
      if (!ok && h.loaders.length) return { ok: false, t: `Needs ${h.loaders.map(loaderName).slice(0, 2).join(' or ')}` };
    }
    if (h.versions.length && !h.versions.includes(target.mc)) return { ok: false, t: `No ${target.mc} build listed` };
    return { ok: true, t: `Works with ${kind === 'mod' ? loaderName(target.loader) + ' ' : ''}${target.mc}` };
  };

  const install = async (h) => {
    setBusy((b) => ({ ...b, [h.id]: true }));
    try {
      if (kind === 'modpack') {
        const id = await call('modpack_install', { project: h.id, title: h.title });
        await ctx.refreshInstances();
        ctx.toast(`${h.title} added to your library. Installing the game…`, 'success', { label: 'Open', fn: () => { ctx.setSelectedId(id); ctx.go('home'); } });
        call('instance_install', { id }).catch((e) => ctx.toast(errText(e), 'error'));
      } else {
        const done = await call('content_install', { id: targetId, source: h.source, project: h.id, title: h.title });
        ctx.toast(done.length > 1 ? `Installed ${done[0]} + ${done.length - 1} required mod${done.length > 2 ? 's' : ''}` : `${h.title} installed to ${target.name}`, 'success');
        loadInstalled(); ctx.refreshInstances();
      }
    } catch (e) {
      const m = errText(e);
      if (m.startsWith('MANUAL|')) {
        const [, url, text] = m.split('|');
        ctx.toast(text, 'info', { label: 'Open page', fn: () => { call('open_url', { url }); call('open_path', { kind: 'mods', id: targetId }); } });
      } else ctx.toast(m, 'error');
    } finally { setBusy((b) => ({ ...b, [h.id]: false })); }
  };

  const chip = (on) => cx('rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition', on ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/40' : 'text-slate-400 ring-white/[0.08] hover:text-white hover:bg-white/[0.04]');
  const hasCfKey = !!ctx.settings?.curseforge_key;

  return (
    <div className="mx-auto max-w-[1400px] p-5 md:p-7">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <I.Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
          <input id="browse-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${source === 'modrinth' ? 'Modrinth' : 'CurseForge'} ${KINDS.find((k) => k.value === kind).label.toLowerCase()}`} className="h-12 w-full rounded-xl bg-ink-900 pl-11 pr-10 text-[15px] text-white ring-1 ring-white/[0.08] placeholder:text-slate-600 focus:outline-none focus:ring-emerald-400/50" />
          {q && <button onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white" aria-label="Clear search"><I.X size={16} /></button>}
        </div>
        <Segmented value={kind} onChange={(v) => { setKind(v); setCat(''); }} options={KINDS} />
      </div>
      <Card className="mb-5 space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-16 text-[11px] font-bold text-slate-500">Source</span>
          <button onClick={() => setSource('modrinth')} className={chip(source === 'modrinth')}><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-400" />Modrinth</button>
          <button onClick={() => hasCfKey ? setSource('curseforge') : ctx.toast('CurseForge needs a free API key. Add it in Settings.', 'info', { label: 'Settings', fn: () => ctx.go('settings') })} className={cx(chip(source === 'curseforge'), !hasCfKey && 'opacity-60')}><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-orange-400" />CurseForge{!hasCfKey && <I.Lock size={11} className="ml-1 inline" />}</button>
          {kind !== 'modpack' && target && (
            <label className="ml-3 flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={matchTarget} onChange={(e) => setMatchTarget(e.target.checked)} className="accent-emerald-500" />Only show content for {kind === 'mod' ? `${loaderName(target.loader)} ` : ''}{target.mc}</label>
          )}
        </div>
        {(kind === 'mod' || kind === 'modpack') && source === 'modrinth' && <div className="flex flex-wrap items-center gap-2"><span className="w-16 text-[11px] font-bold text-slate-500">Category</span>{CATS.map(([v, l]) => <button key={v} onClick={() => setCat(v)} className={chip(cat === v)}>{l}</button>)}</div>}
      </Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-400">{loading && !res.hits.length ? 'Searching…' : <><span className="font-bold text-white">{res.total.toLocaleString()}</span> results</>}</div>
        <div className="flex flex-wrap items-center gap-2">
          {kind !== 'modpack' && (ctx.instances.length ? <><label htmlFor="browse-target" className="text-xs font-semibold text-slate-500">Install to</label>
            <select id="browse-target" value={targetId} onChange={(e) => setTargetId(e.target.value)} className="rounded-lg bg-ink-900 px-3 py-2 text-[13px] font-semibold text-white ring-1 ring-white/10">{ctx.instances.map((i) => <option key={i.id} value={i.id}>{i.name} · {loaderName(i.loader)} {i.mc}</option>)}</select></>
            : <span className="text-xs text-amber-300">Create an instance first to install content</span>)}
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg bg-ink-900 px-3 py-2 text-[13px] text-slate-300 ring-1 ring-white/10"><option value="relevance">Relevance</option><option value="downloads">Most downloaded</option><option value="updated">Recently updated</option><option value="newest">Newest</option></select>
        </div>
      </div>
      {err ? <Empty icon={I.WifiOff} title="Couldn't load results" body={err} action={<Btn onClick={() => search(0)}><I.RefreshCw size={14} />Try again</Btn>} />
        : !loading && res.hits.length === 0 ? <Empty icon={I.SearchX} title="No matches" body="Try different words or fewer filters." action={<Btn onClick={() => { setQ(''); setCat(''); setMatchTarget(false); }}>Clear filters</Btn>} />
        : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {res.hits.map((h) => {
              const c = compat(h);
              const inst = isInstalled(h);
              const b = busy[h.id];
              const task = Object.values(ctx.tasks).find((t) => t.state === 'running' && (t.name === h.title));
              return (
                <Card key={h.source + h.id} className="flex flex-col p-4 transition hover:border-white/15">
                  <div className="flex gap-3">
                    {h.icon_url ? <img src={h.icon_url} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl bg-ink-800 object-cover ring-1 ring-white/10" />
                      : <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-ink-800 ring-1 ring-white/10"><I.Package size={24} className="text-slate-500" /></div>}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2"><button onClick={() => call('open_url', { url: h.url })} className="truncate text-left font-bold text-white hover:underline">{h.title}</button>
                        <span title={h.source} className={cx('grid h-5 shrink-0 place-items-center rounded px-1 text-[9px] font-extrabold', h.source === 'modrinth' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-orange-500/15 text-orange-300')}>{h.source === 'modrinth' ? 'M' : 'CF'}</span></div>
                      <div className="truncate text-xs text-slate-500">by {h.author}</div>
                      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-400"><span className="flex items-center gap-1"><I.Download size={11} />{fmtNum(h.downloads)}</span>{h.categories.slice(0, 2).map((x) => <span key={x} className="capitalize">{x}</span>)}</div>
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-2 flex-1 text-[13px] leading-relaxed text-slate-400">{h.description}</p>
                  {h.loaders.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{h.loaders.filter((l) => l !== 'minecraft').map((l) => <LoaderBadge key={l} loader={l} />)}</div>}
                  <div className="mt-3 flex items-center gap-2 border-t border-white/[0.06] pt-3">
                    {c ? <span className={cx('flex min-w-0 flex-1 items-center gap-1 truncate text-[11px] font-semibold', c.ok ? 'text-emerald-400' : 'text-amber-400')}>{c.ok ? <I.CircleCheck size={13} className="shrink-0" /> : <I.TriangleAlert size={13} className="shrink-0" />}{c.t}</span> : <span className="flex-1" />}
                    {inst && !b ? <Btn className="text-emerald-300" disabled><I.Check size={14} />Installed</Btn>
                      : b ? <div className="relative h-9 w-28 overflow-hidden rounded-lg bg-ink-700">{task?.total ? <div className="absolute inset-y-0 left-0 bg-cyan-500/70 transition-all" style={{ width: (task.done / task.total) * 100 + '%' }} /> : <div className="shimmer absolute inset-0 bg-cyan-500/30" />}<span className="relative grid h-full place-items-center text-xs font-semibold text-white">Installing</span></div>
                      : <Btn variant={kind === 'modpack' || c?.ok ? 'primary' : 'ghost'} disabled={(kind !== 'modpack' && (!target || (kind === 'mod' && target.loader === 'vanilla')))} onClick={() => install(h)}>{kind === 'modpack' ? <><I.Plus size={14} />Create instance</> : <><I.Download size={14} />Install</>}</Btn>}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      {res.hits.length > 0 && res.hits.length < res.total && <div className="mt-6 flex justify-center"><Btn disabled={loading} onClick={() => search(res.hits.length)}>{loading ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.ChevronDown size={14} />}Load more</Btn></div>}
    </div>
  );
}
