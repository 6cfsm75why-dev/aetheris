// The render studio: a three.js scene around skinview3d's player model, built for good-looking stills.
// The same code drives the live preview and the high-resolution "Render" (on its own offscreen canvas).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PlayerObject } from 'skinview3d';
import { loadSkinToCanvas, loadCapeToCanvas } from 'skinview-utils';
import { buildRoom } from '../skins/wardrobe';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const DEG = Math.PI / 180;
const loadImage = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });

// ---------------------------------------------------------------- poses (static, in degrees)

const Z = { head: [0, 0, 0], rightArm: [0, 0, 0], leftArm: [0, 0, 0], rightLeg: [0, 0], leftLeg: [0, 0], lift: 0, seat: false };
const P = (o) => ({ ...Z, ...o });
/** head: [turn, nod, tilt]  arms: [swing, raise, twist]  legs: [swing, spread]. Swing below 0 is forward, raise lifts the arm out to the side. */
export const RENDER_POSES = [
  { id: 'stand', label: 'Standing', pose: P({ head: [12, 4, 0], rightArm: [4, 5, 0], leftArm: [-4, 5, 0], rightLeg: [0, 2], leftLeg: [0, 2] }) },
  { id: 'hero', label: 'Hero', pose: P({ head: [20, -8, 0], rightArm: [8, 16, 0], leftArm: [-6, 18, 0], rightLeg: [-6, 8], leftLeg: [6, 8] }) },
  { id: 'wave', label: 'Wave', pose: P({ head: [10, -4, 6], rightArm: [-10, 140, 0], leftArm: [0, 6, 0], rightLeg: [0, 3], leftLeg: [0, 3] }) },
  { id: 'victory', label: 'Victory', pose: P({ head: [0, -16, 0], rightArm: [-8, 150, 0], leftArm: [-8, 150, 0], rightLeg: [0, 6], leftLeg: [0, 6], lift: 2 }) },
  { id: 'walk', label: 'Walking', pose: P({ head: [8, 4, 0], rightArm: [30, 4, 0], leftArm: [-30, 4, 0], rightLeg: [-30, 0], leftLeg: [30, 0] }) },
  { id: 'run', label: 'Running', pose: P({ head: [0, 8, 0], rightArm: [65, 8, 0], leftArm: [-65, 8, 0], rightLeg: [-55, 0], leftLeg: [50, 0], lift: 1.5 }) },
  { id: 'point', label: 'Pointing', pose: P({ head: [22, 0, 0], rightArm: [-90, 6, 12], leftArm: [0, 5, 0], rightLeg: [0, 3], leftLeg: [0, 3] }) },
  { id: 'salute', label: 'Salute', pose: P({ head: [0, -4, 0], rightArm: [-152, -8, 0], leftArm: [0, 4, 0] }) },
  { id: 'think', label: 'Thinking', pose: P({ head: [-12, 12, -8], rightArm: [-100, -32, 0], leftArm: [-30, -12, 0] }) },
  { id: 'shrug', label: 'Shrug', pose: P({ head: [0, 0, 14], rightArm: [-20, 34, 0], leftArm: [-20, 34, 0] }) },
  { id: 'sit', label: 'Sitting', pose: P({ head: [10, 6, 0], rightArm: [-24, 6, 0], leftArm: [-24, 6, 0], rightLeg: [-90, 6], leftLeg: [-90, 6], lift: -6, seat: true }) },
  { id: 'tpose', label: 'T-pose', pose: P({ rightArm: [0, 90, 0], leftArm: [0, 90, 0] }) },
];

