// Skin helpers: an original starter skin drawn in code, slim-arm detection, and flat front previews.

// Each body part is a box unwrapped onto the 64×64 texture. (x, y) is the top-left of its net.
const PARTS = {
  head: { x: 0, y: 0, w: 8, h: 8, d: 8 },
  body: { x: 16, y: 16, w: 8, h: 12, d: 4 },
  rArm: { x: 40, y: 16, w: 4, h: 12, d: 4 },
  lArm: { x: 32, y: 48, w: 4, h: 12, d: 4 },
  rLeg: { x: 0, y: 16, w: 4, h: 12, d: 4 },
  lLeg: { x: 16, y: 48, w: 4, h: 12, d: 4 },
};

function faces({ x, y, w, h, d }) {
  return {
    top: [x + d, y, w, d], bottom: [x + d + w, y, w, d],
    right: [x, y + d, d, h], front: [x + d, y + d, w, h], left: [x + d + w, y + d, d, h], back: [x + 2 * d + w, y + d, w, h],
  };
}

function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

/** The built-in "Aetheris Explorer" skin: an original design in the app's colours. Returns a PNG data URL. */
export function starterSkin() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const r = rng(1337);
  const shade = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt))));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  const px = (x, y, col, noise = 0.08) => { g.fillStyle = shade(col, (r() - 0.5) * noise); g.fillRect(x, y, 1, 1); };
  const fill = ([x, y, w, h], colFn, noise) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, typeof colFn === 'function' ? colFn(i, j, w, h) : colFn, noise); };
  const box = (p, colFn, noise) => { const f = faces(p); for (const k in f) fill(f[k], (i, j, w, h) => colFn(k, i, j, w, h), noise); };

  const SKINC = '#E8B48A', HAIR = '#2B1D16', HOOD = '#0E9F6E', HOOD_D = '#0B7A55', TRIM = '#22D3EE', PANTS = '#1F2633', BOOT = '#3A2A20', SOLE = '#151A22';

  // Head: hair on top, back and upper sides; face in front.
  box(PARTS.head, (face, i, j) => {
    if (face === 'top') return HAIR;
    if (face === 'bottom') return SKINC;
    if (face === 'back') return j < 7 ? HAIR : SKINC;
    if (face === 'left' || face === 'right') return j < 3 || (j < 5 && (face === 'right' ? i < 3 : i > 4)) ? HAIR : SKINC;
    // front
    if (j < 2 || (j === 2 && (i < 2 || i > 5 || i === 3))) return HAIR;
    return SKINC;
  });
  const F = faces(PARTS.head).front; // [8,8,8,8]
  const eye = (x) => { px(F[0] + x, F[1] + 4, '#F8FAFC', 0); px(F[0] + x + 1, F[1] + 4, '#0891B2', 0); };
  eye(1); eye(5);
  px(F[0] + 1, F[1] + 3, HAIR, 0); px(F[0] + 2, F[1] + 3, HAIR, 0); px(F[0] + 5, F[1] + 3, HAIR, 0); px(F[0] + 6, F[1] + 3, HAIR, 0);
  px(F[0] + 3, F[1] + 5, '#D49A72', 0); px(F[0] + 4, F[1] + 5, '#D49A72', 0);
  for (let i = 3; i < 5; i++) px(F[0] + i, F[1] + 6, '#9A5B3F', 0);

  // Body: emerald hoodie with cyan zip and pocket.
  box(PARTS.body, (face, i, j, w, h) => {
    if (face === 'front') {
      if (i === 3 || i === 4) return j < 9 ? (i === 3 ? TRIM : HOOD_D) : HOOD;
      if (j >= 7 && j <= 9 && i > 0 && i < 7) return HOOD_D;
      if (j === 0 && (i < 2 || i > 5)) return HOOD_D;
      return j === h - 1 ? HOOD_D : HOOD;
    }
    if (face === 'back' && j < 3 && i > 1 && i < 6) return HOOD_D;
    return j === h - 1 ? HOOD_D : HOOD;
  });
  // Arms: hoodie sleeves with cyan cuffs and hands.
  for (const p of [PARTS.rArm, PARTS.lArm]) box(p, (face, i, j, w, h) => {
    if (face === 'top') return HOOD;
    if (face === 'bottom') return SKINC;
    if (j >= h - 3) return SKINC;
    if (j === h - 4) return TRIM;
    return HOOD;
  });
  // Legs: dark trousers and boots.
  for (const p of [PARTS.rLeg, PARTS.lLeg]) box(p, (face, i, j, w, h) => {
    if (face === 'bottom') return SOLE;
    if (face === 'top') return PANTS;
    if (j >= h - 3) return j === h - 1 ? SOLE : BOOT;
    if (face === 'front' && j === 5 && i === 1) return '#2C3545';
    return PANTS;
  });
  return c.toDataURL('image/png');
}

function loadImage(src) {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}

/** Guess the arm model: slim skins leave the 4th column of the right arm empty. */
export async function detectVariant(src) {
  try {
    const img = await loadImage(src);
    if (img.height !== 64) return 'classic';
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(54, 20, 2, 12).data;
    for (let k = 3; k < d.length; k += 4) if (d[k] !== 0) return 'classic';
    return 'slim';
  } catch { return 'classic'; }
}

/** Draw a flat front view of a skin (16×32 pixels, scaled) for thumbnails. */
export async function frontPreview(src, variant = 'classic', scale = 4) {
  const img = await loadImage(src);
  const legacy = img.height === 32;
  const a = variant === 'slim' ? 3 : 4;
  const c = document.createElement('canvas'); c.width = 16 * scale; c.height = 32 * scale;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const put = (sx, sy, sw, sh, dx, dy, flip = false) => {
    if (flip) { g.save(); g.translate((dx + sw) * scale, dy * scale); g.scale(-1, 1); g.drawImage(img, sx, sy, sw, sh, 0, 0, sw * scale, sh * scale); g.restore(); }
    else g.drawImage(img, sx, sy, sw, sh, dx * scale, dy * scale, sw * scale, sh * scale);
  };
  const ax = 4 - a; // arm offset so slim arms hug the body
  // base layer
  put(8, 8, 8, 8, 4, 0);                       // head
  put(20, 20, 8, 12, 4, 8);                    // body
  put(44, 20, a, 12, ax, 8);                   // right arm (viewer's left)
  if (legacy) put(44, 20, a, 12, 12, 8, true); else put(36, 52, a, 12, 12, 8); // left arm
  put(4, 20, 4, 12, 4, 20);                    // right leg
  if (legacy) put(4, 20, 4, 12, 8, 20, true); else put(20, 52, 4, 12, 8, 20); // left leg
  // overlay layer
  put(40, 8, 8, 8, 4, 0);
  if (!legacy) {
    put(20, 36, 8, 12, 4, 8);
    put(44, 36, a, 12, ax, 8);
    put(52, 52, a, 12, 12, 8);
    put(4, 36, 4, 12, 4, 20);
    put(4, 52, 4, 12, 8, 20);
  }
  return c.toDataURL('image/png');
}
