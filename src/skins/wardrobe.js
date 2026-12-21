// The 3D skin stage: a skinview3d player standing on a glowing pedestal inside a walk-in wardrobe,
// built from simple voxel-style boxes in the Aetheris colours (obsidian, emerald, cyan).
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SkinViewer } from 'skinview3d';
import { POSES, resetPlayer } from './poses';

export const C = {
  ink950: 0x0b0d11, ink900: 0x12151c, ink850: 0x161a22, ink800: 0x1b2029, ink700: 0x252b36,
  emerald: 0x10b981, cyan: 0x06b6d4, slate: 0x334155,
};
// Muted clothes colours so the player stays the brightest thing in the room.
const CLOTH = [0x0f5e48, 0x155e75, 0x3f3f6e, 0x4b3a2f, 0x334155, 0x0b7a55, 0x1e3a5f, 0x5b4636];

function mat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...opts }); }
// Emissive strength above ~1.2 clips the colour channels (emerald turns cyan), so keep it low and let bloom do the glow.
function glow(color, strength = 1) { return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: Math.min(1.15, strength / 2.2), roughness: 1 }); }
function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}
function rnd(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

const FLOOR = -18.5;   // floor height (the player's feet stand on the pedestal at y = -16)
const BACK = -34;       // back wall
const TOP = 40;         // top of the wardrobe

export function buildRoom() {
  const room = new THREE.Group();
  const r = rnd(7);
  const wood = mat(C.ink850, { roughness: 0.7 });
  const woodDark = mat(C.ink900, { roughness: 0.75 });
  const trim = mat(C.ink700, { roughness: 0.5, metalness: 0.3 });

  // Floor and back wall
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 160), mat(0x0d1016, { roughness: 0.45, metalness: 0.35 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, FLOOR, -20);
  room.add(floor);
  room.add(box(260, 140, 1, mat(C.ink950), 0, FLOOR + 70, BACK - 6));

  // Back panel of the central alcove, made of vertical slats
  for (let x = -22.5; x <= 22.5; x += 3) {
    room.add(box(2.7, TOP - FLOOR, 1, x % 2 ? woodDark : wood, x, (TOP + FLOOR) / 2, BACK + (r() * 0.3)));
  }

  // Side cabinets with shelves
  for (const side of [-1, 1]) {
    const cx = side * 36, w = 24, d = 20, cz = BACK + d / 2;
    const cab = new THREE.Group();
    cab.add(box(w, TOP - FLOOR, 1, woodDark, cx, (TOP + FLOOR) / 2, BACK + 0.6));          // back
    cab.add(box(1.4, TOP - FLOOR, d, wood, cx - side * (w / 2), (TOP + FLOOR) / 2, cz));  // outer wall
    cab.add(box(1.4, TOP - FLOOR, d, wood, cx + side * (w / 2), (TOP + FLOOR) / 2, cz));  // inner wall
    const shelves = [FLOOR + 1, -4, 9, 22, TOP - 1];
    shelves.forEach((y) => cab.add(box(w, 1.2, d, trim, cx, y, cz)));
    // inner LED strip down the inner edge, facing the player
    cab.add(box(0.9, TOP - FLOOR - 2, 0.9, glow(side < 0 ? C.emerald : C.cyan, 2.6), cx + side * (w / 2 - 0.9) * -1 + side * 0, (TOP + FLOOR) / 2, cz + d / 2 - 0.2));
    // under-shelf light lines
    shelves.slice(1, -1).forEach((y) => cab.add(box(w - 3, 0.25, 0.25, glow(side < 0 ? C.emerald : C.cyan, 1.4), cx, y - 0.75, cz + d / 2 - 1)));

    // Shelf contents
    // bottom: boots
    for (let i = 0; i < 3; i++) {
      const bx = cx - 7 + i * 7, col = mat(CLOTH[(i + (side > 0 ? 3 : 0)) % CLOTH.length]);
      cab.add(box(2.4, 2.6, 4.2, col, bx - 1.4, FLOOR + 3, cz + 2));
      cab.add(box(2.4, 2.6, 4.2, col, bx + 1.4, FLOOR + 3, cz + 2));
    }
    // folded clothes stacks
    for (const y of [-4, 9]) {
      for (let s = 0; s < 2; s++) {
        const sx = cx - 5 + s * 10;
        let h = y + 0.6;
        const n = 3 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          const th = 1.3;
          cab.add(box(8 + r() * 0.8, th, 7, mat(CLOTH[Math.floor(r() * CLOTH.length)]), sx + (r() - 0.5) * 0.8, h + th / 2, cz + 1));
          h += th;
        }
      }
    }
    // top shelf: hats and a glowing block
    cab.add(box(6, 3, 6, mat(CLOTH[side > 0 ? 1 : 0]), cx - side * 5, 22.6 + 1.5, cz));
    cab.add(box(8, 0.8, 8, mat(CLOTH[side > 0 ? 1 : 0]), cx - side * 5, 22.6 + 0.4, cz));
    const lamp = box(4, 4, 4, glow(side < 0 ? C.emerald : C.cyan, 1.8), cx + side * 5, 22.6 + 2, cz);
    lamp.userData.pulse = side;
    cab.add(lamp);
    room.add(cab);
  }

  // Top valance across the whole wardrobe, with a light strip underneath
  room.add(box(98, 5, 22, wood, 0, TOP + 2, BACK + 11));
  room.add(box(46, 0.7, 0.7, glow(C.emerald, 2.4), -11.5, TOP - 0.7, BACK + 21));
  room.add(box(46, 0.7, 0.7, glow(C.cyan, 2.4), 11.5, TOP - 0.7, BACK + 21));

  // Hanging rail with clothes at both ends (the middle stays clear behind the player)
  const metal = mat(0x8a94a6, { roughness: 0.3, metalness: 0.8 });
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 46, 12), metal);
  rail.rotation.z = Math.PI / 2; rail.position.set(0, 30, BACK + 7);
  room.add(rail);
  const hangers = [];
  [-20, -17, -14, 14, 17, 20].forEach((x, i) => {
    const g = new THREE.Group();
    g.position.set(x, 30, BACK + 7);
    g.add(box(0.3, 1.6, 0.3, metal, 0, -0.8, 0));                       // hook
    g.add(box(7, 0.5, 0.5, metal, 0, -1.8, 0));                         // bar
    const col = mat(CLOTH[(i * 3) % CLOTH.length]);
    g.add(box(7, 12, 1.4, col, 0, -8.2, 0));                            // shirt body
    g.add(box(2.4, 6, 1.4, col, -4.4, -5.4, 0));                        // sleeves
    g.add(box(2.4, 6, 1.4, col, 4.4, -5.4, 0));
    g.rotation.y = Math.PI / 2 + (r() - 0.5) * 0.25;                    // hung side-on, like a real rail
    g.userData.sway = r() * Math.PI * 2;
    hangers.push(g);
    room.add(g);
  });

  // Pedestal with a glowing ring
  const ped = new THREE.Group();
  ped.add(new THREE.Mesh(new THREE.CylinderGeometry(15, 16, 2.5, 48), mat(C.ink800, { roughness: 0.4, metalness: 0.4 })));
  ped.children[0].position.y = -16 - 1.25;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(15.3, 0.45, 8, 96), glow(C.emerald, 2.6));
  ring.rotation.x = Math.PI / 2; ring.position.y = -16 + 0.05;
  ped.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(16.2, 0.18, 8, 96), glow(C.cyan, 1.6));
  ring2.rotation.x = Math.PI / 2; ring2.position.y = FLOOR + 0.1;
  ped.add(ring2);
  room.add(ped);

  return { room, hangers, ring, lamps: room.children.flatMap((c) => c.children || []).filter((m) => m.userData?.pulse) };
}