export function applyPose(p, pose) {
  p.resetJoints();
  const s = p.skin;
  s.head.rotation.set(pose.head[1] * DEG, pose.head[0] * DEG, -pose.head[2] * DEG);
  s.rightArm.rotation.set(pose.rightArm[0] * DEG, pose.rightArm[2] * DEG, -pose.rightArm[1] * DEG);
  s.leftArm.rotation.set(pose.leftArm[0] * DEG, -pose.leftArm[2] * DEG, pose.leftArm[1] * DEG);
  s.rightLeg.rotation.set(pose.rightLeg[0] * DEG, 0, -pose.rightLeg[1] * DEG);
  s.leftLeg.rotation.set(pose.leftLeg[0] * DEG, 0, pose.leftLeg[1] * DEG);
  // Hanging capes fall straight down; tilt it a little when the player moves.
  const motion = Math.max(Math.abs(pose.rightLeg[0]), Math.abs(pose.leftLeg[0]));
  p.cape.rotation.x = (10.8 + Math.min(40, motion * 0.6)) * DEG;
  p.position.y = pose.lift;
}

// ---------------------------------------------------------------- looks

export const FRAMES = [
  { id: 'avatar', label: 'Profile picture', aspect: 1, target: 9, dist: 48, fov: 28 },
  { id: 'bust', label: 'Upper body', aspect: 1, target: 3, dist: 68, fov: 28 },
  { id: 'full', label: 'Full body', aspect: 4 / 5, target: -1, dist: 92, fov: 28 },
  { id: 'banner', label: 'Banner', aspect: 16 / 9, target: 0, dist: 84, fov: 28 },
];
export const ANGLES = [
  { id: 'front', label: 'Front', yaw: 0, pitch: 4 },
  { id: 'three', label: 'Three-quarter', yaw: 32, pitch: 8 },
  { id: 'side', label: 'Side', yaw: 75, pitch: 4 },
  { id: 'hero', label: 'Low hero', yaw: 22, pitch: -14 },
  { id: 'top', label: 'From above', yaw: 18, pitch: 34 },
];
export const BACKDROPS = [
  { id: 'obsidian', label: 'Obsidian', kind: 'studio', top: '#1b2430', bottom: '#07090c', glow: '#10b981' },
  { id: 'emerald', label: 'Emerald', kind: 'studio', top: '#0f766e', bottom: '#022c22', glow: '#34d399' },
  { id: 'ocean', label: 'Ocean', kind: 'studio', top: '#0e7490', bottom: '#082f49', glow: '#67e8f9' },
  { id: 'sunset', label: 'Sunset', kind: 'studio', top: '#f59e0b', bottom: '#831843', glow: '#fbbf24' },
  { id: 'paper', label: 'Light', kind: 'studio', top: '#f1f5f9', bottom: '#cbd5e1', glow: '#ffffff' },
  { id: 'wardrobe', label: 'Wardrobe', kind: 'wardrobe' },
  { id: 'solid', label: 'Solid colour', kind: 'solid' },
  { id: 'clear', label: 'Transparent', kind: 'clear' },
];
/** Backdrop used when one of your own HDRIs is chosen. */
export const HDRI_BACKDROP = { id: 'hdri', label: 'Your HDRI', kind: 'hdri' };

/**
 * Turn an HDRI file into a three.js equirectangular texture.
 * Accepts .hdr (Radiance), .exr (OpenEXR) and ordinary .jpg/.png/.webp panoramas.
 */
