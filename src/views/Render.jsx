// Render tab: pose your player in a 3D studio and render a high-quality picture (profile pictures,
// banners, thumbnails). Pick a pose or shape one joint by joint, choose the shot and look, then Render.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { call, errText, pickSave } from '../api';
import { I, cx, Btn, Modal, Segmented } from '../ui';
import { createStudio, renderStill, loadHdri, RENDER_POSES, FRAMES, ANGLES, BACKDROPS, LIGHTS, HDRI_BACKDROP } from '../render/studio';
import { hdriList, hdriGet, hdriAdd, hdriDelete } from '../render/hdriStore';
import { starterSkin } from '../skins/skinUtils';

const SIZES = [512, 1024, 2048, 4096];
const SAVED = 'aetheris.render.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem(SAVED, JSON.stringify(v)); } catch { /* storage off */ } };

const clonePose = (p) => JSON.parse(JSON.stringify(p));

function Group({ title, children, right }) {
  return (
    <section className="border-b border-white/[0.06] px-5 py-4">
      <div className="mb-2.5 flex items-center"><h3 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-500">{title}</h3><div className="ml-auto">{right}</div></div>
      {children}
    </section>
  );
}

function Chip({ on, onClick, children, title }) {
  return (
    <button onClick={onClick} aria-pressed={on} title={title}
      className={cx('rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold ring-1 transition', on ? 'bg-emerald-500 text-ink-950 ring-emerald-400' : 'bg-white/[0.03] text-slate-300 ring-white/[0.07] hover:bg-white/[0.07] hover:text-white')}>
      {children}
    </button>
  );
}

function Slider({ label, value, min, max, onChange, unit = '°' }) {
  const id = useMemo(() => 'sl-' + Math.random().toString(36).slice(2), []);
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)_40px] items-center gap-2">
      <label htmlFor={id} className="text-[12px] text-slate-400">{label}</label>
      <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => onChange(+e.target.value)}
        className="h-1.5 w-full cursor-pointer accent-emerald-400" />
      <span className="text-right font-mono text-[11px] text-slate-500">{Math.round(value)}{unit}</span>
    </div>
  );
}

function PoseEditor({ pose, setPose, presetPose }) {
  const upd = (part, i, v) => { const p = clonePose(pose); if (part === 'lift') p.lift = v; else p[part][i] = v; setPose(p); };
  const mirror = () => {
    const p = clonePose(pose);
    p.leftArm = [p.rightArm[0], p.rightArm[1], p.rightArm[2]];
    p.leftLeg = [p.rightLeg[0], p.rightLeg[1]];
    setPose(p);
  };
  const Part = ({ title, children }) => <div className="space-y-2 rounded-xl bg-white/[0.02] p-3 ring-1 ring-white/[0.05]"><div className="text-[12px] font-bold text-slate-300">{title}</div>{children}</div>;
  return (
    <div className="space-y-2.5">
      <Part title="Head">
        <Slider label="Turn" value={pose.head[0]} min={-80} max={80} onChange={(v) => upd('head', 0, v)} />
        <Slider label="Look up/down" value={pose.head[1]} min={-50} max={50} onChange={(v) => upd('head', 1, v)} />
        <Slider label="Tilt" value={pose.head[2]} min={-35} max={35} onChange={(v) => upd('head', 2, v)} />
      </Part>
      <Part title="Right arm">
        <Slider label="Swing" value={pose.rightArm[0]} min={-180} max={80} onChange={(v) => upd('rightArm', 0, v)} />
        <Slider label="Raise" value={pose.rightArm[1]} min={-60} max={180} onChange={(v) => upd('rightArm', 1, v)} />
      </Part>
      <Part title="Left arm">
        <Slider label="Swing" value={pose.leftArm[0]} min={-180} max={80} onChange={(v) => upd('leftArm', 0, v)} />
        <Slider label="Raise" value={pose.leftArm[1]} min={-60} max={180} onChange={(v) => upd('leftArm', 1, v)} />
      </Part>
      <Part title="Legs">
        <Slider label="Right swing" value={pose.rightLeg[0]} min={-100} max={70} onChange={(v) => upd('rightLeg', 0, v)} />
        <Slider label="Right spread" value={pose.rightLeg[1]} min={0} max={45} onChange={(v) => upd('rightLeg', 1, v)} />
        <Slider label="Left swing" value={pose.leftLeg[0]} min={-100} max={70} onChange={(v) => upd('leftLeg', 0, v)} />
        <Slider label="Left spread" value={pose.leftLeg[1]} min={0} max={45} onChange={(v) => upd('leftLeg', 1, v)} />
      </Part>
      <Part title="Body">
        <Slider label="Jump" value={pose.lift} min={-6} max={10} unit="" onChange={(v) => upd('lift', 0, v)} />
      </Part>
      <div className="flex gap-2">
        <Btn variant="ghost" onClick={mirror} title="Copy the right arm and leg to the left side"><I.FlipHorizontal2 size={14} />Mirror right to left</Btn>
        <Btn variant="ghost" onClick={() => setPose(clonePose(presetPose))}><I.RotateCcw size={14} />Reset</Btn>
      </div>
    </div>
  );
}

