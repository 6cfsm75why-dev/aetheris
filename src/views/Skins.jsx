// Skins tab: a wardrobe of saved skins on the left, a 3D preview in a wardrobe scene on the right,
// with poses, and a button to put the chosen skin on the signed-in Microsoft account.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { call, errText, pickFile } from '../api';
import { I, cx, Badge, Btn, Modal, Field, inputCls, Segmented, Confirm, PlayerHead } from '../ui';
import { createStage } from '../skins/wardrobe';
import { POSES } from '../skins/poses';
import { starterSkin, detectVariant, frontPreview } from '../skins/skinUtils';

const POSE_ICON = {
  idle: I.PersonStanding, walk: I.Footprints, run: I.Wind, wave: I.Hand, crouch: I.ChevronsDown, sit: I.Armchair,
  victory: I.Trophy, dance: I.Music, zombie: I.Skull, salute: I.Medal, point: I.Pointer, tpose: I.Move,
};

function Thumb({ skin, className }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    frontPreview(skin.data_url, skin.variant, 4).then((s) => live && setSrc(s)).catch(() => {});
    return () => { live = false; };
  }, [skin.data_url, skin.variant]);
  return (
    <div className={cx('relative grid place-items-center overflow-hidden rounded-xl bg-[radial-gradient(circle_at_50%_85%,rgba(16,185,129,.22),transparent_60%),linear-gradient(180deg,#161A22,#0B0D11)]', className)}>
      {src ? <img src={src} alt="" className="h-[88%] w-auto drop-shadow-[0_8px_10px_rgba(0,0,0,.6)]" style={{ imageRendering: 'pixelated' }} /> : <I.LoaderCircle size={18} className="animate-spin text-slate-600" />}
      <div className="absolute bottom-1.5 h-1 w-10 rounded-full bg-emerald-400/50 blur-[3px]" />
    </div>
  );
}

function SkinCard({ skin, selected, onSelect, tag }) {
  return (
    <button onClick={onSelect} className={cx('group relative flex flex-col gap-2 rounded-2xl p-2 text-left transition',
      selected ? 'bg-emerald-500/[0.08] ring-2 ring-emerald-400/70' : 'bg-white/[0.02] ring-1 ring-white/[0.06] hover:bg-white/[0.05] hover:ring-white/15')}
      aria-pressed={selected}>
      <Thumb skin={skin} className="aspect-[4/5] w-full transition-transform duration-300 group-hover:scale-[1.02]" />
      <div className="flex min-w-0 items-center gap-1.5 px-1 pb-0.5">
        <span className="truncate text-[13px] font-semibold text-slate-100">{skin.name}</span>
      </div>
      <div className="flex flex-wrap gap-1 px-1 pb-1">
        <Badge className="bg-white/5 text-slate-400 ring-white/10">{skin.variant === 'slim' ? 'Slim' : 'Classic'}</Badge>
        {tag}
      </div>
    </button>
  );
}

function PlayerModal({ onClose, onDone }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try { onDone(await call('skin_import_player', { name })); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Modal title="Copy a player's skin" sub="Any Java Edition player's current skin, saved to your wardrobe." onClose={onClose} width={460} busy={busy}
      footer={<><span className="text-xs text-slate-500">Uses Mojang's public player lookup.</span><Btn variant="primary" disabled={!name.trim() || busy} onClick={go}>{busy ? <><I.LoaderCircle size={14} className="animate-spin" />Looking up…</> : <><I.Download size={14} />Get skin</>}</Btn></>}>
      <Field label="Player name" htmlFor="skin-player">
        <input id="skin-player" autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && name.trim() && !busy && go()} placeholder="e.g. jeb_" className={cx(inputCls, 'font-mono')} />
      </Field>
      {err && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200 ring-1 ring-inset ring-rose-400/25">{err}</p>}
    </Modal>
  );
}

function Stage({ skin, pose, setPose, options }) {
  const wrap = useRef(null), canvas = useRef(null), stage = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    const el = wrap.current;
    let s;
    try {
      s = createStage(canvas.current, { width: el.clientWidth || 800, height: el.clientHeight || 600 });
      stage.current = s;
      setReady(true);
    } catch (e) { setFailed(errText(e)); return; }
    const ro = new ResizeObserver(() => { if (el.clientWidth && el.clientHeight) s.setSize(el.clientWidth, el.clientHeight); });
    ro.observe(el);
    return () => { ro.disconnect(); s.dispose(); stage.current = null; };
  }, []);

  useEffect(() => { if (ready && skin) stage.current.setSkin(skin.data_url, skin.variant).catch(() => {}); }, [ready, skin?.data_url, skin?.variant]);
  useEffect(() => { if (ready) stage.current.setPose(pose); }, [ready, pose]);
  useEffect(() => { if (ready) stage.current.setAutoTurn(options.autoTurn); }, [ready, options.autoTurn]);
  useEffect(() => { if (ready) stage.current.setOuterLayer(options.outer); }, [ready, options.outer]);
  useEffect(() => { if (ready) stage.current.setPaused(options.paused); }, [ready, options.paused, pose]);
  useEffect(() => { if (ready && options.resetKey) stage.current.resetView(); }, [ready, options.resetKey]);

  const onKey = (e) => {
    if (!stage.current) return;
    if (e.key === 'ArrowLeft') { stage.current.turn(-0.3); e.preventDefault(); }
    if (e.key === 'ArrowRight') { stage.current.turn(0.3); e.preventDefault(); }
  };

  return (
    <div ref={wrap} tabIndex={0} onKeyDown={onKey} aria-label="3D skin preview. Drag or use the arrow keys to turn the player."
      className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400/60">
      <canvas ref={canvas} className="block h-full w-full touch-none" onDoubleClick={() => stage.current?.resetView()} />
      {failed && <div className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-slate-400">The 3D preview couldn't start on this PC's graphics.<br /><span className="font-mono text-xs text-slate-600">{failed}</span></div>}
    </div>
  );
}