export async function loadHdri({ name = '', blob }) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  let tex;
  if (ext === 'hdr' || ext === 'pic') {
    const loader = new RGBELoader().setDataType(THREE.HalfFloatType);
    const data = loader.parse(await blob.arrayBuffer());
    if (!data) throw new Error('That .hdr file could not be read.');
    tex = new THREE.DataTexture(data.data, data.width, data.height, THREE.RGBAFormat, data.type);
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.flipY = true;
  } else if (ext === 'exr') {
    const loader = new EXRLoader().setDataType(THREE.HalfFloatType);
    const data = loader.parse(await blob.arrayBuffer());
    tex = new THREE.DataTexture(data.data, data.width, data.height, data.format, data.type);
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.flipY = false;
  } else {
    const url = URL.createObjectURL(blob);
    try { tex = new THREE.Texture(await loadImage(url)); } finally { URL.revokeObjectURL(url); }
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
export const LIGHTS = [
  { id: 'studio', label: 'Studio' },
  { id: 'neon', label: 'Neon' },
  { id: 'golden', label: 'Golden hour' },
  { id: 'night', label: 'Night' },
];

function gradientTexture(top, bottom, glow) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, top); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A seamless photo-studio backdrop: a floor that curves up into the back wall. */
function buildCyclorama(look) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  // profile of the sweep (in the YZ plane), extruded across X
  const pts = [];
  const R = 40, floorY = -16, back = -70;
  pts.push(new THREE.Vector2(120, floorY));
  pts.push(new THREE.Vector2(back + R, floorY));
  for (let a = 0; a <= 16; a++) { const t = (a / 16) * (Math.PI / 2); pts.push(new THREE.Vector2(back + R - Math.sin(t) * R, floorY + (1 - Math.cos(t)) * R)); }
  pts.push(new THREE.Vector2(back, 200));
  const geo = new THREE.BufferGeometry();
  const W = 400, pos = [], uv = [], idx = [];
  pts.forEach((p, i) => {
    pos.push(-W / 2, p.y, p.x, W / 2, p.y, p.x);
    const v = Math.min(1, Math.max(0, (p.y - floorY) / 120));
    uv.push(0, 1 - v, 1, 1 - v);
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: gradientTexture(look.top, look.bottom), roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const sweep = new THREE.Mesh(geo, mat);
  sweep.receiveShadow = true;
  g.add(sweep);
  // a soft glow disc under the player
  const disc = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshBasicMaterial({ color: look.glow, transparent: true, opacity: 0.16, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = -15.95;
  g.add(disc);
  return g;
}

/** For the transparent look: catches the player's shadow and nothing else. */
function buildShadowCatcher() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.35 }));
  m.rotation.x = -Math.PI / 2; m.position.y = -16; m.receiveShadow = true;
  return m;
}

function buildSeat() {
  const g = new THREE.Group();
  const top = new THREE.MeshStandardMaterial({ color: 0x252b36, roughness: 0.55, metalness: 0.2 });
  const leg = new THREE.MeshStandardMaterial({ color: 0x12151c, roughness: 0.8 });
  const add = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); };
  add(10, 1.6, 9, top, 0, -12.8, -1.5);
  for (const [x, z] of [[-4, -5], [4, -5], [-4, 2], [4, 2]]) add(1.4, 2.6, 1.4, leg, x, -14.9, z);
  return g;
}

// ---------------------------------------------------------------- the studio

