// The 3D wardrobe stage and pose bar, shared by the Skins and Capes tabs.
import React, { useEffect, useRef, useState } from 'react';
import { errText } from '../api';
import { I, cx } from '../ui';
import { createStage } from './wardrobe';
import { POSES } from './poses';

const POSE_ICON = {
  idle: I.PersonStanding, walk: I.Footprints, run: I.Wind, wave: I.Hand, crouch: I.ChevronsDown, sit: I.Armchair,
  victory: I.Trophy, dance: I.Music, zombie: I.Skull, salute: I.Medal, point: I.Pointer, tpose: I.Move,
};

/**
 * skin: { data_url, variant }   cape: { src, mode: 'cape' | 'elytra' } | null
 * options: { autoTurn, outer, paused, resetKey }   facing: 'front' | 'back'
 */
export function Stage({ skin, cape, pose, options, facing = 'front', label = 'player' }) {
  const wrap = useRef(null), canvas = useRef(null), stage = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    const el = wrap.current;
    let s;
    try {
      s = createStage(canvas.current, { width: el.clientWidth || 800, height: el.clientHeight || 600, facing });
      stage.current = s;
      setReady(true);
    } catch (e) { setFailed(errText(e)); return; }
    const ro = new ResizeObserver(() => { if (el.clientWidth && el.clientHeight) s.setSize(el.clientWidth, el.clientHeight); });
    ro.observe(el);
    return () => { ro.disconnect(); s.dispose(); stage.current = null; };
  }, []);

  useEffect(() => { if (ready && skin) stage.current.setSkin(skin.data_url, skin.variant).catch(() => {}); }, [ready, skin?.data_url, skin?.variant]);
  useEffect(() => { if (ready && cape !== undefined) stage.current.setCape(cape?.src || null, cape?.mode).catch(() => {}); }, [ready, cape?.src, cape?.mode]);
  useEffect(() => { if (ready) stage.current.setPose(pose); }, [ready, pose]);
  useEffect(() => { if (ready) stage.current.setAutoTurn(!!options.autoTurn); }, [ready, options.autoTurn]);
  useEffect(() => { if (ready) stage.current.setOuterLayer(options.outer !== false); }, [ready, options.outer]);
  useEffect(() => { if (ready) stage.current.setPaused(!!options.paused); }, [ready, options.paused, pose]);
  useEffect(() => { if (ready && options.resetKey) stage.current.resetView(); }, [ready, options.resetKey]);

  const onKey = (e) => {
    if (!stage.current) return;
    if (e.key === 'ArrowLeft') { stage.current.turn(-0.3); e.preventDefault(); }
    if (e.key === 'ArrowRight') { stage.current.turn(0.3); e.preventDefault(); }
  };

  return (
    <div ref={wrap} tabIndex={0} onKeyDown={onKey} aria-label={`3D preview of the ${label}. Drag or use the arrow keys to turn the player.`}
      className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400/60">
      <canvas ref={canvas} className="block h-full w-full touch-none" onDoubleClick={() => stage.current?.resetView()} />
      {failed && <div className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-slate-400">The 3D preview couldn't start on this PC's graphics.<br /><span className="font-mono text-xs text-slate-600">{failed}</span></div>}
    </div>
  );
}

export function PoseBar({ pose, setPose, onPick }) {
  return (
    <div className="pointer-events-auto mx-auto flex w-max max-w-full gap-1 overflow-x-auto scroll-thin rounded-2xl border border-white/[0.07] bg-ink-900/70 p-1.5 backdrop-blur-xl" role="radiogroup" aria-label="Pose">
      {POSES.map((p) => {
        const Ic = POSE_ICON[p.id] || I.PersonStanding;
        const on = pose === p.id;
        return (
          <button key={p.id} role="radio" aria-checked={on} onClick={() => { setPose(p.id); onPick?.(); }}
            className={cx('flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-[12.5px] font-semibold transition', on ? 'bg-emerald-500 text-ink-950 shadow-[0_6px_20px_-6px_rgba(16,185,129,.8)]' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white')}>
            <Ic size={14} />{p.label}
          </button>
        );
      })}
    </div>
  );
}

/** Small icon buttons: slow turn, outer layer, pause, reset. */
export function ViewToggles({ opts, setOpts, showOuter = true }) {
  const items = [
    ['autoTurn', I.RotateCw, 'Turn slowly'],
    ...(showOuter ? [['outer', I.Layers, 'Show hat and jacket layer']] : []),
    ['paused', opts.paused ? I.Play : I.Pause, opts.paused ? 'Resume pose' : 'Pause pose'],
  ];
  return (
    <div className="flex rounded-lg bg-ink-950/70 p-1 ring-1 ring-white/[0.06]">
      {items.map(([k, Ic, label]) => (
        <button key={k} onClick={() => setOpts((o) => ({ ...o, [k]: !o[k] }))} title={label} aria-label={label} aria-pressed={!!opts[k]}
          className={cx('grid h-8 w-8 place-items-center rounded-md transition', opts[k] ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400 hover:text-white')}><Ic size={15} /></button>
      ))}
      <button onClick={() => setOpts((o) => ({ ...o, resetKey: o.resetKey + 1 }))} title="Reset view" aria-label="Reset view" className="grid h-8 w-8 place-items-center rounded-md text-slate-400 hover:text-white"><I.RotateCcw size={15} /></button>
    </div>
  );
}