export default function Skins({ ctx }) {
  const [skins, setSkins] = useState(null);
  const [accountSkin, setAccountSkin] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [localVariant, setLocalVariant] = useState({}); // for the built-in and profile skins
  const [pose, setPose] = useState('idle');
  const [opts, setOpts] = useState({ autoTurn: false, outer: true, paused: false, resetKey: 0 });
  const [busy, setBusy] = useState('');
  const [playerModal, setPlayerModal] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const account = ctx.accounts.find((a) => a.active);
  const starter = useMemo(() => ({ id: 'starter', name: 'Aetheris Explorer', variant: 'classic', data_url: starterSkin(), builtIn: true }), []);

  const load = async () => {
    try { setSkins(await call('skins_list')); } catch (e) { setSkins([]); ctx.toast(errText(e), 'error'); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    let live = true;
    setAccountSkin(null);
    if (account?.kind === 'msa' && account.skin_url) {
      call('skin_account_current').then((s) => live && s && setAccountSkin({ id: 'account', name: `${s.name}'s skin`, variant: s.variant, data_url: s.data_url, profile: true })).catch(() => {});
    }
    return () => { live = false; };
  }, [account?.uuid, account?.skin_url]);

  const all = useMemo(() => {
    const list = [];
    if (accountSkin) list.push({ ...accountSkin, variant: localVariant.account || accountSkin.variant });
    list.push({ ...starter, variant: localVariant.starter || starter.variant });
    return list.concat(skins || []);
  }, [skins, accountSkin, starter, localVariant]);

  useEffect(() => {
    if (!selectedId || !all.find((s) => s.id === selectedId)) setSelectedId(all[0]?.id || null);
  }, [all.length, accountSkin?.id]);

  const sel = all.find((s) => s.id === selectedId) || all[0];
  const saved = sel && !sel.builtIn && !sel.profile;

  const replaceSkin = (v) => setSkins((l) => (l || []).map((s) => (s.id === v.id ? v : s)));

  const importFile = async () => {
    const path = await pickFile([{ name: 'Skin image', extensions: ['png'] }]);
    if (!path) return;
    setBusy('import');
    try {
      let v = await call('skin_import_file', { path, variant: 'classic' });
      if ((await detectVariant(v.data_url)) === 'slim' && v.variant !== 'slim') v = await call('skin_update', { id: v.id, variant: 'slim' });
      await load(); setSelectedId(v.id);
      ctx.toast(`Added "${v.name}" to your wardrobe`, 'success');
    } catch (e) { ctx.toast(errText(e), 'error'); }
    setBusy('');
  };

  const saveCopy = async (s) => {
    setBusy('save');
    try {
      const v = await call('skin_import_data', { dataUrl: s.data_url, name: s.name, variant: s.variant, source: s.profile ? 'account' : 'starter' });
      await load(); setSelectedId(v.id);
      ctx.toast('Saved to your wardrobe', 'success');
      return v;
    } catch (e) { ctx.toast(errText(e), 'error'); } finally { setBusy(''); }
  };

  const setVariant = async (variant) => {
    if (!sel) return;
    if (!saved) { setLocalVariant((m) => ({ ...m, [sel.id]: variant })); return; }
    try { replaceSkin(await call('skin_update', { id: sel.id, variant })); } catch (e) { ctx.toast(errText(e), 'error'); }
  };

  const rename = async () => {
    setRenaming(false);
    if (!saved || !nameDraft.trim() || nameDraft === sel.name) return;
    try { replaceSkin(await call('skin_update', { id: sel.id, name: nameDraft })); } catch (e) { ctx.toast(errText(e), 'error'); }
  };

  const remove = async () => {
    try { await call('skin_delete', { id: sel.id }); setSelectedId(null); await load(); ctx.toast('Skin removed from your wardrobe', 'info'); }
    catch (e) { ctx.toast(errText(e), 'error'); }
  };

  const apply = async () => {
    if (!sel) return;
    setBusy('apply');
    try {
      let target = sel;
      if (!saved) target = await call('skin_import_data', { dataUrl: sel.data_url, name: sel.name, variant: sel.variant, source: 'starter' });
      if (!target?.id) throw new Error('Couldn\'t save that skin first.');
      await call('skin_apply', { id: target.id });
      await ctx.refreshAccounts();
      await load();
      ctx.toast(`Skin changed for ${account.name}. You'll see it next time you join a world.`, 'success');
    } catch (e) { ctx.toast(errText(e), 'error'); }
    setBusy('');
  };

  const canApply = account?.kind === 'msa' && sel && !sel.profile;
  const applyHint = !account ? 'Sign in with Microsoft to wear skins in game.'
    : account.kind !== 'msa' ? 'Offline accounts can\'t change skins. Switch to a Microsoft account.'
    : sel?.profile ? 'This is the skin on your profile right now.' : '';

  return (
    <div className="grid h-full min-h-[560px] grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)]">
      {/* Wardrobe list */}
      <aside className="flex min-h-0 flex-col border-b border-white/[0.06] lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-2 px-5 pb-3 pt-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-500/10 text-emerald-300 ring-1 ring-inset ring-emerald-400/25"><I.Shirt size={18} /></div>
          <div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold text-white">Wardrobe</h2><p className="text-xs text-slate-500">{(skins?.length ?? 0)} saved skin{skins?.length === 1 ? '' : 's'}</p></div>
        </div>
        <div className="grid grid-cols-2 gap-2 px-5 pb-4">
          <Btn variant="ghost" onClick={importFile} disabled={busy === 'import'}>{busy === 'import' ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.FileUp size={14} />}Import PNG</Btn>
          <Btn variant="ghost" onClick={() => setPlayerModal(true)}><I.AtSign size={14} />From player</Btn>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-5 pb-6">
          {skins === null ? <div className="grid h-40 place-items-center text-slate-600"><I.LoaderCircle size={20} className="animate-spin" /></div> : (
            <div className="grid grid-cols-2 gap-3">
              {all.map((s) => (
                <SkinCard key={s.id} skin={s} selected={sel?.id === s.id} onSelect={() => { setSelectedId(s.id); setRenaming(false); }}
                  tag={s.profile ? <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">On profile</Badge>
                    : s.builtIn ? <Badge className="bg-cyan-500/10 text-cyan-300 ring-cyan-400/25">Built in</Badge>
                    : s.source?.startsWith('player:') ? <Badge className="bg-violet-500/10 text-violet-300 ring-violet-400/25">Copied</Badge> : null} />
              ))}
            </div>
          )}
          {skins?.length === 0 && <p className="mt-5 rounded-xl bg-white/[0.02] p-4 text-[13px] leading-relaxed text-slate-400 ring-1 ring-inset ring-white/[0.06]">Import a skin PNG, or copy a player's skin by name. Skins you add stay on this PC.</p>}
        </div>
      </aside>

      {/* 3D stage */}
      <section className="relative min-h-[520px] overflow-hidden bg-ink-950">
        <Stage skin={sel} pose={pose} setPose={setPose} options={opts} />

        {/* Top bar: name, model, view options */}
        {sel && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start gap-3 bg-gradient-to-b from-ink-950/90 via-ink-950/50 to-transparent p-4 pb-10">
            <div className="pointer-events-auto flex min-w-0 items-center gap-3">
              {account && <PlayerHead name={account.name} skin={account.skin_url} size={34} className="hidden sm:block" />}
              <div className="min-w-0">
                {renaming ? (
                  <input autoFocus value={nameDraft} maxLength={40} onChange={(e) => setNameDraft(e.target.value)} onBlur={rename}
                    onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(false); }}
                    aria-label="Skin name" className={cx(inputCls, 'h-9 w-56 py-1 text-[15px] font-bold')} />
                ) : (
                  <button disabled={!saved} onClick={() => { setNameDraft(sel.name); setRenaming(true); }} title={saved ? 'Rename' : undefined}
                    className="group flex max-w-[320px] items-center gap-2 text-left text-lg font-bold text-white disabled:cursor-default">
                    <span className="truncate">{sel.name}</span>{saved && <I.Pencil size={14} className="text-slate-500 opacity-0 transition group-hover:opacity-100" />}
                  </button>
                )}
                <p className="text-xs text-slate-500">{sel.profile ? 'On your Minecraft profile' : sel.builtIn ? 'Built into Aetheris' : sel.source?.startsWith('player:') ? `Copied from ${sel.source.slice(7)}` : 'Imported from a file'}</p>
              </div>
            </div>
            <div className="pointer-events-auto ml-auto flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500">Arms</span>
              <Segmented size="sm" value={sel.variant} onChange={setVariant} options={[{ value: 'classic', label: 'Classic' }, { value: 'slim', label: 'Slim' }]} />
              <div className="flex rounded-lg bg-ink-950/70 p-1 ring-1 ring-white/[0.06]">
                {[
                  ['autoTurn', I.RotateCw, 'Turn slowly'],
                  ['outer', I.Layers, 'Show hat and jacket layer'],
                  ['paused', opts.paused ? I.Play : I.Pause, opts.paused ? 'Resume pose' : 'Pause pose'],
                ].map(([k, Ic, label]) => (
                  <button key={k} onClick={() => setOpts((o) => ({ ...o, [k]: !o[k] }))} title={label} aria-label={label} aria-pressed={k === 'paused' ? opts.paused : opts[k]}
                    className={cx('grid h-8 w-8 place-items-center rounded-md transition', (k === 'paused' ? opts.paused : opts[k]) ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400 hover:text-white')}><Ic size={15} /></button>
                ))}
                <button onClick={() => setOpts((o) => ({ ...o, resetKey: o.resetKey + 1 }))} title="Reset view" aria-label="Reset view" className="grid h-8 w-8 place-items-center rounded-md text-slate-400 hover:text-white"><I.RotateCcw size={15} /></button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom: poses and actions */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 via-ink-950/80 to-transparent p-4 pt-14">
          <div className="pointer-events-auto mx-auto flex w-max max-w-full gap-1 overflow-x-auto scroll-thin rounded-2xl border border-white/[0.07] bg-ink-900/70 p-1.5 backdrop-blur-xl" role="radiogroup" aria-label="Pose">
            {POSES.map((p) => {
              const Ic = POSE_ICON[p.id] || I.PersonStanding;
              const on = pose === p.id;
              return (
                <button key={p.id} role="radio" aria-checked={on} onClick={() => { setPose(p.id); setOpts((o) => ({ ...o, paused: false })); }}
                  className={cx('flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-[12.5px] font-semibold transition', on ? 'bg-emerald-500 text-ink-950 shadow-[0_6px_20px_-6px_rgba(16,185,129,.8)]' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white')}>
                  <Ic size={14} />{p.label}
                </button>
              );
            })}
          </div>
          <div className="pointer-events-auto mt-3 flex flex-wrap items-center gap-2">
            <span className="hidden text-[11.5px] text-slate-500 md:inline"><I.MousePointer2 size={12} className="mr-1 inline" />Drag or use ← → to turn · scroll to zoom · double-click to reset</span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {applyHint && <span className="text-xs text-slate-400">{applyHint}</span>}
              {sel && !saved && <Btn variant="ghost" onClick={() => saveCopy(sel)} disabled={busy === 'save'}><I.Save size={14} />Save to wardrobe</Btn>}
              {saved && <Btn variant="danger" onClick={() => setConfirmDel(true)} title="Remove from wardrobe"><I.Trash2 size={14} /></Btn>}
              <Btn variant="primary" disabled={!canApply || !!busy} onClick={apply} className="px-4">
                {busy === 'apply' ? <><I.LoaderCircle size={14} className="animate-spin" />Applying…</> : <><I.Sparkles size={14} />Wear this skin</>}
              </Btn>
            </div>
          </div>
        </div>
      </section>

      {playerModal && <PlayerModal onClose={() => setPlayerModal(false)} onDone={async (v) => { setPlayerModal(false); await load(); setSelectedId(v.id); ctx.toast(`Saved ${v.name}'s skin to your wardrobe`, 'success'); }} />}
      {confirmDel && <Confirm title="Remove this skin?" body={`"${sel?.name}" will be deleted from your wardrobe on this PC. It won't change the skin on your Minecraft profile.`} confirmLabel="Remove" danger onConfirm={() => { setConfirmDel(false); remove(); }} onClose={() => setConfirmDel(false)} />}
    </div>
  );
}
