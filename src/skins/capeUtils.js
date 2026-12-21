// Cape helpers. A cape texture is 64×32 (HD capes are bigger copies of the same layout):
//   outside (seen from behind the player)  x1  y1  10×16      inside (against the back)  x12 y1 10×16
//   top x1 y0 10×1 · bottom x11 y0 10×1 · edges x0 y1 and x11 y1 (1×16)
//   elytra wings start at x22 (outside face x24 y2 10×20, inside x36 y2, edges x22/x34 y2 2×20, top x24 y0, bottom x34 y0)
// The designer edits the 10×16 outside face; everything else is built from it.

export const W = 10, H = 16;

const loadImage = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const parse = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
export const shade = (h, k) => { const [r, g, b] = parse(h); return k < 0 ? hex(r * (1 + k), g * (1 + k), b * (1 + k)) : hex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k); };
const mix = (a, b, t) => { const A = parse(a), B = parse(b); return hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); };

/** Make any cape image safe for the 3D viewer: animated strips keep their first frame. */
export async function normalizeCape(src) {
  const img = await loadImage(src);
  const { width: w, height: h } = img;
  if (w === 2 * h || w * 17 === h * 22 || w * 11 === h * 23) return src;
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w / 2);
  c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/png');
}

function scaleOf(img) {
  if (img.width === 2 * img.height) return img.width / 64;
  if (img.width * 11 === img.height * 23) return img.width / 46;
  if (img.width * 17 === img.height * 22) return img.width / 22;
  return img.width / 64;
}

/** A thumbnail of the cape's outside face. */
export async function capeThumb(src, px = 6) {
  const img = await loadImage(await normalizeCape(src));
  const k = scaleOf(img);
  const c = document.createElement('canvas'); c.width = W * px; c.height = H * px;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  g.drawImage(img, k, k, W * k, H * k, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

/** Read the outside face back into a 10×16 grid of colours, for editing a saved cape. */
export async function readFront(src) {
  const img = await loadImage(await normalizeCape(src));
  const k = scaleOf(img);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  // sample the middle of each (possibly HD) pixel
  const big = document.createElement('canvas'); big.width = img.width; big.height = img.height;
  const bg = big.getContext('2d'); bg.drawImage(img, 0, 0);
  const grid = [];
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) {
      const d = bg.getImageData(Math.floor((1 + x + 0.5) * k), Math.floor((1 + y + 0.5) * k), 1, 1).data;
      row.push(d[3] < 20 ? '#12151c' : hex(d[0], d[1], d[2]));
    }
    grid.push(row);
  }
  return grid;
}

/** Build a full 64×32 cape texture (with matching elytra) from a 10×16 design. */
export function buildCape(grid, { inside = 'shade' } = {}) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d');
  const put = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  const at = (x, y) => grid[Math.max(0, Math.min(H - 1, y))][Math.max(0, Math.min(W - 1, x))];
  const insideCol = (col) => inside === 'shade' ? shade(col, -0.45) : inside === 'same' ? col : inside;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    put(1 + x, 1 + y, at(x, y));                       // outside
    put(12 + (W - 1 - x), 1 + y, insideCol(at(x, y))); // inside, mirrored so it lines up
  }
  for (let x = 0; x < W; x++) { put(1 + x, 0, shade(at(x, 0), -0.15)); put(11 + x, 0, shade(at(x, H - 1), -0.25)); }
  for (let y = 0; y < H; y++) { put(0, 1 + y, shade(at(0, y), -0.2)); put(11, 1 + y, shade(at(W - 1, y), -0.2)); }
  // Elytra: stretch the 10×16 design over each 10×20 wing face.
  const ey = (y) => Math.min(H - 1, Math.floor((y * H) / 20));
  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) {
    put(24 + x, 2 + y, at(x, ey(y)));
    put(36 + x, 2 + y, insideCol(at(9 - x, ey(y))));
  }
  for (let y = 0; y < 20; y++) for (let x = 0; x < 2; x++) { put(22 + x, 2 + y, shade(at(0, ey(y)), -0.2)); put(34 + x, 2 + y, shade(at(9, ey(y)), -0.2)); }
  for (let x = 0; x < 10; x++) for (let y = 0; y < 2; y++) { put(24 + x, y, shade(at(x, 0), -0.15)); put(34 + x, y, shade(at(x, H - 1), -0.25)); }
  return c.toDataURL('image/png');
}

const grid = (fn) => Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => fn(x, y)));

const INK = '#12151c', INK2 = '#1b2029', EM = '#10b981', CY = '#06b6d4';

// The Aetheris mark (a hexagon with a glowing triangle), drawn in 10×16 pixels.
const MARK = [
  '..........',
  '..........',
  '....##....',
  '..##oo##..',
  '.#oooooo#.',
  '.#ooTToo#.',
  '.#oTTTTo#.',
  '.#oTTTTo#.',
  '.#ooTToo#.',
  '..##oo##..',
  '....##....',
  '..........',
];

/** Designs to start from. Each returns a 10×16 grid. */
export const TEMPLATES = [
  { id: 'aetheris', label: 'Aetheris', make: () => grid((x, y) => {
    const r = MARK[y - 2]?.[x];
    if (r === '#') return mix(EM, CY, y / 12);
    if (r === 'T') return '#e6fffa';
    if (r === 'o') return '#0d1f22';
    if (y === H - 2) return x % 2 ? EM : CY;
    return y % 4 === 0 && x % 3 === 0 ? INK2 : INK;
  }) },
  { id: 'emerald', label: 'Emerald fade', make: () => grid((x, y) => mix('#34d399', '#064e3b', y / (H - 1))) },
  { id: 'ocean', label: 'Ocean fade', make: () => grid((x, y) => mix('#67e8f9', '#0c4a6e', y / (H - 1))) },
  { id: 'sunset', label: 'Sunset', make: () => grid((x, y) => mix('#fbbf24', '#9d174d', y / (H - 1))) },
  { id: 'stripes', label: 'Stripes', make: () => grid((x, y) => ((x + y) % 4 < 2 ? EM : INK)) },
  { id: 'split', label: 'Split', make: () => grid((x, y) => (x === 0 || x === W - 1 || y === 0 || y === H - 1 ? '#e2e8f0' : x < W / 2 ? EM : CY)) },
  { id: 'checker', label: 'Checker', make: () => grid((x, y) => ((Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? '#e2e8f0' : '#334155')) },
  { id: 'night', label: 'Starry night', make: () => {
    let s = 9; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    return grid((x, y) => (r() < 0.09 ? '#fef9c3' : mix('#1e1b4b', '#020617', y / (H - 1))));
  } },
  { id: 'blank', label: 'Blank', make: () => grid(() => INK) },
];

/** Turn any picture into a 10×16 design (cover-fit, nearest colour per pixel). */
export async function imageToGrid(src) {
  const img = await loadImage(src);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const s = Math.max(W / img.width, H / img.height);
  const dw = img.width * s, dh = img.height * s;
  g.fillStyle = INK; g.fillRect(0, 0, W, H);
  g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  const d = g.getImageData(0, 0, W, H).data;
  return grid((x, y) => { const i = (y * W + x) * 4; return hex(d[i], d[i + 1], d[i + 2]); });
}

export const PALETTE = [
  '#12151c', '#1b2029', '#334155', '#94a3b8', '#e2e8f0', '#ffffff',
  '#10b981', '#064e3b', '#06b6d4', '#0c4a6e', '#3b82f6', '#8b5cf6',
  '#ec4899', '#f43f5e', '#f97316', '#fbbf24', '#a3e635', '#7c2d12',
];
