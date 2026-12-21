// Capes tab: see your capes from Minecraft, OptiFine, MinecraftCapes and LabyMod, look up any player's,
// switch your official Minecraft cape, and design your own in Aetheris, all on the 3D wardrobe stage.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call, errText, pickFile, pickSave } from '../api';
import { I, cx, Badge, Btn, Modal, Field, inputCls, Segmented, Confirm } from '../ui';
import { Stage, PoseBar, ViewToggles } from '../skins/StageView';
import { starterSkin } from '../skins/skinUtils';
import { W, H, TEMPLATES, PALETTE, buildCape, readFront, imageToGrid, capeThumb, normalizeCape } from '../skins/capeUtils';

const PROVIDERS = {
  mojang: { label: 'Minecraft', note: 'Official cape: everyone sees it in game.', color: 'text-emerald-300 bg-emerald-500/10 ring-emerald-400/25' },
  optifine: { label: 'OptiFine', note: 'Seen in game by players who use OptiFine.', color: 'text-amber-300 bg-amber-500/10 ring-amber-400/25' },
  minecraftcapes: { label: 'MinecraftCapes', note: 'Seen in game by players with the MinecraftCapes mod.', color: 'text-cyan-300 bg-cyan-500/10 ring-cyan-400/25' },
  labymod: { label: 'LabyMod', note: 'Seen in game by players who use LabyMod.', color: 'text-violet-300 bg-violet-500/10 ring-violet-400/25' },
  aetheris: { label: 'Aetheris', note: 'Made in Aetheris. Use "Wear in game" to show it to other players.', color: 'text-sky-300 bg-sky-500/10 ring-sky-400/25' },
};
const MODDED = ['fabric', 'quilt', 'forge', 'neoforge'];

function CapeThumb({ src, className }) {
  const [t, setT] = useState(null);
  useEffect(() => { let live = true; capeThumb(src, 6).then((x) => live && setT(x)).catch(() => {}); return () => { live = false; }; }, [src]);
  return (
    <div className={cx('grid place-items-center overflow-hidden rounded-xl bg-[radial-gradient(circle_at_50%_80%,rgba(6,182,212,.18),transparent_60%),linear-gradient(180deg,#161A22,#0B0D11)]', className)}>
      {t ? <img src={t} alt="" className="h-[82%] w-auto rounded-[3px] shadow-[0_8px_16px_-6px_rgba(0,0,0,.8)]" style={{ imageRendering: 'pixelated' }} /> : <I.LoaderCircle size={16} className="animate-spin text-slate-600" />}
    </div>
  );
}

function CapeCard({ src, title, tag, selected, onSelect }) {
  return (
    <button onClick={onSelect} aria-pressed={selected}
      className={cx('group flex flex-col gap-2 rounded-2xl p-2 text-left transition', selected ? 'bg-emerald-500/[0.08] ring-2 ring-emerald-400/70' : 'bg-white/[0.02] ring-1 ring-white/[0.06] hover:bg-white/[0.05] hover:ring-white/15')}>
      <CapeThumb src={src} className="aspect-[5/6] w-full transition-transform duration-300 group-hover:scale-[1.02]" />
      <div className="min-w-0 px-1"><div className="truncate text-[13px] font-semibold text-slate-100">{title}</div></div>
      {tag && <div className="flex flex-wrap gap-1 px-1 pb-1">{tag}</div>}
    </button>
  );
}

