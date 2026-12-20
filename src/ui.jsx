// Shared UI building blocks (from the prototype's design system).
import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as Icons from './icons';
import { LOADER_NAME } from './api';

export const I = Icons;
export const cx = (...a) => a.filter(Boolean).join(' ');
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export const seeded = (seed) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

export const LOADER_STYLE = {
  fabric: 'text-amber-200 bg-amber-400/10 ring-amber-300/25',
  neoforge: 'text-orange-200 bg-orange-500/10 ring-orange-400/25',
  forge: 'text-sky-200 bg-sky-500/10 ring-sky-400/25',
  quilt: 'text-violet-200 bg-violet-500/10 ring-violet-400/25',
  vanilla: 'text-emerald-200 bg-emerald-500/10 ring-emerald-400/25',
};

export function Badge({ children, className, mono, title }) {
  return <span title={title} className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap', mono && 'font-mono font-medium', className)}>{children}</span>;
}
export function LoaderBadge({ loader }) { return <Badge className={LOADER_STYLE[loader] || LOADER_STYLE.vanilla}>{LOADER_NAME[loader] || loader}</Badge>; }

export function Toggle({ on, onChange, label, id, disabled }) {
  return (
    <button id={id} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40', on ? 'bg-emerald-500 shadow-[0_0_16px_-2px_rgba(16,185,129,.7)]' : 'bg-ink-600')}>
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}

export function Segmented({ value, options, onChange, size = 'md', disabled }) {
  return (
    <div className={cx('inline-flex flex-wrap rounded-lg bg-ink-950/70 p-1 ring-1 ring-white/[0.06]', disabled && 'pointer-events-none opacity-50')}>
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value, l = typeof o === 'string' ? o : o.label;
        return <button key={v} onClick={() => onChange(v)} className={cx('rounded-md font-semibold capitalize transition', size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-[13px]', value === v ? 'bg-ink-700 text-white shadow ring-1 ring-white/10' : 'text-slate-400 hover:text-slate-200')}>{l}</button>;
      })}
    </div>
  );
}

export function Range({ value, min, max, step = 1, onChange, color = '#10B981', id }) {
  const p = ((value - min) / (max - min)) * 100;
  return <input id={id} type="range" className="rng" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ '--p': p + '%', '--c': color }} />;
}

export function Btn({ children, onClick, variant = 'ghost', className, disabled, title, type }) {
  const v = {
    primary: 'bg-emerald-500 text-ink-950 hover:bg-emerald-400 shadow-[0_6px_20px_-6px_rgba(16,185,129,.7)]',
    cyan: 'bg-cyan-500 text-ink-950 hover:bg-cyan-400',
    violet: 'bg-violet-500 text-white hover:bg-violet-400 shadow-[0_6px_24px_-6px_rgba(139,92,246,.8)]',
    ghost: 'bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] ring-1 ring-inset ring-white/[0.08]',
    danger: 'bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 ring-1 ring-inset ring-rose-400/25',
    subtle: 'text-slate-400 hover:text-white hover:bg-white/[0.05]',
  }[variant];
  return <button type={type || 'button'} title={title} disabled={disabled} onClick={onClick} className={cx('inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition active:scale-[.98] disabled:opacity-40 disabled:pointer-events-none', v, className)}>{children}</button>;
}

export function Card({ children, className, ...p }) { return <div className={cx('glass rounded-2xl', className)} {...p}>{children}</div>; }

export function SectionTitle({ icon: Ic, children, right }) {
  return <div className="mb-3 flex items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-[13px] font-bold text-slate-200">{Ic && <Ic size={15} className="text-emerald-400" />}{children}</h3>{right}</div>;
}

