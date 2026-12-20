import React, { useState, useEffect } from 'react';
import { call, errText, loaderName, recRam } from '../api';
import { I, cx, Card, Btn, Badge, LoaderBadge, Range, SectionTitle, InstIcon, CopyBtn, Empty } from '../ui';

const PRESETS = {
  vanilla: { name: 'Vanilla+', icon: 'Leaf', desc: 'Low-latency ZGC on Java 21+, light G1 on older Java. Great for lightly modded play.', gc: 'ZGC / G1' },
  heavy: { name: 'Heavy Modpack (Aikar\u2019s Flags)', icon: 'Flame', desc: 'The community standard for 150+ mod packs. Smooth, short GC pauses.', gc: 'G1GC, Aikar\u2019s tuning' },
  potato: { name: 'Low-End Potato PC', icon: 'Snail', desc: 'For 8 GB laptops and integrated graphics. Pair with Sodium and FerriteCore.', gc: 'G1GC, small heap' },
};
const javaFor = (mc) => { const p = mc.split('.').map(Number); if (p[0] !== 1) return 25; const [, mi, pa = 0] = p; if (mi > 20 || (mi === 20 && pa >= 5)) return 21; if (mi >= 17) return 17; return 8; };

export default function Tuner({ ctx }) {
  const [id, setId] = useState(ctx.focus.perf || ctx.selectedId || ctx.instances[0]?.id);
  useEffect(() => { if (ctx.focus.perf) ctx.setFocus((x) => ({ ...x, perf: null })); }, []);
  const inst = ctx.instances.find((i) => i.id === id);
  const [runtimes, setRuntimes] = useState(null);
  const [args, setArgs] = useState('');
  const [custom, setCustom] = useState(null);
  const [scan, setScan] = useState(null);
  const [scanning, setScanning] = useState(false);
  const loadJava = () => call('java_list').then(setRuntimes).catch(() => setRuntimes([]));
  useEffect(() => { loadJava(); }, []);
  useEffect(() => { if (!inst) return; setCustom(inst.custom_args ?? null); call('jvm_args_preview', { id: inst.id }).then(setArgs).catch(() => {}); setScan(null); }, [inst?.id, inst?.ram, inst?.preset]);
  useEffect(() => { const t = Object.values(ctx.tasks).find((t) => t.kind === 'java' && t.state === 'done'); if (t) loadJava(); }, [ctx.tasks]);
  if (!inst) return <div className="p-7"><Empty icon={I.Gauge} title="No instances yet" body="Create an instance to tune its memory and Java." /></div>;

  const update = async (patch, msg) => { try { await call('instance_update', { id: inst.id, patch }); await ctx.refreshInstances(); if (msg) ctx.toast(msg, 'success'); } catch (e) { ctx.toast(errText(e), 'error'); } };
  const total = Math.max(4, Math.round(ctx.sys.total_gb || 8));
  const maxRam = Math.max(2, total - 2);
  const [rmin, rmax] = recRam(inst.mod_count);
  const zone = inst.ram < rmin ? '#F43F5E' : inst.ram > rmax + 2 ? '#F59E0B' : '#10B981';
  const need = javaFor(inst.mc);
  const usable = (runtimes || []).filter((r) => r.major === need || (need >= 17 && r.major > need));
  const runScan = async () => { setScanning(true); setScan(null); try { setScan(await call('prelaunch_check', { id: inst.id })); } catch (e) { ctx.toast(errText(e), 'error'); } finally { setScanning(false); } };
  const fix = async (f) => { try { ctx.toast(await call('apply_fix', { id: inst.id, action: f.action }), 'success'); await ctx.refreshInstances(); runScan(); } catch (e) { ctx.toast(errText(e), 'error'); } };
  const statusIcon = { pass: <I.CircleCheck size={16} className="text-emerald-400" />, warn: <I.TriangleAlert size={16} className="text-amber-400" />, fail: <I.CircleX size={16} className="text-rose-400" /> };

  return (
    <div className="mx-auto max-w-[1400px] p-5 md:p-7">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <InstIcon inst={inst} size={44} />
        <div className="flex-1"><div className="text-xs font-semibold text-slate-500">Tuning</div>
          <select aria-label="Instance to tune" value={inst.id} onChange={(e) => setId(e.target.value)} className="-ml-1 rounded-lg bg-transparent px-1 text-xl font-extrabold text-white focus:bg-ink-900">{ctx.instances.map((i) => <option key={i.id} value={i.id} className="bg-ink-900 text-base">{i.name}</option>)}</select></div>
        <div className="flex gap-2"><LoaderBadge loader={inst.loader} /><Badge mono className="bg-white/5 text-slate-300 ring-white/10">MC {inst.mc}</Badge><Badge className="bg-white/5 text-slate-300 ring-white/10">{inst.mod_count} mods</Badge></div>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-5">
          <Card className="p-5">
            <SectionTitle icon={I.MemoryStick} right={<span className="font-mono text-xs text-slate-500">{total} GB in this PC</span>}>Memory allocation</SectionTitle>
            <div className="flex items-end gap-3"><span className="font-mono text-5xl font-semibold leading-none" style={{ color: zone }}>{inst.ram}</span><span className="mb-1 text-lg font-bold text-slate-400">GB</span>
              <span className="mb-1.5 ml-auto text-right text-[13px] text-slate-400">{inst.ram < rmin ? 'Too low: expect stutter and out-of-memory crashes' : inst.ram > rmax + 2 ? 'More than needed: longer GC pauses' : 'Right in the sweet spot'}</span></div>
            <div className="relative mt-5">
              <div className="pointer-events-none absolute -top-2.5 h-1 rounded-full bg-emerald-400/50" style={{ left: `${((rmin - 1) / (maxRam - 1)) * 100}%`, width: `${((Math.min(rmax, maxRam) - rmin) / (maxRam - 1)) * 100}%` }} />
              <Range id="perf-ram" value={inst.ram} min={1} max={maxRam} color={zone} onChange={(v) => update({ ram: v, custom_args: null })} />
              <div className="mt-2 flex justify-between font-mono text-[10px] text-slate-600"><span>1 GB</span><span>{Math.round(maxRam / 2)}</span><span>{maxRam} GB</span></div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-emerald-500/[0.06] p-3 text-[13px] ring-1 ring-emerald-400/20">
              <I.Sparkles size={16} className="text-emerald-400" /><span className="flex-1 text-slate-300">Recommended <b className="text-white">{rmin}–{rmax} GB</b> for {inst.mod_count} mods. Leaves {total - inst.ram} GB for Windows and other apps.</span>
              {(inst.ram < rmin || inst.ram > rmax) && <Btn variant="primary" className="py-1.5" onClick={() => update({ ram: Math.min(rmax, maxRam), custom_args: null })}>Use {Math.min(rmax, maxRam)} GB</Btn>}
            </div>
          </Card>
          <div>
            <h3 className="mb-3 text-[13px] font-bold text-slate-200">Optimisation presets</h3>
            <div className="grid gap-3 md:grid-cols-3">
              {Object.entries(PRESETS).map(([k, p]) => { const Ic = I[p.icon]; const on = inst.preset === k && !inst.custom_args; return (
                <button key={k} onClick={() => update({ preset: k, custom_args: null, ram: k === 'potato' ? Math.min(inst.ram, 3) : k === 'heavy' ? Math.max(inst.ram, Math.min(rmin, maxRam)) : inst.ram }, `${p.name} applied`)} className={cx('glass rounded-2xl p-4 text-left transition', on ? 'bg-emerald-500/[0.06] ring-1 ring-emerald-400/60' : 'hover:border-white/15')}>
                  <div className="flex items-center justify-between"><div className={cx('grid h-10 w-10 place-items-center rounded-xl', on ? 'bg-emerald-500 text-ink-950' : 'bg-ink-700 text-slate-300')}><Ic size={18} /></div>{on && <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30"><I.Check size={11} />Active</Badge>}</div>
                  <div className="mt-3 font-bold text-white">{p.name}</div><div className="mt-1 text-xs text-slate-400">{p.desc}</div><div className="mt-3 font-mono text-[11px] text-slate-500">{p.gc}</div>
                </button>
              ); })}
            </div>
          </div>
          <Card className="p-5">
            <SectionTitle icon={I.Terminal} right={<div className="flex gap-2">{custom !== null && <Btn variant="subtle" className="py-1 text-xs" onClick={() => { setCustom(null); update({ custom_args: null }, 'Back to preset flags'); }}>Reset</Btn>}{custom !== null && custom !== (inst.custom_args ?? null) && <Btn variant="primary" className="py-1 text-xs" onClick={() => update({ custom_args: custom }, 'Custom flags saved')}>Save</Btn>}<CopyBtn text={custom ?? args} className="py-1 text-xs" /></div>}>JVM arguments</SectionTitle>
            <textarea id="perf-args" value={custom ?? args} onChange={(e) => setCustom(e.target.value)} spellCheck="false" rows={5} className="w-full resize-y rounded-xl bg-[#07090C] p-3.5 font-mono text-[12px] leading-relaxed text-emerald-200/90 ring-1 ring-white/[0.07] focus:outline-none focus:ring-cyan-400/40" />
            <p className="mt-2 text-[11px] text-slate-500">{inst.custom_args ? 'Using your custom flags (they replace the memory slider and preset).' : `Generated from the ${PRESETS[inst.preset]?.name || 'preset'} and your memory setting. Edit and Save to use custom flags.`}</p>
          </Card>
        </div>
        <div className="space-y-5">
          <Card className="p-5">
            <SectionTitle icon={I.Coffee} right={<Btn variant="subtle" className="py-1 text-xs" onClick={() => { setRuntimes(null); loadJava(); }}><I.RefreshCw size={13} />Rescan</Btn>}>Java runtimes</SectionTitle>
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-cyan-500/[0.07] px-3 py-2 text-xs text-cyan-200 ring-1 ring-cyan-400/20"><I.Info size={14} className="shrink-0" /><span>Minecraft {inst.mc} needs <b className="font-mono">Java {need}</b>. Aetheris picks it, and downloads it if missing.</span></div>
            <label className="mb-3 block text-xs font-bold text-slate-400">Java for this instance
              <select value={inst.java_home || ''} onChange={(e) => update({ java_home: e.target.value || null }, 'Java choice saved')} className="mt-1.5 w-full rounded-lg bg-ink-950 px-3 py-2 font-mono text-xs text-white ring-1 ring-white/10">
                <option value="">Automatic (recommended)</option>
                {usable.map((r) => <option key={r.home} value={r.home}>Java {r.major} · {r.vendor} {r.version}</option>)}
              </select>
            </label>
            <div className="space-y-2">
              {runtimes === null ? <div className="flex justify-center py-6"><I.LoaderCircle className="animate-spin text-slate-500" /></div> : [8, 17, 21, 25].map((m) => {
                const r = runtimes.find((x) => x.major === m);
                const dl = Object.values(ctx.tasks).find((t) => t.kind === 'java' && t.state === 'running' && t.name.includes(`Java ${m}`));
                return (
                  <div key={m} className={cx('rounded-xl p-3 ring-1', m === need ? 'bg-emerald-500/[0.06] ring-emerald-400/30' : 'bg-white/[0.02] ring-white/[0.05]')}>
                    <div className="flex items-center gap-3">
                      <div className={cx('grid h-9 w-9 place-items-center rounded-lg font-mono text-sm font-bold', r ? 'bg-ink-700 text-white' : 'bg-ink-800 text-slate-500')}>{m}</div>
                      <div className="min-w-0 flex-1"><div className="flex items-center gap-1.5 text-[13px] font-bold text-white">Java {m}{m === need && <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">Needed</Badge>}</div><div className="truncate font-mono text-[11px] text-slate-500">{r ? `${r.vendor} ${r.version}${r.managed ? ' · managed by Aetheris' : ''}` : 'Not installed · downloads automatically when needed'}</div></div>
                      {r ? <I.CircleCheck size={17} className="text-emerald-400" /> : dl ? <span className="font-mono text-xs text-cyan-300"><I.LoaderCircle size={14} className="inline animate-spin" /></span>
                        : <Btn variant="cyan" className="py-1.5 text-xs" onClick={() => call('java_install', { major: m }).then(loadJava).catch((e) => ctx.toast(errText(e), 'error'))}><I.Download size={13} />Install</Btn>}
                    </div>
                    {r && <div className="mt-1.5 truncate font-mono text-[10px] text-slate-600">{r.home}</div>}
                  </div>
                );
              })}
              {(runtimes || []).filter((r) => ![8, 17, 21, 25].includes(r.major)).map((r) => <div key={r.home} className="truncate rounded-lg px-3 py-1.5 font-mono text-[11px] text-slate-500">Also found: Java {r.major} ({r.vendor})</div>)}
            </div>
          </Card>
          <Card className="p-5">
            <SectionTitle icon={I.ShieldCheck}>Pre-launch check</SectionTitle>
            <p className="mb-4 text-[13px] text-slate-400">Checks {inst.name} for the problems behind most modded crashes, before you sit through a long launch.</p>
            {!scan ? <Btn variant="primary" className="w-full" disabled={scanning} onClick={runScan}>{scanning ? <I.LoaderCircle size={15} className="animate-spin" /> : <I.ShieldCheck size={15} />}Run check on {inst.name}</Btn> : (
              <div className="space-y-1.5">
                {scan.map((c) => (
                  <div key={c.name} className="fade-up rounded-lg bg-white/[0.03] p-2.5">
                    <div className="flex items-center gap-2.5">{statusIcon[c.status]}<span className="flex-1 text-[13px] font-semibold text-slate-200">{c.name}</span>{c.fix && c.status !== 'pass' && <Btn variant={c.status === 'fail' ? 'danger' : 'ghost'} className="px-2 py-1 text-xs" onClick={() => fix(c.fix)}><I.Wrench size={12} />{c.fix.label}</Btn>}</div>
                    <div className={cx('ml-[26px] mt-0.5 text-xs', c.status === 'fail' ? 'text-rose-300' : c.status === 'warn' ? 'text-amber-200/80' : 'text-slate-500')}>{c.detail}</div>
                  </div>
                ))}
                <Btn className="mt-2 w-full" onClick={runScan}><I.RotateCcw size={14} />Run again</Btn>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
