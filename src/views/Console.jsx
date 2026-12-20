import React, { useState, useEffect } from 'react';
import { call, errText } from '../api';
import { I, cx, Btn, InstIcon, LogViewer, Empty } from '../ui';

function Explainer({ ctx, inst, lines, onClose, onFocus }) {
  const [a, setA] = useState(null);
  const [phase, setPhase] = useState(0);
  const [applying, setApplying] = useState(null);
  const fromEvent = ctx.games[inst.id]?.analysis;
  const run = async () => {
    setPhase(0); setA(null);
    const t1 = setTimeout(() => setPhase(1), 350), t2 = setTimeout(() => setPhase(2), 700);
    try {
      const r = fromEvent || await call('crash_analyze', { id: inst.id });
      setTimeout(() => { setA(r); setPhase(3); }, 900);
    } catch (e) { ctx.toast(errText(e), 'error'); }
    return () => { clearTimeout(t1); clearTimeout(t2); };
  };
  useEffect(() => { run(); }, [inst.id, fromEvent]);
  const steps = [`Reading ${lines.length.toLocaleString()} log lines`, 'Matching known crash patterns', `Checking ${inst.mod_count} mod files`];
  const evidence = (a?.evidence || []).map((id) => lines.find((l) => l.id === id)).filter(Boolean);
  const apply = async (f) => {
    setApplying(f.label);
    try { const msg = await call('apply_fix', { id: inst.id, action: f.action }); ctx.toast(msg, 'success', f.action.type === 'OpenUrl' ? undefined : { label: 'Play', fn: () => { ctx.go('home'); ctx.launch(inst.id); } }); ctx.refreshInstances(); }
    catch (e) { ctx.toast(errText(e), 'error'); } finally { setApplying(null); }
  };
  return (
    <div className="fade-up flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-violet-400/20 bg-gradient-to-b from-violet-500/[0.08] to-ink-900/80">
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3"><div className="grid h-8 w-8 place-items-center rounded-lg bg-violet-500/20 text-violet-300"><I.BrainCircuit size={17} /></div><div className="flex-1"><div className="text-sm font-bold text-white">Crash analyzer</div><div className="text-[11px] text-slate-500">{inst.name} · runs on this PC</div></div><button onClick={run} title="Analyze again" className="mr-1 text-slate-500 hover:text-white"><I.RefreshCw size={15} /></button><button onClick={onClose} className="text-slate-500 hover:text-white" aria-label="Close analyzer"><I.X size={16} /></button></div>
      <div className="flex-1 space-y-4 overflow-y-auto scroll-thin p-4">
        <div className="space-y-1.5">{steps.map((s, i) => <div key={s} className={cx('flex items-center gap-2 text-xs', phase > i ? 'text-slate-400' : phase === i ? 'text-violet-200' : 'text-slate-600')}>{phase > i ? <I.Check size={13} className="text-emerald-400" /> : phase === i ? <I.LoaderCircle size={13} className="animate-spin" /> : <span className="h-3 w-3 rounded-full border border-slate-700" />}{s}</div>)}</div>
        {a && phase >= 3 && (
          <div className="fade-up space-y-4">
            <div className={cx('rounded-xl p-3.5 ring-1', a.found ? 'bg-rose-500/[0.08] ring-rose-400/25' : 'bg-slate-500/[0.08] ring-white/10')}>
              <div className="flex items-center justify-between"><span className={cx('text-[11px] font-bold', a.found ? 'text-rose-300' : 'text-slate-400')}>{a.found ? 'Likely cause' : 'Result'}</span>{a.found && <span className="font-mono text-[11px] text-rose-200/70">{a.confidence}% confident</span>}</div>
              <p className="mt-1.5 text-[14px] font-semibold leading-snug text-white">{a.title}</p>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-300">{a.explanation}</p>
            </div>
            {evidence.length > 0 && <div><div className="mb-1.5 text-[11px] font-bold text-slate-500">Evidence in your log</div>
              {evidence.map((l) => <button key={l.id} onClick={() => onFocus([l.id])} className="mb-1 block w-full truncate rounded-md bg-ink-950/70 px-2.5 py-1.5 text-left font-mono text-[11px] text-slate-400 hover:text-amber-200 hover:ring-1 hover:ring-amber-400/30">{l.msg}</button>)}</div>}
            {a.fixes.length > 0 && <div><div className="mb-1.5 text-[11px] font-bold text-slate-500">Suggested fixes</div>
              {a.fixes.map((f) => (
                <button key={f.label} disabled={!!applying} onClick={() => apply(f)} className={cx('mb-2 flex w-full items-center gap-3 rounded-xl p-3 text-left ring-1 disabled:opacity-60', f.recommended ? 'bg-emerald-500/10 ring-emerald-400/30 hover:bg-emerald-500/15' : 'bg-white/[0.02] ring-white/[0.06] hover:bg-white/[0.04]')}>
                  {applying === f.label ? <I.LoaderCircle size={16} className="animate-spin text-emerald-300" /> : <I.Wrench size={16} className={f.recommended ? 'text-emerald-300' : 'text-slate-400'} />}
                  <div className="flex-1"><div className="text-[13px] font-bold text-white">{f.label}</div>{f.detail && <div className="text-[11px] text-slate-400">{f.detail}</div>}</div><I.ArrowRight size={15} className="text-slate-400" />
                </button>
              ))}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ConsoleView({ ctx }) {
  const [id, setId] = useState(ctx.focus.console || Object.keys(ctx.games).find((k) => ctx.games[k].state === 'running') || ctx.selectedId || ctx.instances[0]?.id);
  const [explain, setExplain] = useState(!!ctx.focus.explain);
  const [focusIds, setFocusIds] = useState([]);
  useEffect(() => { if (ctx.focus.console || ctx.focus.explain) ctx.setFocus((x) => ({ ...x, console: null, explain: false })); }, []);
  useEffect(() => { if (id) ctx.loadLogs(id); setFocusIds([]); }, [id]);
  const inst = ctx.instances.find((i) => i.id === id);
  if (!inst) return <div className="p-7"><Empty icon={I.SquareTerminal} title="No instances yet" body="Create an instance in the Library, then its logs appear here." /></div>;
  const lines = ctx.logs[id] || [];
  return (
    <div className="mx-auto flex h-full max-w-[1500px] flex-col p-5 md:p-7">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {ctx.instances.map((i) => (
            <button key={i.id} onClick={() => setId(i.id)} className={cx('flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold ring-1 ring-inset transition', i.id === id ? 'bg-ink-700 text-white ring-white/15' : 'text-slate-400 ring-white/[0.06] hover:text-white')}>
              <InstIcon inst={i} size={20} className="rounded-md" />{i.name}
              {ctx.games[i.id]?.state === 'running' && <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 pulse-dot" />}
              {i.last_crashed && <I.TriangleAlert size={12} className="text-rose-400" />}
            </button>
          ))}
        </div>
        <Btn variant={explain ? 'ghost' : 'violet'} className="ml-auto" onClick={() => setExplain(!explain)}><I.BrainCircuit size={15} />{explain ? 'Hide analyzer' : 'Crash analyzer'}</Btn>
      </div>
      <div className={cx('grid min-h-0 flex-1 gap-4', explain && 'lg:grid-cols-[minmax(0,1fr)_380px]')}>
        <div className="min-h-[420px]"><LogViewer lines={lines} focusIds={focusIds} empty="No log yet. Launch this instance to see its output." onClear={() => { call('game_logs_clear', { id }); ctx.setLogs((m) => ({ ...m, [id]: [] })); }} /></div>
        {explain && <div className="min-h-[420px]"><Explainer ctx={ctx} inst={inst} lines={lines} onClose={() => setExplain(false)} onFocus={setFocusIds} /></div>}
      </div>
    </div>
  );
}