export function useOutside(ref, onOut, active) {
  useEffect(() => {
    if (!active) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onOut(); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [active]);
}

export function CopyBtn({ text, label = 'Copy', className }) {
  const [ok, setOk] = useState(false);
  return <Btn className={className} onClick={() => { navigator.clipboard?.writeText(text).catch(() => {}); setOk(true); setTimeout(() => setOk(false), 1400); }}>{ok ? <I.Check size={14} className="text-emerald-400" /> : <I.Copy size={14} />}{ok ? 'Copied' : label}</Btn>;
}

export function Field({ label, htmlFor, children, hint }) {
  return <div><label htmlFor={htmlFor} className="mb-1.5 block text-xs font-bold text-slate-400">{label}</label>{children}{hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}</div>;
}
export const inputCls = 'w-full rounded-lg bg-ink-950 px-3.5 py-2.5 text-[14px] text-white ring-1 ring-white/10 placeholder:text-slate-600 focus:outline-none focus:ring-emerald-400/60';

/** Minecraft-style face: the player's real skin when we have it, otherwise a generated one. */
export function PlayerHead({ name, skin, size = 28, className }) {
  if (skin) {
    return (
      <div className={cx('relative shrink-0 overflow-hidden rounded-md', className)} style={{ width: size, height: size }}>
        <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${skin})`, backgroundSize: `${size * 8}px auto`, backgroundPosition: `-${size}px -${size}px`, imageRendering: 'pixelated' }} />
        <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${skin})`, backgroundSize: `${size * 8}px auto`, backgroundPosition: `-${size * 5}px -${size}px`, imageRendering: 'pixelated' }} />
      </div>
    );
  }
  return <PixelHead name={name} size={size} className={className} />;
}

export function PixelHead({ name = 'Steve', size = 28, className }) {
  const px = useMemo(() => {
    const r = seeded(hash(name));
    const skins = ['#F2C9A1', '#D9A066', '#8D5524', '#C68642', '#FFDBAC', '#7FB069'];
    const hairs = ['#3B2416', '#1F1F1F', '#C48A3A', '#7C3AED', '#0EA5E9', '#E11D48', '#E5E7EB'];
    const eyes = ['#2563EB', '#16A34A', '#7C2D12', '#111827'];
    const skin = skins[Math.floor(r() * skins.length)], hair = hairs[Math.floor(r() * hairs.length)], eye = eyes[Math.floor(r() * eyes.length)];
    const out = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      let c = skin;
      if (y < 2 || (y === 2 && (x === 0 || x === 7))) c = hair;
      if (y === 4 && (x === 1 || x === 5)) c = '#fff';
      if (y === 4 && (x === 2 || x === 6)) c = eye;
      if (y === 6 && x > 2 && x < 5) c = '#7A3E2A';
      out.push(<rect key={x + '-' + y} x={x} y={y} width="1.02" height="1.02" fill={c} />);
    }
    return out;
  }, [name]);
  return <svg viewBox="0 0 8 8" width={size} height={size} className={cx('rounded-md shrink-0', className)} style={{ imageRendering: 'pixelated' }}>{px}</svg>;
}