function Preview({ studioRef, aspect, transparent, onCamera }) {
  const box = useRef(null), canvas = useRef(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [failed, setFailed] = useState('');

  // Fit the picture's shape inside the panel.
  useEffect(() => {
    const el = box.current;
    const fit = () => {
      const W = el.clientWidth - 48, H = el.clientHeight - 48;
      if (W <= 0 || H <= 0) return;
      const w = Math.floor(Math.min(W, H * aspect)), h = Math.floor(w / aspect);
      setDims({ w, h });
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  useEffect(() => {
    if (!dims.w || studioRef.current) return;
    try { studioRef.current = createStudio(canvas.current, { width: dims.w, height: dims.h, onCamera }); }
    catch (e) { setFailed(errText(e)); }
  }, [dims.w]);
  useEffect(() => { if (dims.w && studioRef.current) studioRef.current.setSize(dims.w, dims.h); }, [dims.w, dims.h]);
  useEffect(() => () => { studioRef.current?.dispose(); studioRef.current = null; }, []);

  return (
    <div ref={box} className="absolute inset-0 grid place-items-center">
      <div className={cx('relative overflow-hidden rounded-2xl shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)] ring-1 ring-white/10', transparent && 'bg-[conic-gradient(#1b2029_25%,#252b36_0_50%,#1b2029_0_75%,#252b36_0)] bg-[length:24px_24px]')}
        style={{ width: dims.w || 1, height: dims.h || 1 }}>
        <canvas ref={canvas} className="block h-full w-full touch-none" aria-label="Render preview. Drag to move the camera, scroll to zoom." />
        {failed && <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-400">The 3D preview couldn't start on this PC's graphics.<br /><span className="font-mono text-xs text-slate-600">{failed}</span></div>}
      </div>
    </div>
  );
}

function ResultModal({ result, onClose, ctx }) {
  const [saved, setSaved] = useState('');
  const save = async () => {
    const path = await pickSave(`aetheris-render-${result.width}x${result.height}.png`, [{ name: 'PNG image', extensions: ['png'] }]);
    if (!path) return;
    try { setSaved(await call('image_save', { dataUrlIn: result.dataUrl, path })); ctx.toast('Render saved', 'success'); } catch (e) { ctx.toast(errText(e), 'error'); }
  };
  const copy = async () => {
    try {
      const blob = await (await fetch(result.dataUrl)).blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      ctx.toast('Copied to the clipboard', 'success');
    } catch { ctx.toast("Couldn't copy here. Use Save PNG instead.", 'error'); }
  };
  return (
    <Modal title="Your render" sub={`${result.width} × ${result.height} pixels · PNG${result.transparent ? ' with a transparent background' : ''}`} onClose={onClose} width={720}
      footer={<>{saved ? <span className="min-w-0 truncate font-mono text-[11.5px] text-emerald-300">{saved}</span> : <span className="text-xs text-slate-500">Took {(result.ms / 1000).toFixed(1)} s</span>}
        <div className="ml-auto flex gap-2"><Btn variant="ghost" onClick={copy}><I.Copy size={14} />Copy</Btn><Btn variant="primary" onClick={save}><I.Download size={14} />Save PNG…</Btn></div></>}>
      <div className={cx('grid place-items-center overflow-hidden rounded-xl ring-1 ring-white/10', result.transparent && 'bg-[conic-gradient(#1b2029_25%,#252b36_0_50%,#1b2029_0_75%,#252b36_0)] bg-[length:24px_24px]')}>
        <img src={result.dataUrl} alt="Rendered player" className="max-h-[60vh] w-auto max-w-full" />
      </div>
    </Modal>
  );
}

export default function Render({ ctx }) {
  const account = ctx.accounts.find((a) => a.active);
  const saved0 = useMemo(load, []);
  const [skins, setSkins] = useState([]);
  const [accountSkin, setAccountSkin] = useState(null);
  const [capes, setCapes] = useState([]);
  const [skinId, setSkinId] = useState(saved0.skinId || 'auto');
  const [capeKey, setCapeKey] = useState(saved0.capeKey || 'none');
  const [capeMode, setCapeMode] = useState('cape');
  const [presetId, setPresetId] = useState(saved0.presetId || 'hero');
  const [pose, setPose] = useState(() => clonePose((RENDER_POSES.find((p) => p.id === (saved0.presetId || 'hero')) || RENDER_POSES[0]).pose));
  const [custom, setCustom] = useState(false);
  const [editing, setEditing] = useState(false);
  const [frameId, setFrameId] = useState(saved0.frameId || 'avatar');
  const [angle, setAngle] = useState({ yaw: 32, pitch: 8, zoom: 1 });
  const [bgId, setBgId] = useState(saved0.bgId || 'obsidian');
  const [solid, setSolid] = useState(saved0.solid || '#10b981');
  const [light, setLight] = useState(saved0.light || 'studio');
  const [bloom, setBloom] = useState(saved0.bloom ?? true);
  const [outer, setOuter] = useState(true);
  const [size, setSize] = useState(saved0.size || 1024);
  const [hdris, setHdris] = useState([]);
  const [hdriId, setHdriId] = useState(saved0.hdriId || null);
  const [hdriOpts, setHdriOpts] = useState({ hdriRotate: 0, hdriStrength: 1, hdriBlur: 0, hdriLights: false, ...(saved0.hdriOpts || {}) });
  const [hdriBusy, setHdriBusy] = useState('');
  const hdriInput = useRef(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const studio = useRef(null);
  const [studioReady, setStudioReady] = useState(0);
  const starter = useMemo(() => ({ id: 'starter', name: 'Aetheris Explorer', variant: 'classic', data_url: starterSkin() }), []);

  useEffect(() => {
    call('skins_list').then(setSkins).catch(() => {});
    call('capes_list').then((l) => setCapes(l.map((c) => ({ key: `lib:${c.id}`, name: c.name, src: c.data_url })))).catch(() => {});
  }, []);
  useEffect(() => {
    setAccountSkin(null);
    if (account?.kind === 'msa' && account.skin_url) call('skin_account_current').then((s) => s && setAccountSkin({ id: 'account', name: 'Your profile skin', variant: s.variant, data_url: s.data_url })).catch(() => {});
    if (account) call('capes_lookup', { name: account.name }).then((r) => setCapes((l) => [...l.filter((c) => !c.key.startsWith('mine:')), ...r.found.map((f) => ({ key: `mine:${f.provider}`, name: `${f.label} cape`, src: f.data_url }))])).catch(() => {});
  }, [account?.uuid]);
  useEffect(() => keep({ skinId, capeKey, presetId, frameId, bgId, solid, light, bloom, size, hdriId, hdriOpts }), [skinId, capeKey, presetId, frameId, bgId, solid, light, bloom, size, hdriId, hdriOpts]);
  useEffect(() => { hdriList().then(setHdris).catch(() => {}); }, []);

  const models = [...(accountSkin ? [accountSkin] : []), starter, ...skins];
  const skin = (skinId === 'auto' ? models[0] : models.find((m) => m.id === skinId)) || models[0];
  const cape = capes.find((c) => c.key === capeKey);
  const frame = FRAMES.find((f) => f.id === frameId) || FRAMES[0];
  const hdri = hdris.find((h) => h.id === hdriId);
  const backdrop = bgId === 'hdri' && hdri ? HDRI_BACKDROP : (BACKDROPS.find((b) => b.id === bgId) || BACKDROPS[0]);

  // The studio appears once the preview has a size; poll briefly for it.
  useEffect(() => { const t = setInterval(() => { if (studio.current) { setStudioReady((n) => n + 1); clearInterval(t); } }, 50); return () => clearInterval(t); }, []);
  const S = studio.current;
  useEffect(() => { if (S && skin) S.setSkin(skin.data_url, skin.variant).catch(() => {}); }, [studioReady, skin?.data_url, skin?.variant]);
  useEffect(() => { if (S) S.setCape(cape?.src || null, capeMode).catch(() => {}); }, [studioReady, cape?.src, capeMode]);
  useEffect(() => { S?.set({ pose }); }, [studioReady, pose]);
  useEffect(() => { S?.set({ frame }); }, [studioReady, frameId]);
  useEffect(() => { S?.set({ backdrop, solid }); }, [studioReady, backdrop.id, solid]);
  useEffect(() => { S?.set({ light }); }, [studioReady, light]);
  useEffect(() => { S?.set({ bloom, outer }); }, [studioReady, bloom, outer]);
  useEffect(() => { S?.set(hdriOpts); }, [studioReady, hdriOpts]);
  // load the chosen HDRI into the live preview
  useEffect(() => {
    if (!S || backdrop.kind !== 'hdri') return;
    let gone = false;
    setHdriBusy('Loading HDRI…');
    hdriGet(hdriId).then((item) => (item ? loadHdri(item) : null)).then((tex) => { if (gone) tex?.dispose(); else S.setHdri(tex); })
      .catch((e) => { if (!gone) { ctx.toast(`Couldn't open that HDRI: ${errText(e)}`, 'error'); setBgId('obsidian'); } })
      .finally(() => { if (!gone) setHdriBusy(''); });
    return () => { gone = true; };
  }, [studioReady, hdriId, backdrop.kind]);

  const addHdri = async (file) => {
    if (!file) return;
    setHdriBusy('Adding HDRI…');
    try {
      const item = await hdriAdd(file);
      setHdris(await hdriList()); setHdriId(item.id); setBgId('hdri');
      ctx.toast(`Added ${item.name}`);
    } catch (e) { ctx.toast(errText(e), 'error'); }
    setHdriBusy('');
  };
  const removeHdri = async (h) => {
    await hdriDelete(h.id).catch(() => {});
    setHdris(await hdriList().catch(() => []));
    if (hdriId === h.id) { setHdriId(null); if (bgId === 'hdri') setBgId('obsidian'); }
  };
  const setHdriOpt = (k, v) => setHdriOpts((o) => ({ ...o, [k]: v }));

  const pickPreset = (p) => { setPresetId(p.id); setPose(clonePose(p.pose)); setCustom(false); };
  const editPose = (p) => { setPose(p); setCustom(true); };
  const pickAngle = (a) => { const v = { yaw: a.yaw, pitch: a.pitch, zoom: angle.zoom }; setAngle(v); S?.set(v); };
  const setZoom = (z) => { const v = { ...angle, zoom: z }; setAngle(v); S?.set({ zoom: z }); };

  const doRender = async () => {
    if (!S) return;
    setBusy(true);
    const t0 = performance.now();
    try {
      // let the button repaint before the GPU gets busy
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
      const hdriItem = backdrop.kind === 'hdri' ? await hdriGet(hdriId) : null;
      const r = await renderStill({ skin, cape: cape ? { src: cape.src, mode: capeMode } : null, hdri: hdriItem, state: { ...S.state }, long: size });
      setResult({ ...r, ms: performance.now() - t0, transparent: backdrop.kind === 'clear' });
    } catch (e) { ctx.toast(`Render failed: ${errText(e)}`, 'error'); }
    setBusy(false);
  };

  const presetPose = (RENDER_POSES.find((p) => p.id === presetId) || RENDER_POSES[0]).pose;
  const outW = frame.aspect >= 1 ? size : Math.round(size * frame.aspect), outH = frame.aspect >= 1 ? Math.round(size / frame.aspect) : size;

  return (
    <div className="grid h-full min-h-[560px] grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-r border-white/[0.06]">
        <div className="flex items-center gap-2 px-5 pb-3 pt-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/10 text-violet-300 ring-1 ring-inset ring-violet-400/25"><I.Camera size={18} /></div>
          <div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold text-white">Render studio</h2><p className="text-xs text-slate-500">Profile pictures, banners and thumbnails</p></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          <Group title="Character">
            <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
              <label htmlFor="r-skin" className="text-[12px] text-slate-400">Skin</label>
              <select id="r-skin" value={skinId} onChange={(e) => setSkinId(e.target.value)} className="h-9 rounded-lg bg-ink-950 px-2.5 text-[13px] text-white ring-1 ring-white/10 focus:outline-none focus:ring-emerald-400/60">
                <option value="auto">{models[0]?.name}</option>
                {models.slice(1).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <label htmlFor="r-cape" className="text-[12px] text-slate-400">Cape</label>
              <div className="flex min-w-0 gap-2">
                <select id="r-cape" value={capeKey} onChange={(e) => setCapeKey(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg bg-ink-950 px-2.5 text-[13px] text-white ring-1 ring-white/10 focus:outline-none focus:ring-emerald-400/60">
                  <option value="none">No cape</option>
                  {capes.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                </select>
                {cape && <Segmented size="sm" value={capeMode} onChange={setCapeMode} options={[{ value: 'cape', label: 'Cape' }, { value: 'elytra', label: 'Elytra' }]} />}
              </div>
            </div>
            <label className="mt-3 flex items-center gap-2 text-[12.5px] text-slate-300"><input type="checkbox" checked={outer} onChange={(e) => setOuter(e.target.checked)} className="accent-emerald-400" />Show hat and jacket layer</label>
          </Group>

          <Group title="Pose" right={<button onClick={() => setEditing((v) => !v)} className="flex items-center gap-1 text-[12px] font-semibold text-emerald-300 hover:underline" aria-expanded={editing}><I.SlidersHorizontal size={13} />{editing ? 'Hide controls' : 'Pose it yourself'}</button>}>
            <div className="flex flex-wrap gap-1.5">
              {RENDER_POSES.map((p) => <Chip key={p.id} on={!custom && presetId === p.id} onClick={() => pickPreset(p)}>{p.label}</Chip>)}
              {custom && <Chip on>Custom</Chip>}
            </div>
            {editing && <div className="mt-3"><PoseEditor pose={pose} setPose={editPose} presetPose={presetPose} /></div>}
          </Group>

          <Group title="Shot">
            <div className="grid grid-cols-2 gap-1.5">
              {FRAMES.map((f) => (
                <button key={f.id} onClick={() => setFrameId(f.id)} aria-pressed={frameId === f.id}
                  className={cx('flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold ring-1 transition', frameId === f.id ? 'bg-emerald-500/10 text-emerald-200 ring-emerald-400/50' : 'bg-white/[0.03] text-slate-300 ring-white/[0.07] hover:bg-white/[0.07]')}>
                  <span className="grid h-6 w-7 shrink-0 place-items-center"><span className="block rounded-[3px] ring-1 ring-current" style={{ width: f.aspect >= 1 ? 22 : 22 * f.aspect, height: f.aspect >= 1 ? 22 / f.aspect : 22 }} /></span>{f.label}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {ANGLES.map((a) => <Chip key={a.id} on={Math.round(angle.yaw) === a.yaw && Math.round(angle.pitch) === a.pitch} onClick={() => pickAngle(a)}>{a.label}</Chip>)}
            </div>
            <div className="mt-3"><Slider label="Zoom" value={Math.round(200 - angle.zoom * 100)} min={20} max={145} unit="%" onChange={(v) => setZoom((200 - v) / 100)} /></div>
          </Group>

          <Group title="Look">
            <div className="grid grid-cols-4 gap-1.5">
              {BACKDROPS.map((b) => (
                <button key={b.id} onClick={() => setBgId(b.id)} aria-pressed={bgId === b.id} title={b.label}
                  className={cx('flex flex-col items-center gap-1 rounded-lg p-1.5 text-[10.5px] font-semibold ring-1 transition', bgId === b.id ? 'text-white ring-emerald-400/70' : 'text-slate-400 ring-white/[0.06] hover:text-white')}>
                  <span className={cx('h-9 w-full rounded-md ring-1 ring-white/10', b.kind === 'clear' && 'bg-[conic-gradient(#1b2029_25%,#334155_0_50%,#1b2029_0_75%,#334155_0)] bg-[length:10px_10px]')}
                    style={b.kind === 'studio' ? { background: `linear-gradient(${b.top},${b.bottom})` } : b.kind === 'wardrobe' ? { background: 'linear-gradient(90deg,#10b981 0 6%,#12151c 6% 94%,#06b6d4 94%)' } : b.kind === 'solid' ? { background: solid } : undefined} />
                  <span className="w-full truncate text-center">{b.label}</span>
                </button>
              ))}
            </div>
            <div className="mt-3">
              <div className="mb-1.5 flex items-center text-[12px] text-slate-400">Your HDRIs
                <button onClick={() => hdriInput.current?.click()} disabled={!!hdriBusy}
                  className="ml-auto flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-semibold text-emerald-300 ring-1 ring-emerald-400/30 hover:bg-emerald-400/10 disabled:opacity-50"><I.Plus size={13} />Add HDRI…</button>
                <input ref={hdriInput} type="file" accept=".hdr,.exr,.jpg,.jpeg,.png,.webp" className="hidden" aria-label="Choose an HDRI file"
                  onChange={(e) => { addHdri(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
              {hdris.length === 0 ? (
                <p className="text-[11.5px] leading-snug text-slate-500">Add an .hdr or .exr panorama (or a 360° .jpg/.png). It becomes the background and lights your player.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {hdris.map((h) => (
                    <span key={h.id} className={cx('flex items-center rounded-lg text-[11.5px] font-semibold ring-1', bgId === 'hdri' && hdriId === h.id ? 'bg-emerald-400/10 text-white ring-emerald-400/70' : 'text-slate-300 ring-white/10')}>
                      <button onClick={() => { setHdriId(h.id); setBgId('hdri'); }} aria-pressed={bgId === 'hdri' && hdriId === h.id} title={`${h.name} (${(h.size / 1048576).toFixed(1)} MB)`}
                        className="flex max-w-[170px] items-center gap-1.5 py-1 pl-2 pr-1"><I.Aperture size={13} /><span className="truncate">{h.name.replace(/\.[^.]+$/, '')}</span></button>
                      <button onClick={() => removeHdri(h)} aria-label={`Remove ${h.name}`} className="px-1.5 py-1 text-slate-500 hover:text-rose-300"><I.X size={12} /></button>
                    </span>
                  ))}
                </div>
              )}
              {hdriBusy && <p className="mt-1.5 text-[11.5px] text-emerald-300">{hdriBusy}</p>}
              {backdrop.kind === 'hdri' && (
                <div className="mt-2.5 space-y-1.5">
                  <Slider label="Rotate" value={hdriOpts.hdriRotate} min={0} max={360} onChange={(v) => setHdriOpt('hdriRotate', v)} />
                  <Slider label="Brightness" value={Math.round(hdriOpts.hdriStrength * 100)} min={10} max={300} unit="%" onChange={(v) => setHdriOpt('hdriStrength', v / 100)} />
                  <Slider label="Blur" value={Math.round(hdriOpts.hdriBlur * 100)} min={0} max={100} unit="%" onChange={(v) => setHdriOpt('hdriBlur', v / 100)} />
                  <label className="flex items-center gap-2 pt-1 text-[12.5px] text-slate-300"><input type="checkbox" checked={hdriOpts.hdriLights} onChange={(e) => setHdriOpt('hdriLights', e.target.checked)} className="accent-emerald-400" />Add the lighting preset too</label>
                </div>
              )}
            </div>
            {backdrop.kind === 'solid' && (
              <label className="relative mt-2 flex h-8 w-max items-center gap-2 rounded-lg bg-ink-950/70 pl-1.5 pr-3 text-[12px] text-slate-300 ring-1 ring-white/10">
                <span className="h-5 w-5 rounded" style={{ background: solid }} />Background colour <span className="font-mono text-slate-500">{solid}</span>
                <input type="color" value={solid} onChange={(e) => setSolid(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Background colour" />
              </label>
            )}
            <div className={cx('mt-3 flex flex-wrap gap-1.5', backdrop.kind === 'hdri' && !hdriOpts.hdriLights && 'pointer-events-none opacity-40')}>{LIGHTS.map((l) => <Chip key={l.id} on={light === l.id} onClick={() => setLight(l.id)}>{l.label}</Chip>)}</div>
            <label className={cx('mt-3 flex items-center gap-2 text-[12.5px] text-slate-300', backdrop.kind === 'clear' && 'opacity-50')}><input type="checkbox" checked={bloom} disabled={backdrop.kind === 'clear'} onChange={(e) => setBloom(e.target.checked)} className="accent-emerald-400" />Glow on bright lights{backdrop.kind === 'clear' && ' (off for transparent)'}</label>
          </Group>
        </div>
        <div className="space-y-3 border-t border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-slate-400">Size</span>
            <Segmented size="sm" value={size} onChange={setSize} options={SIZES.map((s) => ({ value: s, label: s >= 1024 ? `${s / 1024}K` : `${s}` }))} />
            <span className="ml-auto font-mono text-[11px] text-slate-500">{outW}×{outH}</span>
          </div>
          <Btn variant="primary" className="h-11 w-full justify-center text-[14px]" disabled={busy || !S} onClick={doRender}>
            {busy ? <><I.LoaderCircle size={16} className="animate-spin" />Rendering…</> : <><I.Aperture size={16} />Render picture</>}
          </Btn>
        </div>
      </aside>

      <section className="relative min-h-[520px] overflow-hidden bg-[radial-gradient(circle_at_50%_40%,#161a22,#0b0d11_70%)]">
        <Preview studioRef={studio} aspect={frame.aspect} transparent={backdrop.kind === 'clear'} onCamera={(c) => setAngle(c)} />
        <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-[11.5px] text-slate-500"><I.MousePointer2 size={12} className="mr-1 inline" />Drag to move the camera · scroll to zoom · the render is sharper than this preview</div>
      </section>

      {result && <ResultModal result={result} ctx={ctx} onClose={() => setResult(null)} />}
    </div>
  );
}
