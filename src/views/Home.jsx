import React, { useState, useEffect, useMemo } from 'react';
import { call, errText, timeAgo, fmtPlaytime, loaderName, pickFile, pickSave, recRam } from '../api';
import { I, cx, Badge, LoaderBadge, Btn, Card, Landscape, InstIcon, Modal, Confirm, Field, inputCls, Segmented, Range, Toggle, Empty, ICON_CHOICES, useOutside } from '../ui';

function SessionTimer({ start }) {
  const [, f] = useState(0);
  useEffect(() => { const t = setInterval(() => f((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((Date.now() - (start || Date.now())) / 1000));
  return <span>{String(Math.floor(s / 3600)).padStart(2, '0')}:{String(Math.floor(s / 60) % 60).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</span>;
}

export function useInstallTask(ctx, id) {
  return Object.values(ctx.tasks).find((t) => t.target === id && t.state === 'running' && ['install', 'pack', 'update'].includes(t.kind));
}

function PlayButton({ ctx, inst }) {
  const g = ctx.games[inst.id];
  const task = useInstallTask(ctx, inst.id);
  const running = inst.running || g?.state === 'running';
  const busy = !running && (['installing', 'starting'].includes(g?.state) || task);
  if (running) {
    return (
      <div className="flex items-center gap-3">
        <button onClick={() => ctx.stop(inst.id)} className="flex h-16 items-center gap-3 rounded-2xl bg-rose-500/15 px-7 text-lg font-extrabold text-rose-200 ring-1 ring-rose-400/40 transition hover:bg-rose-500/25"><I.Square size={20} fill="currentColor" />STOP</button>
        <div className="leading-tight"><div className="flex items-center gap-1.5 text-sm font-bold text-cyan-300"><span className="h-2 w-2 rounded-full bg-cyan-400 pulse-dot" />Running</div><div className="font-mono text-xs text-slate-400"><SessionTimer start={g?.startedAt} /></div></div>
      </div>
    );
  }
  if (busy) {
    const pct = task?.total ? Math.min(100, (task.done / task.total) * 100) : null;
    return (
      <div className="relative h-16 w-full max-w-[340px] overflow-hidden rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-400/40">
        <div className="absolute inset-y-0 left-0 bg-emerald-500/70 transition-all duration-300" style={{ width: (pct ?? 100) + '%' }}><div className="shimmer h-full w-full" /></div>
        <div className="relative flex h-full flex-col items-start justify-center px-5">
          <span className="text-sm font-extrabold text-white">{g?.state === 'starting' ? 'Starting Minecraft…' : `Installing… ${pct !== null ? Math.round(pct) + '%' : ''}`}</span>
          <span className="max-w-[300px] truncate font-mono text-[11px] text-emerald-100/80">{task?.detail || g?.message || 'Preparing'}</span>
        </div>
      </div>
    );
  }
  return (
    <button onClick={() => ctx.launch(inst.id)} className="play-glow group flex h-16 items-center gap-3 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 px-10 text-xl font-extrabold tracking-wide text-ink-950 transition hover:brightness-110 active:scale-[.98]">
      <I.Play size={24} fill="currentColor" className="transition group-hover:scale-110" />{inst.installed ? 'PLAY' : 'INSTALL & PLAY'}
    </button>
  );
}

function MoreMenu({ ctx, inst, onManage }) {
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState(false);
  const ref = React.useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const item = (Ic, label, fn, danger) => <button onClick={() => { setOpen(false); fn(); }} className={cx('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-white/[0.05]', danger ? 'text-rose-300' : 'text-slate-300')}><Ic size={14} />{label}</button>;
  return (
    <div ref={ref} className="relative">
      <Btn onClick={() => setOpen(!open)} title="More"><I.Ellipsis size={16} /></Btn>
      {open && (
        <div className="fade-up absolute bottom-11 right-0 z-20 w-56 rounded-xl border border-white/10 bg-ink-900/95 p-1.5 shadow-2xl backdrop-blur-xl">
          {item(I.Package, 'Manage mods', onManage)}
          {item(I.FolderOpen, 'Open game folder', () => call('open_path', { kind: 'instance', id: inst.id }).catch((e) => ctx.toast(errText(e), 'error')))}
          {item(I.Wrench, 'Repair game files', async () => { ctx.toast('Re-checking every file…', 'info'); try { await call('instance_install', { id: inst.id, repair: true }); ctx.toast('Repair finished', 'success'); } catch (e) { ctx.toast(errText(e), 'error'); } })}
          {item(I.Share2, 'Export as .mrpack', async () => {
            const dest = await pickSave(`${inst.name.replace(/[^\w\- ]/g, '')}.mrpack`, [{ name: 'Modrinth modpack', extensions: ['mrpack'] }]);
            if (!dest) return;
            try { ctx.toast(await call('mrpack_export', { id: inst.id, dest }), 'success'); } catch (e) { ctx.toast(errText(e), 'error'); }
          })}
          {item(I.Trash2, 'Delete instance', () => setDel(true), true)}
        </div>
      )}
      {del && <Confirm title={`Delete ${inst.name}?`} danger confirmLabel="Delete permanently" onClose={() => setDel(false)}
        body={<>This permanently deletes the instance folder, including its <b>worlds</b>, mods and settings. It can't be undone.</>}
        onConfirm={async () => { try { await call('instance_delete', { id: inst.id }); ctx.toast(`${inst.name} deleted`, 'info'); ctx.refreshInstances(); } catch (e) { ctx.toast(errText(e), 'error'); } }} />}
    </div>
  );
}

export default function Home({ ctx }) {
  const [wizard, setWizard] = useState(false);
  const [manage, setManage] = useState(null);
  const [updates, setUpdates] = useState({});
  const inst = ctx.instances.find((i) => i.id === ctx.selectedId) || ctx.instances[0];

  useEffect(() => {
    if (!inst?.pack || updates[inst.id] !== undefined) return;
    call('pack_check_update', { id: inst.id }).then((u) => setUpdates((m) => ({ ...m, [inst.id]: u }))).catch(() => setUpdates((m) => ({ ...m, [inst.id]: null })));
  }, [inst?.id]);

  if (!ctx.loaded) return <div className="grid h-full place-items-center text-slate-500"><I.LoaderCircle className="animate-spin" /></div>;

  if (!inst) {
    return (
      <div className="mx-auto max-w-[900px] p-7">
        <section className="relative overflow-hidden rounded-3xl border border-white/[0.08]">
          <Landscape seed="welcome" c1="#10B981" c2="#0E7490" className="absolute inset-0 h-full w-full" />
          <div className="absolute inset-0 bg-gradient-to-r from-ink-950/95 via-ink-950/70 to-transparent" />
          <div className="relative space-y-5 p-9">
            <h2 className="text-[40px] font-extrabold leading-[1.05] text-white">Welcome to Aetheris</h2>
            <p className="max-w-lg text-[15px] text-slate-300">Create an instance: pick a Minecraft version and a mod loader, and Aetheris downloads the game, the loader and the right Java for you.</p>
            <div className="flex flex-wrap gap-2">
              <Btn variant="primary" className="px-5 py-3 text-[15px]" onClick={() => setWizard(true)}><I.Plus size={16} />Create an instance</Btn>
              <Btn className="px-5 py-3 text-[15px]" onClick={() => ctx.go('browse', { browse: { kind: 'modpack' } })}><I.Library size={16} />Browse modpacks</Btn>
              {!ctx.accounts.length && <Btn className="px-5 py-3 text-[15px]" onClick={ctx.openSignIn}><I.UserPlus size={16} />Sign in</Btn>}
            </div>
          </div>
        </section>
        {wizard && <NewInstanceModal ctx={ctx} onClose={() => setWizard(false)} />}
      </div>
    );
  }

  const upd = updates[inst.id];
  const g = ctx.games[inst.id];
  const updating = Object.values(ctx.tasks).some((t) => t.kind === 'update' && t.target === inst.id && t.state === 'running');
  return (
    <div className="mx-auto max-w-[1280px] space-y-8 p-5 md:p-7">
      <section className="fade-up relative overflow-hidden rounded-3xl border border-white/[0.08]" key={inst.id}>
        <Landscape seed={inst.id} c1={inst.c1} c2={inst.c2} className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950/95 via-ink-950/60 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-ink-950/80 to-transparent" />
        <div className="relative flex min-h-[340px] flex-col justify-end gap-5 p-6 md:p-9">
          <div className="flex flex-wrap items-center gap-2">
            <LoaderBadge loader={inst.loader} />
            <Badge mono className="bg-white/5 text-slate-200 ring-white/15">MC {inst.mc}</Badge>
            {inst.loader_version && <Badge mono className="bg-white/5 text-slate-300 ring-white/15">{loaderName(inst.loader)} {inst.loader_version}</Badge>}
            {inst.pack && <Badge mono className="bg-white/5 text-slate-300 ring-white/15">pack {inst.pack.version_number}</Badge>}
            {!inst.installed && <Badge className="bg-cyan-500/15 text-cyan-300 ring-cyan-400/30">Not installed yet</Badge>}
            {inst.last_crashed && <Badge className="bg-rose-500/15 text-rose-300 ring-rose-400/30"><I.TriangleAlert size={12} />Crashed last launch</Badge>}
          </div>
          <div className="flex items-center gap-4">
            <InstIcon inst={inst} size={64} className="hidden rounded-2xl sm:grid" />
            <div>
              <h2 className="text-[34px] font-extrabold leading-[1.05] text-white md:text-[46px]">{inst.name}</h2>
              {inst.desc && <p className="mt-2 max-w-xl text-[15px] text-slate-300">{inst.desc}</p>}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-6">
            <PlayButton ctx={ctx} inst={inst} />
            <dl className="flex flex-wrap gap-x-7 gap-y-2">
              {[['Playtime', fmtPlaytime(inst.playtime_sec), I.Clock], ['Last played', timeAgo(inst.last_played), I.CalendarClock], ['Mods', inst.mod_count, I.Package], ['Memory', inst.ram + ' GB', I.MemoryStick]].map(([k, v, Ic]) => (
                <div key={k}><dt className="flex items-center gap-1 text-[11px] font-semibold text-slate-400"><Ic size={12} />{k}</dt><dd className="text-[15px] font-bold text-white">{v}</dd></div>
              ))}
            </dl>
            <div className="ml-auto flex flex-wrap gap-2">
              {upd && <Btn variant="cyan" disabled={updating} onClick={async () => { try { await call('pack_update', { id: inst.id }); setUpdates((m) => ({ ...m, [inst.id]: null })); ctx.toast(`${inst.name} updated to ${upd.version_number}`, 'success'); ctx.refreshInstances(); } catch (e) { ctx.toast(errText(e), 'error'); } }}>{updating ? <><I.LoaderCircle size={14} className="animate-spin" />Updating</> : <><I.ArrowUpRight size={14} />Update to {upd.version_number}</>}</Btn>}
              {inst.last_crashed && <Btn variant="danger" onClick={() => ctx.go('console', { console: inst.id, explain: true })}><I.BrainCircuit size={14} />Explain crash</Btn>}
              <Btn onClick={() => ctx.go('console', { console: inst.id })}><I.ScrollText size={14} />Logs</Btn>
              <Btn onClick={() => ctx.go('performance', { perf: inst.id })}><I.SlidersHorizontal size={14} />Tune</Btn>
              <Btn onClick={() => setManage(inst.id)}><I.Package size={14} />Mods</Btn>
              <MoreMenu ctx={ctx} inst={inst} onManage={() => setManage(inst.id)} />
            </div>
          </div>
          {g?.state === 'error' && <div className="flex items-start gap-2 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-200 ring-1 ring-rose-400/25"><I.CircleX size={16} className="mt-0.5 shrink-0" />{g.message}</div>}
        </div>
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between">
          <div><h3 className="text-lg font-bold text-white">Your instances</h3><p className="text-sm text-slate-500">{ctx.instances.length} instance{ctx.instances.length === 1 ? '' : 's'} · {ctx.instances.reduce((a, b) => a + b.mod_count, 0)} mods · {fmtPlaytime(ctx.instances.reduce((a, b) => a + b.playtime_sec, 0))} played</p></div>
          <Btn variant="primary" onClick={() => setWizard(true)}><I.Plus size={15} />New instance</Btn>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
          {ctx.instances.map((i) => {
            const gi = ctx.games[i.id];
            const t = Object.values(ctx.tasks).find((x) => x.target === i.id && x.state === 'running');
            const srv = ctx.servers.find((s) => s.instance_from === i.id && s.status === 'online');
            const status = i.running || gi?.state === 'running' ? { t: 'Running', c: 'bg-cyan-500/15 text-cyan-300 ring-cyan-400/30' }
              : t ? { t: t.total ? `Installing ${Math.round((t.done / t.total) * 100)}%` : 'Installing', c: 'bg-cyan-500/15 text-cyan-300 ring-cyan-400/30' }
              : updates[i.id] ? { t: 'Update available', c: 'bg-sky-500/15 text-sky-300 ring-sky-400/30' }
              : i.last_crashed ? { t: 'Crashed', c: 'bg-rose-500/15 text-rose-300 ring-rose-400/30' }
              : srv ? { t: 'Server running', c: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30' }
              : !i.installed ? { t: 'Not installed', c: 'bg-slate-500/15 text-slate-300 ring-slate-400/20' } : null;
            return (
              <div key={i.id} onClick={() => ctx.setSelectedId(i.id)} className={cx('group glass relative cursor-pointer overflow-hidden rounded-2xl transition hover:-translate-y-0.5 hover:border-white/15', inst.id === i.id && 'ring-1 ring-emerald-400/60 shadow-[0_0_0_1px_rgba(16,185,129,.25),0_12px_40px_-12px_rgba(16,185,129,.35)]')}>
                <div className="relative h-28 overflow-hidden">
                  <Landscape seed={i.id} c1={i.c1} c2={i.c2} className="absolute inset-0 h-full w-full transition duration-500 group-hover:scale-105" stars={false} />
                  {status && <Badge className={cx('absolute right-2.5 top-2.5 backdrop-blur', status.c)}>{status.t}</Badge>}
                  <button onClick={(e) => { e.stopPropagation(); ctx.launch(i.id); }} aria-label={'Quick launch ' + i.name}
                    className="absolute inset-0 m-auto grid h-12 w-12 scale-75 place-items-center rounded-full bg-emerald-500 text-ink-950 opacity-0 shadow-[0_8px_30px_rgba(16,185,129,.6)] transition group-hover:scale-100 group-hover:opacity-100"><I.Play size={20} fill="currentColor" /></button>
                </div>
                <div className="relative -mt-6 px-4 pb-4">
                  <InstIcon inst={i} size={44} className="ring-4 ring-ink-900" />
                  <div className="mt-2 truncate text-[15px] font-bold text-white">{i.name}</div>
                  <div className="mt-1.5 flex items-center gap-1.5"><LoaderBadge loader={i.loader} /><span className="font-mono text-[11px] text-slate-400">{i.mc}</span><span className="ml-auto text-[11px] text-slate-500">{i.mod_count} mods</span></div>
                  <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-slate-500"><span className="flex items-center gap-1"><I.Clock size={11} />{fmtPlaytime(i.playtime_sec)}</span><span>{timeAgo(i.last_played)}</span></div>
                </div>
              </div>
            );
          })}
          <button onClick={() => setWizard(true)} className="flex min-h-[230px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 text-slate-500 transition hover:border-emerald-400/50 hover:bg-emerald-500/[0.03] hover:text-emerald-300">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/[0.04] ring-1 ring-white/10"><I.Plus size={22} /></div>
            <span className="text-sm font-bold">New instance</span><span className="text-xs">Blank, import or from a modpack</span>
          </button>
        </div>
      </section>
      {wizard && <NewInstanceModal ctx={ctx} onClose={() => setWizard(false)} />}
      {manage && <ManageModal ctx={ctx} id={manage} onClose={() => setManage(null)} />}
    </div>
  );
}

// ---------------- new instance wizard ----------------

const STARTERS = {
  perf: { label: 'Performance essentials', icon: 'Zap', mods: { fabric: ['sodium', 'lithium', 'ferrite-core'], quilt: ['sodium', 'lithium', 'ferrite-core'], neoforge: ['sodium', 'ferrite-core'], forge: ['embeddium', 'ferrite-core'] } },
  hud: { label: 'Map & HUD', icon: 'Compass', mods: { fabric: ['xaeros-minimap', 'jade'], quilt: ['xaeros-minimap', 'jade'], neoforge: ['xaeros-minimap', 'jade'], forge: ['xaeros-minimap', 'jade'] } },
  shaders: { label: 'Shaders', icon: 'Sparkles', mods: { fabric: ['iris', 'complementary-reimagined'], quilt: ['iris', 'complementary-reimagined'], neoforge: ['iris', 'complementary-reimagined'], forge: ['oculus', 'complementary-reimagined'] } },
};

export function NewInstanceModal({ ctx, onClose }) {
  const [step, setStep] = useState(0);
  const [src, setSrc] = useState('blank');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('Compass');
  const [snapshots, setSnapshots] = useState(false);
  const [versions, setVersions] = useState(ctx.mcVersions);
  const [mc, setMc] = useState(ctx.mcVersions[0]?.id || '');
  const [loader, setLoader] = useState('fabric');
  const [lvs, setLvs] = useState(null);
  const [lv, setLv] = useState('');
  const [starters, setStarters] = useState({ perf: true, hud: false, shaders: false });
  const [ram, setRam] = useState(ctx.settings?.default_ram || Math.min(6, Math.max(2, Math.round((ctx.sys.total_gb || 8) / 4))));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    call('mc_versions', { snapshots }).then((v) => { setVersions(v); if (!mc && v[0]) setMc(v[0].id); }).catch((e) => setErr(`Couldn't load Minecraft versions: ${errText(e)}`));
  }, [snapshots]);
  useEffect(() => {
    setLvs(null); setLv('');
    if (loader === 'vanilla' || !mc) { setLvs([]); return; }
    call('loader_versions', { loader, mc }).then(setLvs).catch(() => setLvs([]));
  }, [loader, mc]);

  const starterSlugs = loader === 'vanilla' ? [] : Object.entries(starters).filter(([, on]) => on).flatMap(([k]) => STARTERS[k].mods[loader] || []);
  const unsupported = loader !== 'vanilla' && lvs && lvs.length === 0;

  const doImport = async () => {
    setErr('');
    const path = await pickFile([{ name: 'Modrinth modpack', extensions: ['mrpack'] }]);
    if (!path) return;
    setBusy(true);
    try {
      const id = await call('mrpack_import', { path });
      await ctx.refreshInstances(); ctx.setSelectedId(id); onClose();
      ctx.toast('Modpack imported. Installing the game now…', 'success');
      call('instance_install', { id }).catch((e) => ctx.toast(errText(e), 'error'));
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };

  const create = async () => {
    setBusy(true); setErr('');
    const [c1, c2] = ICON_CHOICES[icon];
    try {
      const inst = await call('instance_create', { data: { name, mc, loader, loader_version: lv, icon, c1, c2, ram, desc: '' } });
      await ctx.refreshInstances(); ctx.setSelectedId(inst.id); onClose();
      ctx.toast(`${name} created. Downloading Minecraft ${mc}…`, 'success');
      call('instance_install', { id: inst.id }).then(() => ctx.toast(`${name} is ready to play`, 'success')).catch((e) => ctx.toast(errText(e), 'error'));
      for (const slug of starterSlugs) {
        try { await call('content_install', { id: inst.id, source: 'modrinth', project: slug, title: slug }); } catch (e) { ctx.notify({ icon: 'TriangleAlert', title: `Couldn't add ${slug}`, body: errText(e), tone: 'bg-amber-500/10 text-amber-300' }); }
      }
      ctx.refreshInstances();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };

  const steps = ['Source', 'Details', 'Setup'];
  const [c1, c2] = ICON_CHOICES[icon];
  return (
    <Modal title="New instance" sub={`Step ${step + 1} of 3 · ${steps[step]}`} onClose={onClose} busy={busy}
      footer={<>
        <Btn variant="subtle" disabled={busy} onClick={() => (step ? setStep(step - 1) : onClose())}>{step ? 'Back' : 'Cancel'}</Btn>
        {step === 0 && <Btn variant="primary" disabled={busy} onClick={() => { if (src === 'browse') { onClose(); ctx.go('browse', { browse: { kind: 'modpack' } }); } else if (src === 'import') doImport(); else setStep(1); }}>{busy && <I.LoaderCircle size={14} className="animate-spin" />}{src === 'browse' ? 'Open modpack browser' : src === 'import' ? 'Choose .mrpack file' : 'Continue'}<I.ArrowRight size={14} /></Btn>}
        {step === 1 && <Btn variant="primary" disabled={!name.trim() || !mc || unsupported} onClick={() => setStep(2)}>Continue<I.ArrowRight size={14} /></Btn>}
        {step === 2 && <Btn variant="primary" disabled={busy} onClick={create}>{busy ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.Sparkles size={14} />}Create instance</Btn>}
      </>}>
      <div className="mb-4 flex gap-1.5">{steps.map((s, i) => <div key={s} className={cx('h-1 flex-1 rounded-full transition', i <= step ? 'bg-emerald-400' : 'bg-ink-700')} />)}</div>
      {err && <div className="mb-4 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-200 ring-1 ring-rose-400/25">{err}</div>}
      {step === 0 && (
        <div className="grid gap-3">
          {[['blank', I.Box, 'Blank instance', 'Pick a version and loader, add mods later'], ['import', I.Upload, 'Import a .mrpack file', 'A Modrinth modpack file, or one exported from Aetheris'], ['browse', I.Library, 'Start from a modpack', 'Browse thousands of Modrinth modpacks']].map(([v, Ic, t, d]) => (
            <button key={v} onClick={() => setSrc(v)} className={cx('flex items-center gap-4 rounded-xl p-4 text-left ring-1 transition', src === v ? 'bg-emerald-500/10 ring-emerald-400/50' : 'bg-white/[0.02] ring-white/[0.08] hover:bg-white/[0.04]')}>
              <div className={cx('grid h-11 w-11 place-items-center rounded-lg', src === v ? 'bg-emerald-500 text-ink-950' : 'bg-ink-700 text-slate-300')}><Ic size={20} /></div>
              <div className="flex-1"><div className="font-bold text-white">{t}</div><div className="text-[13px] text-slate-400">{d}</div></div>
              <div className={cx('h-5 w-5 rounded-full border-2', src === v ? 'border-emerald-400 bg-emerald-400 shadow-[inset_0_0_0_3px_#12151C]' : 'border-slate-600')} />
            </button>
          ))}
        </div>
      )}
      {step === 1 && (
        <div className="space-y-5">
          <Field label="Name" htmlFor="inst-name"><input id="inst-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Survival with friends" className={inputCls} /></Field>
          <div><div className="mb-1.5 text-xs font-bold text-slate-400">Icon</div>
            <div className="flex flex-wrap gap-2">{Object.keys(ICON_CHOICES).map((k) => { const Ic = I[k]; return <button key={k} onClick={() => setIcon(k)} aria-label={k} className={cx('grid h-11 w-11 place-items-center rounded-xl transition', icon === k ? 'ring-2 ring-white ring-offset-2 ring-offset-ink-900' : 'opacity-60 hover:opacity-100')} style={{ background: `linear-gradient(135deg,${ICON_CHOICES[k][0]},${ICON_CHOICES[k][1]})` }}><Ic size={20} className="text-white" /></button>; })}</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <div>
              <label htmlFor="inst-mc" className="mb-1.5 block text-xs font-bold text-slate-400">Minecraft</label>
              <select id="inst-mc" value={mc} onChange={(e) => setMc(e.target.value)} className="w-full rounded-lg bg-ink-950 px-3 py-2.5 font-mono text-sm text-white ring-1 ring-white/10">{versions.map((v) => <option key={v.id} value={v.id}>{v.id}{v.kind !== 'release' ? ` (${v.kind})` : ''}</option>)}</select>
              <label className="mt-2 flex items-center gap-2 text-[11px] text-slate-500"><input type="checkbox" checked={snapshots} onChange={(e) => setSnapshots(e.target.checked)} className="accent-emerald-500" />Show snapshots</label>
            </div>
            <div><div className="mb-1.5 text-xs font-bold text-slate-400">Loader</div><Segmented value={loader} onChange={setLoader} options={['vanilla', 'fabric', 'quilt', 'neoforge', 'forge'].map((v) => ({ value: v, label: loaderName(v) }))} size="sm" />
              {loader !== 'vanilla' && (
                <div className="mt-3">
                  {lvs === null ? <div className="flex items-center gap-2 text-xs text-slate-500"><I.LoaderCircle size={13} className="animate-spin" />Checking {loaderName(loader)} builds…</div>
                    : lvs.length === 0 ? <div className="text-xs text-amber-300">{loaderName(loader)} has no builds for Minecraft {mc}. Pick another version or loader.</div>
                    : <select aria-label="Loader version" value={lv} onChange={(e) => setLv(e.target.value)} className="rounded-lg bg-ink-950 px-3 py-2 font-mono text-xs text-white ring-1 ring-white/10"><option value="">Latest ({lvs[0]})</option>{lvs.slice(0, 40).map((v) => <option key={v} value={v}>{v}</option>)}</select>}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="space-y-5">
          {loader !== 'vanilla' && (
            <div><div className="mb-2 text-xs font-bold text-slate-400">Starter mods (from Modrinth)</div>
              {Object.entries(STARTERS).map(([k, s]) => { const Ic = I[s.icon]; return (
                <label key={k} className="flex cursor-pointer items-center gap-3 rounded-lg p-2.5 hover:bg-white/[0.03]">
                  <input type="checkbox" checked={starters[k]} onChange={(e) => setStarters({ ...starters, [k]: e.target.checked })} className="h-4 w-4 accent-emerald-500" />
                  <Ic size={16} className="text-slate-400" /><div className="flex-1"><div className="text-sm font-semibold text-white">{s.label}</div><div className="font-mono text-xs text-slate-500">{(s.mods[loader] || []).join(', ')}</div></div>
                </label>
              ); })}
            </div>
          )}
          <div><div className="mb-2 flex justify-between text-xs font-bold text-slate-400"><label htmlFor="inst-ram">Memory</label><span className="font-mono text-emerald-300">{ram} GB</span></div><Range id="inst-ram" value={ram} min={2} max={Math.max(4, Math.floor(ctx.sys.total_gb) - 2)} onChange={setRam} /></div>
          <div className="rounded-xl bg-cyan-500/[0.06] p-4 ring-1 ring-cyan-400/20">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-cyan-200"><I.ArrowDownToLine size={13} />Aetheris downloads all of this for you</div>
            <div className="mb-3 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-lg" style={{ background: `linear-gradient(135deg,${c1},${c2})` }}>{React.createElement(I[icon], { size: 18, className: 'text-white' })}</div><div><div className="font-bold text-white">{name}</div><div className="font-mono text-[11px] text-slate-400">{loaderName(loader)} {lv || (lvs?.[0] ?? '')} · {mc} · {ram} GB</div></div></div>
            <ul className="space-y-1.5 text-[13px] text-slate-300">
              <li className="flex items-center gap-2"><I.Check size={13} className="text-emerald-400" />Minecraft <span className="font-mono">{mc}</span> from Mojang's servers</li>
              {loader !== 'vanilla' && <li className="flex items-center gap-2"><I.Check size={13} className="text-emerald-400" />{loaderName(loader)} {lv || lvs?.[0]}</li>}
              {starterSlugs.length > 0 && <li className="flex items-center gap-2"><I.Check size={13} className="text-emerald-400" />{starterSlugs.length} starter mods matched to {loaderName(loader)} {mc}</li>}
              <li className="flex items-center gap-2"><I.Check size={13} className="text-emerald-400" />The right Java version, if you don't have it</li>
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------- manage instance ----------------

function ManageModal({ ctx, id, onClose }) {
  const inst = ctx.instances.find((i) => i.id === id);
  const [tab, setTab] = useState('mods');
  const [mods, setMods] = useState(null);
  const [q, setQ] = useState('');
  const [name, setName] = useState(inst?.name || '');
  const [icon, setIcon] = useState(inst?.icon || 'Compass');
  const [desc, setDesc] = useState(inst?.desc || '');
  const load = () => call('mods_list', { id }).then(setMods).catch((e) => ctx.toast(errText(e), 'error'));
  useEffect(() => { load(); }, [id]);
  if (!inst) return null;
  const shown = (mods || []).filter((m) => !q || (m.name + m.file + m.id).toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title={inst.name} sub={`${loaderName(inst.loader)} ${inst.mc} · ${inst.mod_count} mods`} onClose={() => { ctx.refreshInstances(); onClose(); }} width={760}
      footer={tab === 'general' ? <><span /><Btn variant="primary" onClick={async () => { try { await call('instance_update', { id, patch: { name, icon, c1: ICON_CHOICES[icon][0], c2: ICON_CHOICES[icon][1], desc } }); ctx.refreshInstances(); ctx.toast('Saved', 'success'); } catch (e) { ctx.toast(errText(e), 'error'); } }}><I.Save size={14} />Save</Btn></> : null}>
      <div className="mb-4"><Segmented value={tab} onChange={setTab} options={[{ value: 'mods', label: 'Mods' }, { value: 'general', label: 'General' }]} /></div>
      {tab === 'mods' && (
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            <div className="relative flex-1"><I.Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter installed mods" className={cx(inputCls, 'pl-9')} /></div>
            <Btn variant="primary" onClick={() => { onClose(); ctx.go('browse', { browse: { target: id, kind: 'mod' } }); }}><I.Plus size={14} />Add mods</Btn>
            <Btn onClick={() => call('open_path', { kind: 'mods', id })}><I.FolderOpen size={14} />Folder</Btn>
          </div>
          {mods === null ? <div className="flex justify-center py-10"><I.LoaderCircle className="animate-spin text-slate-500" /></div>
            : mods.length === 0 ? <Empty icon={I.Package} title="No mods yet" body={inst.loader === 'vanilla' ? 'Vanilla instances can\u2019t load mods.' : 'Add mods from the browser, or drop .jar files into the mods folder.'} />
            : <div className="divide-y divide-white/[0.05] rounded-xl bg-ink-950/50 ring-1 ring-white/[0.05]">
              {shown.map((m) => (
                <div key={m.file} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className={cx('min-w-0 flex-1', !m.enabled && 'opacity-50')}>
                    <div className="truncate text-[13px] font-semibold text-white">{m.name}{m.version && <span className="ml-2 font-mono text-[11px] font-normal text-slate-500">{m.version}</span>}</div>
                    <div className="truncate font-mono text-[11px] text-slate-500">{m.file}{m.loader !== 'unknown' && m.loader !== inst.loader && !(inst.loader === 'quilt' && m.loader === 'fabric') && !(inst.loader === 'neoforge' && m.loader === 'forge') && <span className="ml-2 text-amber-300">({m.loader} mod)</span>}</div>
                  </div>
                  <Toggle on={m.enabled} label={`Enable ${m.name}`} onChange={async (v) => { try { await call('mod_toggle', { id, file: m.file, enabled: v }); load(); } catch (e) { ctx.toast(errText(e), 'error'); } }} />
                  <button title="Delete" onClick={async () => { try { await call('mod_delete', { id, file: m.file }); load(); } catch (e) { ctx.toast(errText(e), 'error'); } }} className="text-slate-500 hover:text-rose-300"><I.Trash2 size={15} /></button>
                </div>
              ))}
            </div>}
        </div>
      )}
      {tab === 'general' && (
        <div className="space-y-5">
          <Field label="Name" htmlFor="m-name"><input id="m-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <Field label="Description" htmlFor="m-desc"><input id="m-desc" value={desc} onChange={(e) => setDesc(e.target.value)} className={inputCls} placeholder="Optional" /></Field>
          <div><div className="mb-1.5 text-xs font-bold text-slate-400">Icon</div>
            <div className="flex flex-wrap gap-2">{Object.keys(ICON_CHOICES).map((k) => { const Ic = I[k]; return <button key={k} onClick={() => setIcon(k)} aria-label={k} className={cx('grid h-10 w-10 place-items-center rounded-xl', icon === k ? 'ring-2 ring-white ring-offset-2 ring-offset-ink-900' : 'opacity-60 hover:opacity-100')} style={{ background: `linear-gradient(135deg,${ICON_CHOICES[k][0]},${ICON_CHOICES[k][1]})` }}><Ic size={18} className="text-white" /></button>; })}</div>
          </div>
          <p className="text-xs text-slate-500">Memory, Java and JVM flags are in the Tuner.</p>
        </div>
      )}
    </Modal>
  );
}