/** Seeded voxel landscape banner (no image files needed). */
export function Landscape({ seed, c1 = '#06B6D4', c2 = '#1E3A8A', className, stars = true }) {
  const art = useMemo(() => {
    const r = seeded(hash(seed + 'x'));
    const layer = (base, amp, step) => {
      let h = base, d = `M0 400 L0 ${h}`;
      for (let x = 0; x <= 1200; x += step) { h = clamp(h + (r() - 0.5) * amp, base - amp * 1.6, base + amp); d += ` L${x} ${Math.round(h)} L${x + step} ${Math.round(h)}`; }
      return d + ' L1200 400 Z';
    };
    return { far: layer(230, 60, 40), mid: layer(285, 46, 30), near: layer(340, 30, 24), stars: Array.from({ length: 46 }, () => [r() * 1200, r() * 210, r() * 1.6 + 0.6, r() * 3]), sun: [700 + r() * 380, 80 + r() * 60] };
  }, [seed]);
  const g = 'g' + hash(seed);
  return (
    <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={g + 's'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#05070B" /><stop offset=".55" stopColor={c2} stopOpacity=".85" /><stop offset="1" stopColor={c1} stopOpacity=".9" /></linearGradient>
        <radialGradient id={g + 'g'}><stop offset="0" stopColor={c1} stopOpacity=".9" /><stop offset="1" stopColor={c1} stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="1200" height="400" fill={`url(#${g}s)`} />
      {stars && art.stars.map(([x, y, s, d], i) => <rect key={i} x={x} y={y} width={s} height={s} fill="#fff" style={{ animation: `twinkle ${2 + d}s ${d}s infinite` }} />)}
      <circle cx={art.sun[0]} cy={art.sun[1]} r="120" fill={`url(#${g}g)`} />
      <rect x={art.sun[0] - 22} y={art.sun[1] - 22} width="44" height="44" fill="#fff" opacity=".9" />
      <path d={art.far} fill={c2} opacity=".55" />
      <path d={art.mid} fill="#0B0D11" opacity=".55" />
      <path d={art.near} fill="#0B0D11" opacity=".92" />
    </svg>
  );
}

export const ICON_CHOICES = { Compass: ['#06B6D4', '#1E3A8A'], Pickaxe: ['#94A3B8', '#334155'], Sword: ['#EF4444', '#7F1D1D'], Flame: ['#F97316', '#7C2D12'], Gem: ['#A855F7', '#4C1D95'], Leaf: ['#10B981', '#065F46'], Rocket: ['#06B6D4', '#6366F1'], Cog: ['#F59E0B', '#B45309'], Mountain: ['#38BDF8', '#0F172A'], Feather: ['#F472B6', '#7C3AED'] };

export function InstIcon({ inst, size = 40, className }) {
  const Ic = I[inst?.icon] || I.Box;
  return <div className={cx('grid shrink-0 place-items-center rounded-xl ring-1 ring-white/15', className)} style={{ width: size, height: size, background: `linear-gradient(135deg, ${inst?.c1 || '#06B6D4'}, ${inst?.c2 || '#1E3A8A'})` }}><Ic size={size * 0.48} className="text-white drop-shadow" /></div>;
}

export function Ring({ value, max, label, sub, color }) {
  const p = clamp(max ? value / max : 0, 0, 1), r = 38, C = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4">
      <svg width="88" height="88" viewBox="0 0 96 96" className="-rotate-90 shrink-0">
        <circle cx="48" cy="48" r={r} fill="none" stroke="#232834" strokeWidth="8" />
        <circle cx="48" cy="48" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - p)} style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)', filter: `drop-shadow(0 0 6px ${color}88)` }} />
      </svg>
      <div className="min-w-0"><div className="text-xs font-semibold text-slate-400">{label}</div><div className="font-mono text-2xl font-semibold text-white">{sub}</div></div>
    </div>
  );
}

export function Spark({ data, color = '#10B981' }) {
  const w = 300, h = 56;
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - (clamp(v, 0, 100) / 100) * h}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-14 w-full">
      <defs><linearGradient id="spk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill="url(#spk)" /><polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Modal({ title, sub, onClose, children, footer, width = 620, busy }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, [busy]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="fade-up flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl" style={{ maxWidth: width }}>
        <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
          <div><h2 className="text-lg font-bold text-white">{title}</h2>{sub && <p className="text-xs text-slate-500">{sub}</p>}</div>
          <button onClick={onClose} disabled={busy} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white disabled:opacity-30" aria-label="Close"><I.X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto scroll-thin px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-ink-950/40 px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, body, confirmLabel = 'Confirm', danger, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} width={460} busy={busy}
      footer={<><Btn variant="subtle" onClick={onClose} disabled={busy}>Cancel</Btn><Btn variant={danger ? 'danger' : 'primary'} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>{busy && <I.LoaderCircle size={14} className="animate-spin" />}{confirmLabel}</Btn></>}>
      <div className="text-[14px] leading-relaxed text-slate-300">{body}</div>
    </Modal>
  );
}

export function Empty({ icon: Ic = I.Box, title, body, action }) {
  return (
    <div className="grid place-items-center gap-3 rounded-2xl border border-dashed border-white/10 px-6 py-14 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/[0.04] ring-1 ring-white/10"><Ic size={22} className="text-slate-400" /></div>
      <div className="font-bold text-white">{title}</div>
      {body && <p className="max-w-md text-sm text-slate-400">{body}</p>}
      {action}
    </div>
  );
}

export function lvlColor(l) { return { INFO: 'text-sky-300', WARN: 'text-amber-300', ERROR: 'text-rose-400', DEBUG: 'text-slate-500', CMD: 'text-emerald-300' }[l] || 'text-slate-300'; }

function hl(text, q) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{hl(text.slice(i + q.length), q)}</>;
}