export function createStudio(canvas, { width, height, interactive = true, shadowSize = 2048, onCamera } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(interactive ? Math.min(2, window.devicePixelRatio || 1) : 1);
  renderer.setSize(width, height, interactive);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, width / height, 1, 1000);

  // Everything that turns with the HDRI rotation slider (the HDRI itself stays fixed in the world).
  const stage = new THREE.Group(); scene.add(stage);
  const player = new PlayerObject();
  player.backEquipment = null; // no cape unless one is chosen
  player.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  stage.add(player);
  const seat = buildSeat(); seat.visible = false; stage.add(seat);

  const skinCanvas = document.createElement('canvas'), capeCanvas = document.createElement('canvas');
  let skinTex = null, capeTex = null;

  // lights (positions and colours change with the lighting look)
  const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.6);
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 300 });
  key.shadow.camera.updateProjectionMatrix();
  const fill = new THREE.DirectionalLight(0xffffff, 0.6);
  const rimL = new THREE.DirectionalLight(0x10b981, 0), rimR = new THREE.DirectionalLight(0x06b6d4, 0);
  stage.add(hemi, key, key.target, fill, rimL, rimR);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let hdriTex = null, hdriEnv = null;

  let backdrop = null, room = null;
  let state = {
    pose: RENDER_POSES[0].pose, frame: FRAMES[0], yaw: 32, pitch: 8, zoom: 1,
    backdrop: BACKDROPS[0], solid: '#10b981', light: 'studio', outer: true, bloom: true,
    hdriRotate: 0, hdriStrength: 1, hdriBlur: 0, hdriLights: false,
  };

  // post-processing: bloom for glowing bits, then tone mapping and sRGB output
  const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.35, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function setLights() {
    applyLights();
    if (state.backdrop.kind !== 'hdri') return;
    // With an HDRI, the picture lights the player. The preset lights stay only if asked (keeps a sharp shadow).
    const keep = state.hdriLights ? 0.6 : 0;
    hemi.intensity *= keep; fill.intensity *= keep; rimL.intensity *= keep; rimR.intensity *= keep;
    key.intensity = state.hdriLights ? key.intensity * 0.6 : 0.9 * state.hdriStrength;
  }
  function applyLights() {
    const L = state.light;
    rimL.intensity = rimR.intensity = 0;
    if (L === 'studio') {
      hemi.color.set(0xdbe7f5); hemi.groundColor.set(0x1b2029); hemi.intensity = 0.85;
      key.color.set(0xfff6ea); key.intensity = 2.3; key.position.set(30, 55, 45);
      fill.color.set(0xbfd7ff); fill.intensity = 0.55; fill.position.set(-40, 15, 30);
      rimL.color.set(0xffffff); rimL.intensity = 1.1; rimL.position.set(-25, 30, -45);
    } else if (L === 'neon') {
      hemi.color.set(0x7dd3fc); hemi.groundColor.set(0x0b0d11); hemi.intensity = 0.45;
      key.color.set(0xffffff); key.intensity = 1.4; key.position.set(20, 50, 50);
      fill.intensity = 0;
      rimL.color.set(0x10b981); rimL.intensity = 3.2; rimL.position.set(-45, 20, -25);
      rimR.color.set(0x06b6d4); rimR.intensity = 3.2; rimR.position.set(45, 20, -25);
    } else if (L === 'golden') {
      hemi.color.set(0xffd9a8); hemi.groundColor.set(0x3b1d3d); hemi.intensity = 0.6;
      key.color.set(0xffb45e); key.intensity = 2.8; key.position.set(55, 28, 30);
      fill.color.set(0x8b5cf6); fill.intensity = 0.45; fill.position.set(-40, 10, 25);
      rimL.color.set(0xffd27a); rimL.intensity = 1.2; rimL.position.set(-30, 35, -40);
    } else {
      hemi.color.set(0x6b7fb8); hemi.groundColor.set(0x05060a); hemi.intensity = 0.35;
      key.color.set(0xb9ccff); key.intensity = 1.5; key.position.set(-35, 60, 30);
      fill.intensity = 0;
      rimL.color.set(0x67e8f9); rimL.intensity = 1.8; rimL.position.set(35, 25, -40);
    }
  }

  function setBackdrop() {
    if (backdrop) { scene.remove(backdrop); backdrop.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose?.(); o.material?.dispose?.(); }); backdrop = null; }
    if (room) { scene.remove(room); room = null; }
    const b = state.backdrop;
    scene.fog = null;
    if (b.kind === 'studio') { backdrop = buildCyclorama(b); scene.add(backdrop); scene.background = new THREE.Color(b.bottom); }
    else if (b.kind === 'wardrobe') {
      room = buildRoom().room;
      room.position.y = 0;
      room.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
      scene.add(room);
      scene.background = new THREE.Color(0x0b0d11);
      scene.fog = new THREE.Fog(0x0b0d11, 140, 320);
    } else if (b.kind === 'solid') { backdrop = buildShadowCatcher(); scene.add(backdrop); scene.background = new THREE.Color(state.solid); }
    else if (b.kind === 'hdri' && hdriTex) {
      backdrop = buildShadowCatcher(); scene.add(backdrop);
      scene.background = hdriTex;
    }
    else { backdrop = buildShadowCatcher(); scene.add(backdrop); scene.background = null; }
    applyHdri();
  }

  function applyHdri() {
    const on = state.backdrop.kind === 'hdri' && !!hdriEnv;
    scene.environment = on ? hdriEnv : null;
    scene.backgroundBlurriness = on ? state.hdriBlur : 0;
    scene.backgroundIntensity = on ? state.hdriStrength : 1;
    const k = on ? state.hdriStrength : 1;
    scene.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => { if (m && 'envMapIntensity' in m) m.envMapIntensity = k; }); });
    stage.rotation.y = on ? state.hdriRotate * DEG : 0;
    setLights();
  }

  function placeCamera() {
    const f = state.frame;
    camera.fov = f.fov;
    camera.aspect = canvas.width && canvas.height ? canvas.width / canvas.height : f.aspect;
    const d = f.dist * state.zoom;
    const yaw = (state.yaw + (state.backdrop.kind === 'hdri' && hdriEnv ? state.hdriRotate : 0)) * DEG, pitch = state.pitch * DEG;
    const ty = f.target + state.pose.lift * (f.id === 'avatar' ? 1 : 0.5);
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * d, ty + Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d);
    camera.lookAt(0, ty, 0);
    camera.updateProjectionMatrix();
    // keep the key light's shadow box around the player
    key.target.position.set(0, 0, 0);
  }

  function render() {
    // Bloom would erase the transparency, so a transparent render skips the post-processing.
    if (state.backdrop.kind === 'clear') { renderer.setRenderTarget(null); renderer.render(scene, camera); }
    else { bloom.enabled = state.bloom; composer.render(); }
  }

  // render on demand, at most once per frame
  let dirty = true, raf = 0, disposed = false;
  const invalidate = () => { dirty = true; };
  function loop() {
    if (disposed) return;
    if (dirty) { dirty = false; render(); }
    raf = requestAnimationFrame(loop);
  }
  if (interactive) raf = requestAnimationFrame(loop);

  // orbit the camera by dragging; scroll to zoom
  let drag = null;
  const onDown = (e) => { drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch }; canvas.setPointerCapture?.(e.pointerId); canvas.style.cursor = 'grabbing'; };
  const onMove = (e) => {
    if (!drag) return;
    state.yaw = drag.yaw - (e.clientX - drag.x) * 0.4;
    state.pitch = Math.max(-35, Math.min(60, drag.pitch + (e.clientY - drag.y) * 0.3));
    placeCamera(); invalidate(); onCamera?.({ yaw: state.yaw, pitch: state.pitch, zoom: state.zoom });
  };
  const onUp = () => { drag = null; canvas.style.cursor = 'grab'; };
  const onWheel = (e) => { e.preventDefault(); state.zoom = Math.min(1.8, Math.max(0.55, state.zoom + e.deltaY * 0.0008)); placeCamera(); invalidate(); onCamera?.({ yaw: state.yaw, pitch: state.pitch, zoom: state.zoom }); };
  if (interactive) {
    canvas.style.cursor = 'grab';
    canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
  }

  setLights(); setBackdrop(); applyPose(player, state.pose); placeCamera();

  const api = {
    get state() { return state; },
    async setSkin(src, variant) {
      const img = await loadImage(src);
      loadSkinToCanvas(skinCanvas, img);
      skinTex?.dispose();
      skinTex = new THREE.CanvasTexture(skinCanvas);
      skinTex.magFilter = skinTex.minFilter = THREE.NearestFilter;
      skinTex.colorSpace = THREE.SRGBColorSpace;
      player.skin.map = skinTex;
      player.skin.modelType = variant === 'slim' ? 'slim' : 'default';
      player.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      invalidate();
    },
    async setCape(src, mode = 'cape') {
      if (!src) { player.backEquipment = null; capeTex?.dispose(); capeTex = null; invalidate(); return; }
      const img = await loadImage(src);
      loadCapeToCanvas(capeCanvas, img);
      capeTex?.dispose();
      capeTex = new THREE.CanvasTexture(capeCanvas);
      capeTex.magFilter = capeTex.minFilter = THREE.NearestFilter;
      capeTex.colorSpace = THREE.SRGBColorSpace;
      player.cape.map = capeTex; player.elytra.map = capeTex;
      player.backEquipment = mode === 'elytra' ? 'elytra' : 'cape';
      player.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      invalidate();
    },
    /** Use an HDRI texture from loadHdri() (or null to remove it). The studio takes ownership. */
    setHdri(tex) {
      if (hdriEnv) hdriEnv.dispose();
      if (hdriTex && hdriTex !== tex) hdriTex.dispose();
      hdriTex = tex || null;
      hdriEnv = tex ? pmrem.fromEquirectangular(tex).texture : null;
      setBackdrop(); placeCamera(); invalidate();
    },
    /** Change any of: pose, frame, yaw, pitch, zoom, backdrop, solid, light, outer, bloom. */
    set(patch) {
      const prev = state;
      state = { ...state, ...patch };
      if (patch.pose) { applyPose(player, state.pose); seat.visible = !!state.pose.seat; }
      if (patch.light || 'hdriLights' in patch) setLights();
      if ('hdriStrength' in patch || 'hdriBlur' in patch || 'hdriRotate' in patch) applyHdri();
      if ('hdriRotate' in patch) placeCamera();
      if (patch.backdrop || (patch.solid && state.backdrop.kind === 'solid')) setBackdrop();
      if ('outer' in patch) player.skin.setOuterLayerVisible(state.outer);
      if (patch.frame !== prev.frame || patch.pose || 'yaw' in patch || 'pitch' in patch || 'zoom' in patch) placeCamera();
      invalidate();
    },
    setSize(w, h) {
      renderer.setSize(w, h, interactive);
      composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
      bloom.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
      placeCamera(); invalidate();
    },
    renderNow() { render(); },
    dispose() {
      disposed = true; cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); });
      skinTex?.dispose(); capeTex?.dispose(); hdriEnv?.dispose(); hdriTex?.dispose(); pmrem.dispose(); rt.dispose(); composer.dispose?.();
      renderer.dispose(); renderer.forceContextLoss?.();
    },
  };
  return api;
}