/** A small voxel stool, shown for the Sit pose. */
function buildSeat() {
  const g = new THREE.Group();
  const top = mat(C.ink700, { roughness: 0.55, metalness: 0.2 });
  g.add(box(10, 1.6, 9, top, 0, -12.8, -1.5));
  g.add(box(10.2, 0.3, 0.3, glow(C.emerald, 2), 0, -12.1, 3.05));
  for (const [x, z] of [[-4, -5], [4, -5], [-4, 2], [4, 2]]) g.add(box(1.4, 2.6, 1.4, mat(C.ink900), x, -14.9, z));
  g.visible = false;
  return g;
}

export function createStage(canvas, { width, height, facing = 'front' }) {
  const home = facing === 'back' ? Math.PI - 0.5 : -0.45; // which way the player faces at rest
  const viewer = new SkinViewer({
    canvas, width, height,
    enableControls: false,
    fov: 36,
    background: C.ink950,
    pixelRatio: 'match-device',
  });
  const { scene, camera, renderer } = viewer;
  scene.fog = new THREE.Fog(C.ink950, 95, 230);

  // Lighting: soft fill, a warm key light from the front, coloured rims from the wardrobe LEDs.
  viewer.globalLight.intensity = 0.9;
  viewer.cameraLight.intensity = 0.35;
  scene.add(new THREE.HemisphereLight(0xb6c3d6, 0x0b0d11, 0.95));
  const key = new THREE.SpotLight(0xfff4e6, 1.35, 0, Math.PI / 6, 0.55, 0);
  key.position.set(14, 60, 46); key.target.position.set(0, -2, 0);
  scene.add(key, key.target);
  const rimL = new THREE.PointLight(C.emerald, 3.2, 70, 1); rimL.position.set(-22, 8, -18);
  const rimR = new THREE.PointLight(C.cyan, 3.2, 70, 1); rimR.position.set(22, 8, -18);
  const under = new THREE.PointLight(C.emerald, 1.6, 40, 1); under.position.set(0, -14, 12);
  scene.add(rimL, rimR, under);

  const { room, hangers, ring, lamps } = buildRoom();
  scene.add(room);
  const seat = buildSeat();
  viewer.playerWrapper.add(seat);

  // Bloom makes the LED strips glow.
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 1.05, 0.65, 0.6);
  viewer.composer.insertPass(bloom, 1);

  // Fixed camera in front of the wardrobe; the player turns on the pedestal instead.
  // The camera backs off far enough to show the player, the pedestal and some of the wardrobe at any
  // panel size; `zoom` is the user's scroll on top of that.
  let fitDist = 110, zoom = 1, sway = { x: 0, y: 0 }, swayT = { x: 0, y: 0 };
  function fit(w, h) {
    const t = Math.tan((camera.fov * Math.PI) / 360), aspect = w / h;
    fitDist = Math.max(44 / t, 36 / (t * aspect)) * 0.9;
  }
  function placeCamera() {
    const d = fitDist * zoom;
    camera.position.set(sway.x * 5, 4 + sway.y * 3, d);
    camera.lookAt(0, -2, 0);
  }
  fit(width, height);
  placeCamera();

  // Drag to turn the player, with a little momentum.
  let dragging = false, lastX = 0, vel = 0;
  viewer.playerWrapper.rotation.y = home;
  const onDown = (e) => { dragging = true; lastX = e.clientX; vel = 0; canvas.setPointerCapture?.(e.pointerId); canvas.style.cursor = 'grabbing'; };
  const onMove = (e) => {
    const r = canvas.getBoundingClientRect();
    swayT.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    swayT.y = ((e.clientY - r.top) / r.height - 0.5) * -2;
    if (!dragging) return;
    const dx = e.clientX - lastX; lastX = e.clientX;
    vel = dx * 0.01;
    viewer.playerWrapper.rotation.y += vel;
  };
  const onUp = () => { dragging = false; canvas.style.cursor = 'grab'; };
  const onWheel = (e) => { e.preventDefault(); zoom = Math.min(1.25, Math.max(0.45, zoom + e.deltaY * 0.0008)); placeCamera(); };
  const onLeave = () => { swayT.x = 0; swayT.y = 0; };
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // Per-frame extras on top of skinview3d's own loop.
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t = 0, raf = 0, prev = performance.now(), autoTurn = false;
  function tick(now) {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now; t += dt;
    if (!dragging && Math.abs(vel) > 0.0005) { viewer.playerWrapper.rotation.y += vel; vel *= 0.92; }
    if (autoTurn && !dragging) viewer.playerWrapper.rotation.y += dt * 0.6;
    if (!reduce) {
      sway.x += (swayT.x - sway.x) * 0.05; sway.y += (swayT.y - sway.y) * 0.05;
      placeCamera();
      ring.material.emissiveIntensity = 0.95 + Math.sin(t * 2) * 0.2;
      lamps.forEach((l, i) => { l.material.emissiveIntensity = 0.75 + Math.sin(t * 1.4 + i * 2) * 0.2; });
      hangers.forEach((h) => { h.rotation.z = Math.sin(t * 0.8 + h.userData.sway) * 0.025; });
    }
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  let current = null;
  const api = {
    viewer,
    async setSkin(src, variant) {
      await viewer.loadSkin(src, { model: variant === 'slim' ? 'slim' : 'default' });
    },
    setPose(id) {
      const p = POSES.find((x) => x.id === id) || POSES[0];
      resetPlayer(viewer.playerObject);
      viewer.animation = reduce && id !== 'sit' && id !== 'tpose' && id !== 'salute' && id !== 'point' ? null : p.make();
      if (reduce && viewer.animation === null) resetPlayer(viewer.playerObject);
      seat.visible = !!p.seat;
      current = id;
    },
    get pose() { return current; },
    /** Put a cape (or elytra) on the player, or take it off with null. */
    async setCape(src, mode = 'cape') {
      if (!src) { viewer.resetCape(); return; }
      await viewer.loadCape(src, { backEquipment: mode === 'elytra' ? 'elytra' : 'cape' });
    },
    /** Turn the player so the cape faces the camera. */
    showBack() { vel = 0; viewer.playerWrapper.rotation.y = Math.PI - 0.5; },
    showFront() { vel = 0; viewer.playerWrapper.rotation.y = -0.45; },
    setPaused(v) { if (viewer.animation) viewer.animation.paused = v; },
    setAutoTurn(v) { autoTurn = v; },
    setOuterLayer(v) { viewer.playerObject.skin.setOuterLayerVisible(v); },
    resetView() { zoom = 1; vel = 0; viewer.playerWrapper.rotation.y = home; placeCamera(); },
    turn(by) { vel = 0; viewer.playerWrapper.rotation.y += by; },
    setSize(w, h) { viewer.setSize(w, h); fit(w, h); placeCamera(); },
    snapshot() { viewer.render(); return canvas.toDataURL('image/png'); },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      scene.traverse((o) => { if (o.isMesh && o.parent && !viewer.playerObject.getObjectById(o.id)) { o.geometry?.dispose(); o.material?.dispose?.(); } });
      bloom.dispose?.();
      viewer.dispose();
    },
  };
  return api;
}