/** Colour-coded log viewer with level filters, search, follow and copy. */
export function LogViewer({ lines, compact, onClear, focusIds = [], footer, empty = 'No log lines yet.' }) {
  const [q, setQ] = useState('');
  const [lv, setLv] = useState({ INFO: true, WARN: true, ERROR: true, DEBUG: !compact });
  const [follow, setFollow] = useState(true);
  const box = useRef(null);
  const counts = useMemo(() => lines.reduce((a, l) => (a[l.lvl] = (a[l.lvl] || 0) + 1, a), {}), [lines]);
  const shown = useMemo(() => lines.filter((l) => (lv[l.lvl] ?? true) && (!q || (l.msg + l.src).toLowerCase().includes(q.toLowerCase()))), [lines, lv, q]);
  const visible = shown.length > 3000 ? shown.slice(-3000) : shown;
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight; }, [shown.length, follow]);
  useEffect(() => {
    if (focusIds.length && box.current) {
      const el = box.current.querySelector(`[data-id="${focusIds[0]}"]`);
      if (el) { setFollow(false); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    }
  }, [focusIds.join()]);
  const chip = { INFO: 'text-sky-300 ring-sky-400/30 bg-sky-500/10', WARN: 'text-amber-300 ring-amber-400/30 bg-amber-500/10', ERROR: 'text-rose-300 ring-rose-400/30 bg-rose-500/10', DEBUG: 'text-slate-300 ring-slate-400/25 bg-slate-500/10' };
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-[#07090C] ring-1 ring-white/[0.07]">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <div className="relative w-56 max-w-full"><I.Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter logs" aria-label="Filter logs" className="h-8 w-full rounded-md bg-white/[0.04] pl-8 pr-2 font-mono text-xs text-white placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-cyan-400/40" /></div>
        {Object.keys(lv).map((k) => <button key={k} onClick={() => setLv({ ...lv, [k]: !lv[k] })} className={cx('flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] font-semibold ring-1 ring-inset transition', lv[k] ? chip[k] : 'text-slate-600 ring-white/[0.06]')}>{k}<span className="opacity-70">{counts[k] || 0}</span></button>)}
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setFollow(!follow)} title={follow ? 'Pause auto-scroll' : 'Follow new lines'} className={cx('grid h-7 w-7 place-items-center rounded-md', follow ? 'text-cyan-300' : 'text-slate-500 hover:text-white')}>{follow ? <I.Pause size={14} /> : <I.Play size={14} />}</button>
          <CopyBtn text={shown.map((l) => `[${l.lvl}] ${l.src ? `[${l.src}] ` : ''}${l.msg}`).join('\n')} label="Copy" className="h-7 px-2 py-0 text-[11px]" />
          {onClear && <button onClick={onClear} title="Clear" className="grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:text-white"><I.Trash2 size={14} /></button>}
        </div>
      </div>
      <div ref={box} className="flex-1 overflow-y-auto scroll-thin py-2 font-mono text-[12px] leading-[1.7]">
        {shown.length === 0 && <div className="py-10 text-center text-slate-600">{lines.length ? 'No log lines match.' : empty}</div>}
        {visible.map((l) => (
          <div key={l.id} data-id={l.id} className={cx('flex gap-3 px-3 hover:bg-white/[0.03]', l.lvl === 'ERROR' && 'bg-rose-500/[0.06]', focusIds.includes(l.id) && 'bg-amber-400/10 ring-1 ring-inset ring-amber-400/30')}>
            {!compact && <span className="w-14 shrink-0 text-slate-600">{l.t ? new Date(l.t).toTimeString().slice(0, 8) : ''}</span>}
            <span className={cx('w-12 shrink-0 font-semibold', lvlColor(l.lvl))}>{l.lvl === 'CMD' ? '>' : l.lvl}</span>
            {!compact && <span className="hidden w-28 shrink-0 truncate text-slate-500 lg:block">{l.src}</span>}
            <span className={cx('min-w-0 whitespace-pre-wrap break-words', l.lvl === 'ERROR' ? 'text-rose-200' : l.lvl === 'WARN' ? 'text-amber-100/90' : l.lvl === 'DEBUG' ? 'text-slate-500' : l.lvl === 'CMD' ? 'text-emerald-300' : 'text-slate-300')}>{hl(l.msg, q)}</span>
          </div>
        ))}
      </div>
      {footer}
    </div>
  );
}