/** Halve an image step by step for a clean downscale (supersampling). */
function downscale(src, w, h) {
  let cur = src;
  while (cur.width / 2 >= w) {
    const c = document.createElement('canvas'); c.width = Math.round(cur.width / 2); c.height = Math.round(cur.height / 2);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, c.width, c.height);
    cur = c;
  }
  if (cur.width === w && cur.height === h) return cur;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, w, h);
  return c;
}

/**
 * Render a still at full quality on its own canvas.
 * `long` is the size of the longer side in pixels; renders 2× larger and scales down when the GPU allows.
 */
export async function renderStill({ skin, cape, hdri, state, long = 2048 }) {
  const aspect = state.frame.aspect;
  const w = aspect >= 1 ? long : Math.round(long * aspect);
  const h = aspect >= 1 ? Math.round(long / aspect) : long;
  const probe = document.createElement('canvas').getContext('webgl2');
  const max = Math.min(8192, probe?.getParameter(probe.MAX_RENDERBUFFER_SIZE) || 4096, probe?.getParameter(probe.MAX_TEXTURE_SIZE) || 4096);
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  const ss = Math.max(1, Math.min(2, Math.floor(max / Math.max(w, h))));
  const canvas = document.createElement('canvas');
  canvas.width = w * ss; canvas.height = h * ss;
  const studio = createStudio(canvas, { width: w * ss, height: h * ss, interactive: false, shadowSize: 4096 });
  try {
    if (skin) await studio.setSkin(skin.data_url, skin.variant);
    if (cape?.src) await studio.setCape(cape.src, cape.mode);
    if (hdri && state.backdrop.kind === 'hdri') studio.setHdri(await loadHdri(hdri));
    studio.set({ ...state });
    studio.renderNow();
    const out = downscale(canvas, w, h);
    return { dataUrl: out.toDataURL('image/png'), width: w, height: h };
  } finally {
    studio.dispose();
  }
}