function Section({ title, right, children }) {
  return (
    <div className="mt-5">
      <div className="mb-2.5 flex items-center gap-2"><h3 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-500">{title}</h3><div className="ml-auto">{right}</div></div>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- designer

function flood(grid, x, y, col) {
  const from = grid[y][x];
  if (from === col) return grid;
  const g = grid.map((r) => r.slice());
  const st = [[x, y]];
  while (st.length) {
    const [cx2, cy] = st.pop();
    if (cx2 < 0 || cy < 0 || cx2 >= W || cy >= H || g[cy][cx2] !== from) continue;
    g[cy][cx2] = col;
    st.push([cx2 + 1, cy], [cx2 - 1, cy], [cx2, cy + 1], [cx2, cy - 1]);
  }
  return g;
}

function Designer({ draft, setDraft, onCancel, onSave, saving }) {
  const [tool, setTool] = useState('paint');
  const [color, setColor] = useState('#10b981');
  const [mirror, setMirror] = useState(false);
  const painting = useRef(false);
  const { grid, past, future } = draft;

  const commit = useCallback((next, pushHistory = true) => {
    setDraft((d) => ({ ...d, grid: next, past: pushHistory ? [...d.past.slice(-60), d.grid] : d.past, future: pushHistory ? [] : d.future }));
  }, [setDraft]);
  const paintAt = (x, y, first) => {
    if (tool === 'pick') { setColor(grid[y][x]); setTool('paint'); return; }
    if (tool === 'fill') { if (first) commit(flood(grid, x, y, color)); return; }
    setDraft((d) => {
      const g = d.grid.map((r) => r.slice());
      g[y][x] = color;
      if (mirror) g[y][W - 1 - x] = color;
      return { ...d, grid: g, past: first ? [...d.past.slice(-60), d.grid] : d.past, future: first ? [] : d.future };
    });
  };
  const undo = () => setDraft((d) => d.past.length ? { ...d, grid: d.past[d.past.length - 1], past: d.past.slice(0, -1), future: [d.grid, ...d.future] } : d);
  const redo = () => setDraft((d) => d.future.length ? { ...d, grid: d.future[0], past: [...d.past, d.grid], future: d.future.slice(1) } : d);

  useEffect(() => {
    const up = () => { painting.current = false; };
    const key = (e) => {
      if (e.target.tagName === 'INPUT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('pointerup', up); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('keydown', key); };
  }, []);

  const picInput = useRef(null);
  const fromPicture = () => picInput.current?.click();
  const onPicture = (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => { try { commit(await imageToGrid(r.result)); } catch { /* not an image */ } };
    r.readAsDataURL(f);
  };

  const TOOLS = [['paint', I.Brush, 'Paint'], ['fill', I.PaintBucket, 'Fill'], ['pick', I.Pipette, 'Pick colour']];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-5 pb-4">
        <Field label="Cape name" htmlFor="cape-name">
          <input id="cape-name" value={draft.name} maxLength={40} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className={inputCls} />
        </Field>

        <div className="mt-4 flex items-center gap-1.5">
          <div className="flex rounded-lg bg-ink-950/70 p-1 ring-1 ring-white/[0.06]" role="radiogroup" aria-label="Tool">
            {TOOLS.map(([id, Ic, label]) => (
              <button key={id} role="radio" aria-checked={tool === id} title={label} aria-label={label} onClick={() => setTool(id)}
                className={cx('grid h-8 w-8 place-items-center rounded-md transition', tool === id ? 'bg-emerald-500 text-ink-950' : 'text-slate-400 hover:text-white')}><Ic size={15} /></button>
            ))}
          </div>
          <button onClick={() => setMirror((m) => !m)} aria-pressed={mirror} title="Mirror left and right" className={cx('flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-white/[0.06] transition', mirror ? 'bg-cyan-500/15 text-cyan-200' : 'bg-ink-950/70 text-slate-400 hover:text-white')}><I.FlipHorizontal2 size={14} />Mirror</button>
          <div className="ml-auto flex rounded-lg bg-ink-950/70 p-1 ring-1 ring-white/[0.06]">
            <button onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)" aria-label="Undo" className="grid h-8 w-8 place-items-center rounded-md text-slate-400 hover:text-white disabled:opacity-30"><I.Undo2 size={15} /></button>
            <button onClick={redo} disabled={!future.length} title="Redo (Ctrl+Y)" aria-label="Redo" className="grid h-8 w-8 place-items-center rounded-md text-slate-400 hover:text-white disabled:opacity-30"><I.Redo2 size={15} /></button>
          </div>
        </div>

        {/* the 10×16 outside face */}
        <div className="mt-3 flex justify-center rounded-2xl bg-ink-950/60 p-3 ring-1 ring-white/[0.06]">
          <div className="grid touch-none select-none gap-px rounded-md bg-white/[0.06] p-px" style={{ gridTemplateColumns: `repeat(${W}, 22px)` }}
            role="grid" aria-label="Cape design, 10 by 16 pixels" onPointerLeave={() => { painting.current = false; }}>
            {grid.map((row, y) => row.map((c, x) => (
              <button key={`${x}-${y}`} aria-label={`Pixel ${x + 1}, ${y + 1}`} tabIndex={-1}
                onPointerDown={(e) => { e.preventDefault(); painting.current = true; paintAt(x, y, true); }}
                onPointerEnter={() => { if (painting.current && tool === 'paint') paintAt(x, y, false); }}
                className={cx('h-[22px] w-[22px] transition-[filter] hover:brightness-125', mirror && x === W / 2 && 'shadow-[inset_1px_0_0_rgba(103,232,249,.6)]')} style={{ background: c }} />
            )))}
          </div>
        </div>

        {/* colours */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {PALETTE.map((p) => (
            <button key={p} onClick={() => { setColor(p); if (tool === 'pick') setTool('paint'); }} title={p} aria-label={`Colour ${p}`} aria-pressed={color === p}
              className={cx('h-6 w-6 rounded-md ring-1 ring-white/10 transition', color === p && 'ring-2 ring-white scale-110')} style={{ background: p }} />
          ))}
          <label className="relative ml-1 flex h-6 items-center gap-1.5 rounded-md bg-ink-950/70 pl-1 pr-2 text-[11px] font-semibold text-slate-400 ring-1 ring-white/10" title="Any colour">
            <span className="h-4 w-4 rounded" style={{ background: color }} /><span className="font-mono">{color}</span>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Pick any colour" />
          </label>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 text-xs font-bold text-slate-400">Inside of the cape</div>
          <Segmented size="sm" value={draft.inside} onChange={(v) => setDraft((d) => ({ ...d, inside: v }))}
            options={[{ value: 'shade', label: 'Darker' }, { value: 'same', label: 'Same' }, { value: '#12151c', label: 'Black' }]} />
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center text-xs font-bold text-slate-400">Start from<button onClick={fromPicture} className="ml-auto flex items-center gap-1 text-[11.5px] font-semibold text-emerald-300 hover:underline"><I.ImagePlus size={13} />A picture</button>
            <input ref={picInput} type="file" accept="image/*" className="hidden" onChange={onPicture} /></div>
          <div className="grid grid-cols-3 gap-1.5">
            {TEMPLATES.map((t) => (
              <button key={t.id} onClick={() => commit(t.make())} className="rounded-lg bg-white/[0.03] px-2 py-2 text-[12px] font-semibold text-slate-300 ring-1 ring-white/[0.06] hover:bg-white/[0.07] hover:text-white">{t.label}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-white/[0.06] px-5 py-3">
        <Btn variant="ghost" onClick={onCancel}>Cancel</Btn>
        <Btn variant="primary" className="ml-auto" disabled={saving} onClick={onSave}>{saving ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.Save size={14} />}Save cape</Btn>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- wear-in-game guide

function WearModal({ cape, ctx, onClose }) {
  const modded = ctx.instances.filter((i) => MODDED.includes(i.loader));
  const [inst, setInst] = useState(modded[0]?.id || '');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState('');
  const exportPng = async () => {
    const path = await pickSave(`${cape.name.replace(/[^\w ]+/g, '').trim() || 'cape'}.png`, [{ name: 'PNG image', extensions: ['png'] }]);
    if (!path) return;
    try { setSaved(await call('cape_export', { dataUrlIn: cape.src, path })); } catch (e) { ctx.toast(errText(e), 'error'); }
  };
  const install = async () => {
    setBusy('mod');
    try {
      await call('content_install', { id: inst, source: 'modrinth', project: '9gNVPfzw', title: 'MinecraftCapes' });
      ctx.toast('MinecraftCapes added to the instance', 'success');
    } catch (e) { ctx.toast(errText(e), 'error'); }
    setBusy('');
  };
  const Step = ({ n, title, children, done }) => (
    <div className="flex gap-3">
      <div className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-bold', done ? 'bg-emerald-500 text-ink-950' : 'bg-white/[0.06] text-slate-300 ring-1 ring-white/10')}>{done ? <I.Check size={14} /> : n}</div>
      <div className="min-w-0 flex-1 pb-5"><div className="text-[14px] font-semibold text-white">{title}</div><div className="mt-1.5 text-[13px] leading-relaxed text-slate-400">{children}</div></div>
    </div>
  );
  return (
    <Modal title="Wear this cape in game" sub="Minecraft itself only shows Mojang's official capes. A cape service shows yours to players who use its mod." onClose={onClose} width={540}
      footer={<><span className="text-xs text-slate-500">MinecraftCapes is free and isn't part of Aetheris.</span><Btn variant="ghost" onClick={onClose}>Done</Btn></>}>
      <Step n={1} title="Save the cape as a PNG" done={!!saved}>
        <Btn variant="ghost" onClick={exportPng}><I.Download size={14} />Save PNG…</Btn>
        {saved && <p className="mt-2 break-all font-mono text-[11.5px] text-emerald-300">{saved}</p>}
      </Step>
      <Step n={2} title="Upload it to MinecraftCapes">
        Sign in there with your Minecraft account and upload the PNG as your cape.
        <div className="mt-2"><Btn variant="ghost" onClick={() => call('open_url', { url: 'https://minecraftcapes.net' })}><I.ExternalLink size={14} />Open minecraftcapes.net</Btn></div>
      </Step>
      <Step n={3} title="Add the MinecraftCapes mod to an instance">
        {modded.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <select value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Instance" className={cx(inputCls, 'w-auto min-w-[200px] py-2')}>
              {modded.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.loader} {i.mc})</option>)}
            </select>
            <Btn variant="primary" disabled={!inst || busy === 'mod'} onClick={install}>{busy === 'mod' ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.Download size={14} />}Install mod</Btn>
          </div>
        ) : 'Create a Fabric, Quilt, Forge or NeoForge instance first. The mod needs a mod loader.'}
        <p className="mt-2">You'll see your cape in that instance, and so will anyone else who has the mod.</p>
      </Step>
    </Modal>
  );
}

// ---------------------------------------------------------------- the tab

export default function Capes({ ctx }) {
  const account = ctx.accounts.find((a) => a.active);
  const [lookup, setLookup] = useState(null);       // your capes from every provider
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupErr, setLookupErr] = useState('');
  const [owned, setOwned] = useState(null);         // official capes on the account
  const [ownedErr, setOwnedErr] = useState('');
  const [other, setOther] = useState(null);         // another player's capes
  const [otherName, setOtherName] = useState('');
  const [otherBusy, setOtherBusy] = useState(false);
  const [library, setLibrary] = useState(null);
  const [skins, setSkins] = useState([]);
  const [accountSkin, setAccountSkin] = useState(null);
  const [modelId, setModelId] = useState('auto');
  const [selKey, setSelKey] = useState(null);
  const [mode, setMode] = useState('cape');
  const [pose, setPose] = useState('walk');
  const [opts, setOpts] = useState({ autoTurn: false, outer: true, paused: false, resetKey: 0 });
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [wear, setWear] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const starter = useMemo(() => ({ id: 'starter', name: 'Aetheris Explorer', variant: 'classic', data_url: starterSkin() }), []);

  const loadLibrary = async () => { try { setLibrary(await call('capes_list')); } catch { setLibrary([]); } };
  const lookUpMine = async () => {
    if (!account) { setLookup(null); return; }
    setLookingUp(true); setLookupErr('');
    try { setLookup(await call('capes_lookup', { name: account.name })); } catch (e) { setLookupErr(errText(e)); }
    setLookingUp(false);
  };
  const loadOwned = async () => {
    setOwned(null); setOwnedErr('');
    if (account?.kind !== 'msa') return;
    try { setOwned(await call('capes_owned')); } catch (e) { setOwnedErr(errText(e)); }
  };

  useEffect(() => { loadLibrary(); call('skins_list').then(setSkins).catch(() => {}); }, []);
  useEffect(() => {
    lookUpMine(); loadOwned();
    setAccountSkin(null);
    if (account?.kind === 'msa' && account.skin_url) call('skin_account_current').then((s) => s && setAccountSkin({ id: 'account', name: 'Your profile skin', variant: s.variant, data_url: s.data_url })).catch(() => {});
  }, [account?.uuid]);

  // Everything you can select, keyed so the selection survives reloads of each list.
  const items = useMemo(() => {
    const out = [];
    (owned || []).forEach((c) => c.data_url && out.push({ key: `owned:${c.id}`, kind: 'owned', provider: 'mojang', name: c.alias, src: c.data_url, id: c.id, active: c.active }));
    (lookup?.found || []).forEach((f) => {
      if (f.provider === 'mojang' && owned?.length) return; // the owned list already shows it
      out.push({ key: `mine:${f.provider}`, kind: 'found', provider: f.provider, name: `${PROVIDERS[f.provider].label} cape`, src: f.data_url });
    });
    (other?.found || []).forEach((f) => out.push({ key: `other:${f.provider}`, kind: 'other', provider: f.provider, name: `${other.name}'s ${PROVIDERS[f.provider].label} cape`, src: f.data_url }));
    (library || []).forEach((c) => out.push({ key: `lib:${c.id}`, kind: 'library', provider: 'aetheris', name: c.name, src: c.data_url, id: c.id }));
    return out;
  }, [owned, lookup, other, library]);

  useEffect(() => { if (!selKey || !items.find((i) => i.key === selKey)) setSelKey(items[0]?.key || null); }, [items]);
  const sel = items.find((i) => i.key === selKey);

  // Live designer preview, built at most once per frame.
  const [draftSrc, setDraftSrc] = useState(null);
  useEffect(() => {
    if (!draft) { setDraftSrc(null); return; }
    const id = requestAnimationFrame(() => setDraftSrc(buildCape(draft.grid, { inside: draft.inside })));
    return () => cancelAnimationFrame(id);
  }, [draft?.grid, draft?.inside]);

  const [selSrc, setSelSrc] = useState(null);
  useEffect(() => { let live = true; setSelSrc(null); if (sel?.src) normalizeCape(sel.src).then((s) => live && setSelSrc(s)).catch(() => {}); return () => { live = false; }; }, [sel?.src]);

  const capeSrc = draft ? draftSrc : selSrc;
  const models = [...(accountSkin ? [accountSkin] : []), starter, ...skins];
  const model = modelId === 'auto' ? models[0] : models.find((m) => m.id === modelId) || models[0];

  const startDesign = async (fromItem) => {
    const base = fromItem ? await readFront(fromItem.src) : TEMPLATES[0].make();
    setDraft({ id: fromItem?.kind === 'library' ? fromItem.id : null, name: fromItem?.kind === 'library' ? fromItem.name : 'My cape', grid: base, past: [], future: [], inside: 'shade' });
    setMode('cape'); setOpts((o) => ({ ...o, resetKey: o.resetKey + 1 }));
  };
  const saveDesign = async () => {
    setBusy('save');
    try {
      const v = await call('cape_save', { id: draft.id, name: draft.name, dataUrlIn: buildCape(draft.grid, { inside: draft.inside }) });
      await loadLibrary(); setDraft(null); setSelKey(`lib:${v.id}`);
      ctx.toast(`Saved "${v.name}"`, 'success');
    } catch (e) { ctx.toast(errText(e), 'error'); }
    setBusy('');
  };
  const importPng = async () => {
    const path = await pickFile([{ name: 'Cape image', extensions: ['png'] }]);
    if (!path) return;
    try { const v = await call('cape_import_file', { path }); await loadLibrary(); setSelKey(`lib:${v.id}`); ctx.toast(`Added "${v.name}"`, 'success'); }
    catch (e) { ctx.toast(errText(e), 'error'); }
  };
  const findOther = async () => {
    if (!otherName.trim()) return;
    setOtherBusy(true);
    try {
      const r = await call('capes_lookup', { name: otherName.trim() });
      setOther(r);
      if (r.found.length) setSelKey(`other:${r.found[0].provider}`);
      else ctx.toast(`${r.name} has no capes from these services`, 'info');
    } catch (e) { ctx.toast(errText(e), 'error'); }
    setOtherBusy(false);
  };
  const equip = async (id) => {
    setBusy('equip');
    try { setOwned(await call('cape_equip', { id })); ctx.toast(id ? 'Cape changed. Everyone sees it next time you join a world.' : 'Cape hidden', 'success'); }
    catch (e) { ctx.toast(errText(e), 'error'); }
    setBusy('');
  };
  const remove = async () => {
    try { await call('cape_delete', { id: sel.id }); await loadLibrary(); ctx.toast('Cape deleted', 'info'); } catch (e) { ctx.toast(errText(e), 'error'); }
  };

  const mineMissing = (lookup?.none || []).filter((p) => !(p === 'mojang' && owned?.length));
  const title = draft ? (draft.name || 'My cape') : sel?.name || 'No cape';
  const info = draft ? 'Designing in Aetheris. Changes show on the player as you paint.' : sel ? PROVIDERS[sel.provider]?.note : 'Pick a cape on the left, or design your own.';

  return (
    <div className="grid h-full min-h-[560px] grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-b border-white/[0.06] lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-2 px-5 pb-3 pt-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-cyan-500/10 text-cyan-300 ring-1 ring-inset ring-cyan-400/25"><I.Flag size={18} /></div>
          <div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold text-white">{draft ? 'Cape designer' : 'Capes'}</h2><p className="text-xs text-slate-500">{draft ? 'Paint the outside of the cape' : 'Minecraft, OptiFine, MinecraftCapes, LabyMod and your own'}</p></div>
        </div>

        {draft ? <Designer draft={draft} setDraft={setDraft} onCancel={() => setDraft(null)} onSave={saveDesign} saving={busy === 'save'} /> : (
          <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-5 pb-6">
            <div className="grid grid-cols-2 gap-2">
              <Btn variant="primary" onClick={() => startDesign(null)}><I.Paintbrush size={14} />Design a cape</Btn>
              <Btn variant="ghost" onClick={importPng}><I.FileUp size={14} />Import PNG</Btn>
            </div>

            <Section title={account ? `${account.name}'s capes` : 'Your capes'} right={account && <button onClick={() => { lookUpMine(); loadOwned(); }} title="Check again" aria-label="Check again" className="text-slate-500 hover:text-white"><I.RefreshCw size={13} className={cx(lookingUp && 'animate-spin')} /></button>}>
              {!account && <p className="text-[13px] text-slate-400">Sign in to see your capes, or look up any player below.</p>}
              {account && lookingUp && !lookup && <div className="grid h-24 place-items-center text-slate-600"><I.LoaderCircle size={18} className="animate-spin" /></div>}
              {lookupErr && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-200 ring-1 ring-inset ring-rose-400/25">{lookupErr}</p>}
              {ownedErr && account?.kind === 'msa' && <p className="mb-2 text-[12px] leading-relaxed text-slate-500">Couldn't list your official capes: {ownedErr}</p>}
              <div className="grid grid-cols-2 gap-3">
                {items.filter((i) => i.kind === 'owned' || i.kind === 'found').map((i) => (
                  <CapeCard key={i.key} src={i.src} title={i.name} selected={sel?.key === i.key} onSelect={() => setSelKey(i.key)}
                    tag={<><Badge className={PROVIDERS[i.provider].color}>{PROVIDERS[i.provider].label}</Badge>{i.active && <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">Wearing</Badge>}</>} />
                ))}
              </div>
              {lookup && mineMissing.length > 0 && (
                <p className="mt-2.5 text-[12px] text-slate-500">No cape on {mineMissing.map((p) => PROVIDERS[p].label).join(', ')}.</p>
              )}
            </Section>

            <Section title="Look up a player">
              <div className="flex gap-2">
                <input value={otherName} maxLength={16} onChange={(e) => setOtherName(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && findOther()}
                  placeholder="Player name" aria-label="Player name" className={cx(inputCls, 'py-2 font-mono')} />
                <Btn variant="ghost" onClick={findOther} disabled={!otherName.trim() || otherBusy}>{otherBusy ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.Search size={14} />}</Btn>
              </div>
              {other?.found.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {items.filter((i) => i.kind === 'other').map((i) => (
                    <CapeCard key={i.key} src={i.src} title={i.name} selected={sel?.key === i.key} onSelect={() => setSelKey(i.key)} tag={<Badge className={PROVIDERS[i.provider].color}>{PROVIDERS[i.provider].label}</Badge>} />
                  ))}
                </div>
              )}
            </Section>

            <Section title="Made in Aetheris">
              {library?.length ? (
                <div className="grid grid-cols-2 gap-3">
                  {items.filter((i) => i.kind === 'library').map((i) => (
                    <CapeCard key={i.key} src={i.src} title={i.name} selected={sel?.key === i.key} onSelect={() => setSelKey(i.key)} />
                  ))}
                </div>
              ) : <p className="rounded-xl bg-white/[0.02] p-4 text-[13px] leading-relaxed text-slate-400 ring-1 ring-inset ring-white/[0.06]">Design your own cape pixel by pixel, or import a cape PNG. Capes you make stay on this PC.</p>}
            </Section>
          </div>
        )}
      </aside>

      <section className="relative min-h-[520px] overflow-hidden bg-ink-950">
        <Stage skin={model} cape={{ src: capeSrc, mode }} pose={pose} options={opts} facing="back" label="cape" />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start gap-3 bg-gradient-to-b from-ink-950/90 via-ink-950/50 to-transparent p-4 pb-10">
          <div className="pointer-events-auto min-w-0">
            <div className="flex items-center gap-2"><span className="truncate text-lg font-bold text-white">{title}</span>{!draft && sel && <Badge className={PROVIDERS[sel.provider].color}>{PROVIDERS[sel.provider].label}</Badge>}</div>
            <p className="max-w-[460px] text-xs text-slate-400">{info}</p>
          </div>
          <div className="pointer-events-auto ml-auto flex flex-wrap items-center gap-2">
            <Segmented size="sm" value={mode} onChange={setMode} options={[{ value: 'cape', label: 'Cape' }, { value: 'elytra', label: 'Elytra' }]} />
            <select value={modelId} onChange={(e) => setModelId(e.target.value)} aria-label="Skin to show the cape on"
              className="h-10 max-w-[180px] rounded-lg bg-ink-950/80 px-2.5 text-[12.5px] font-semibold text-slate-300 ring-1 ring-white/[0.08] focus:outline-none focus:ring-emerald-400/60">
              <option value="auto">Skin: {models[0]?.name}</option>
              {models.slice(1).map((m) => <option key={m.id} value={m.id}>Skin: {m.name}</option>)}
            </select>
            <ViewToggles opts={opts} setOpts={setOpts} />
          </div>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 via-ink-950/80 to-transparent p-4 pt-14">
          <PoseBar pose={pose} setPose={setPose} onPick={() => setOpts((o) => ({ ...o, paused: false }))} />
          <div className="pointer-events-auto mt-3 flex flex-wrap items-center gap-2">
            <span className="hidden text-[11.5px] text-slate-500 md:inline"><I.MousePointer2 size={12} className="mr-1 inline" />Drag to turn · Walk and Run make the cape move</span>
            {!draft && sel && (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {sel.kind === 'owned' && (sel.active
                  ? <Btn variant="ghost" disabled={!!busy} onClick={() => equip(null)}><I.EyeOff size={14} />Hide cape</Btn>
                  : <Btn variant="primary" disabled={!!busy} onClick={() => equip(sel.id)}>{busy === 'equip' ? <I.LoaderCircle size={14} className="animate-spin" /> : <I.Sparkles size={14} />}Wear this cape</Btn>)}
                {sel.kind === 'library' && <>
                  <Btn variant="danger" onClick={() => setConfirmDel(true)} title="Delete cape" aria-label="Delete cape"><I.Trash2 size={14} /></Btn>
                  <Btn variant="ghost" onClick={() => startDesign(sel)}><I.Pencil size={14} />Edit design</Btn>
                  <Btn variant="primary" onClick={() => setWear(true)}><I.Sparkles size={14} />Wear in game</Btn>
                </>}
              </div>
            )}
          </div>
        </div>
      </section>

      {wear && sel?.kind === 'library' && <WearModal cape={{ ...sel, src: sel.src }} ctx={ctx} onClose={() => setWear(false)} />}
      {confirmDel && <Confirm title="Delete this cape?" body={`"${sel?.name}" will be deleted from this PC.`} confirmLabel="Delete" danger onConfirm={() => { setConfirmDel(false); remove(); }} onClose={() => setConfirmDel(false)} />}
    </div>
  );
}
