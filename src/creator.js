// Texture creator: the TXTUR Graphic Lab pattern generator and image prep
// tool, built into the model workspace. It renders seamless procedural
// patterns (or prepares an uploaded image into a seamless square) and hands
// the result straight to the displacement pipeline with "Use on model".
//
// It lives in a shadow root so its element ids and styles stay separate from
// the main UI. Nothing is built until the creator is first opened.
import CSS from './creator.css?inline';

const TAU = Math.PI * 2, S3 = Math.sqrt(3), R2 = Math.SQRT1_2, DEG = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), fr = (x) => x - Math.floor(x), lerp = (a, b, t) => a + (b - a) * t;

const MARKUP = `
<div class="wrap" id="wrap">
<header>
 <h1>Texture creator<span>make a pattern or prep an image, then use it on the model</span></h1>
 <div class="seg" id="tabs"><button data-m="gen" aria-pressed="true">Generate</button><button data-m="prep" aria-pressed="false">Prep image</button></div>
 <button class="btn" id="undo" title="Undo (Ctrl+Z)">Undo</button>
 <button class="btn" id="rand">Randomize</button>
 <button class="btn" id="exp">Export PNG</button>
 <button class="btn go" id="use" title="Send this texture to the Texture panel and the selected surfaces">Use on model</button>
 <button class="btn" id="close" title="Back to the model (Esc)">Back to model</button>
</header>
<div class="app">
 <div class="left">
  <div class="stage">
   <div class="view" id="view"><canvas id="vc"></canvas><div id="pbar"></div><div id="pempty" hidden><strong>Drop an image here</strong><span>or load one, then drag on it to choose the area to use.</span><span><label class="btn" for="pfile">Load image…</label></span></div></div>
   <div class="vbar"><div class="seg" id="viewseg"><button data-v="0">Single tile</button><button data-v="1">2 × 2 tiled</button></div><span id="stat">Rendering…</span></div>
  </div>
  <div class="presets" id="presets" aria-label="Presets"></div>
  <div class="mine" id="mine">
   <div class="minehead"><strong>My patterns</strong><input type="text" id="mname" maxlength="60" placeholder="Name this pattern" aria-label="Pattern name"><button class="btn" id="msave" title="Save the current generator settings so you can come back to them (Ctrl+S)">Save pattern</button></div>
   <div class="presets" id="mlist" aria-label="My patterns"></div>
  </div>
 </div>
 <aside class="rack">
 <div class="use"><div class="ctl wide"><label for="useRes">Send at</label><select id="useRes"><option value="512">512 px</option><option value="1024">1024 px</option><option value="2048">2048 px</option><option value="4096">4096 px</option></select></div>
  <p class="hint" id="useHint">Use on model sends the height of the pattern (white = raised) as a 16-bit height map to the Texture panel, so it is displaced on the selected surfaces right away.</p></div>
 <fieldset id="fs"><div id="ctls"></div></fieldset>
 <div id="prep" hidden>
  <details open><summary>Source image</summary><div class="sec">
   <div class="btns"><label class="btn" for="pfile">Load image…</label><input type="file" id="pfile" accept="image/*" hidden></div>
   <p class="hint" id="pinfo">Load an image, or drop one onto the stage. Drag on it to draw the area you want; drag inside to move it, or drag a corner to resize.</p>
  </div></details>
  <details open><summary>Selection</summary><div class="sec">
   <label class="chk"><input type="checkbox" id="psq">Keep the selection square</label>
   <div class="ctl"><label for="ptol">Trim tolerance</label><input type="range" id="ptol" min="0" max="80" step="1"><output id="o-ptol"></output></div>
   <div class="ctl"><label for="pins">Edge inset</label><input type="range" id="pins" min="0" max="40" step="1"><output id="o-pins"></output></div>
   <div class="btns"><button class="btn" id="ptrim">Auto-trim borders</button><button class="btn" id="pall">Select all</button></div>
   <p class="hint" id="psel">No image loaded.</p>
  </div></details>
  <details open><summary>Fill and tiling</summary><div class="sec">
   <div class="ctl wide"><label for="pfit">Fill method</label><select id="pfit"><option value="cover">Crop to fill</option><option value="stretch">Stretch to fill</option><option value="extend">Fit, extend edge pixels</option><option value="mirror">Fit, mirror into gaps</option></select></div>
   <div class="ctl"><label for="pblend">Seamless blend</label><input type="range" id="pblend" min="0" max=".45" step=".01"><output id="o-pblend"></output></div>
   <div class="ctl"><label for="pbg">Backing colour</label><input type="color" id="pbg"><output id="o-pbg"></output></div>
   <div class="ctl wide"><label for="pout">Export size</label><select id="pout"><option value="512">512 × 512</option><option value="1024">1024 × 1024</option><option value="2048">2048 × 2048</option><option value="4096">4096 × 4096</option></select></div>
   <div class="prev"><canvas id="pc"></canvas></div>
   <div class="seg" id="ptile"><button data-v="0">Single tile</button><button data-v="1">2 × 2 tiled</button></div>
   <div class="btns"><button class="btn" id="pexp">Export prepared PNG</button></div>
   <p class="hint">The result is always a full square with no empty margins. Transparent areas sit on the backing colour. Seamless blend cross-fades the edges with a half-tile offset copy so opposite edges match; 0 turns it off.</p>
  </div></details>
 </div></aside>
</div>
<div id="ov" hidden><div class="box"><strong id="ovt">Your image</strong><img id="ovimg" alt="Exported texture"><p class="hint" style="margin:0">This view can't save files directly. Right-click the image and choose Save image as, or long-press it on a phone.</p><button class="btn" id="ovx">Close</button></div></div>
<div id="toast" role="status"></div>
</div>`;

const DEF = {
  pattern: 'glyph', glyph: 'circle', layout: 'hex', N: 28, stretch: 1, stroke: 0.25, waveAmp: 0.3, waveFreq: 2, waveDrift: 0, ringDen: 1, ringTwist: 0, orient: true, jit: 0.8, noiseScale: 5, seed: 7,
  sMin: 0.08, sMax: 0.95, rot: 0, twist: 0, jitter: 0,
  mod: 'radial', modAng: 90, modCx: 0.5, modCy: 0.5, modAsp: 1, modR: 0.6, modW: 0.15, modScale: 3, modGamma: 1, modInv: false,
  warp: 'none', warpAmt: 0.05, warpScale: 3,
  mode: 'ink', profile: 'round', bevel: 0.3, depth: 0.8, engrave: false, az: 225, el: 40, amb: 0.35, gloss: 0.15, ao: 0.25,
  colA: '#f4f2ee', colB: '#1b1b1a', seamless: true, tiled: false, out: '2048', useRes: '2048',
};
const PRESETS = [
  ['Dot burst', { pattern: 'rings', N: 30, ringDen: 1, ringTwist: 0.12, sMin: 0, sMax: 0.85, mod: 'radial', modR: 0.62, modInv: true, colA: '#f0f0ee', colB: '#141414', seamless: false }],
  ['Cross field', { pattern: 'glyph', glyph: 'plusx', layout: 'square', N: 18, stroke: 0.2, sMin: 0.25, sMax: 1.05, mod: 'linear', modAng: 90, colA: '#ffffff', colB: '#111111', seamless: false }],
  ['Blue halftone', { glyph: 'circle', layout: 'hex', N: 44, sMin: 0, sMax: 1.05, mod: 'ring', modR: 0.26, modW: 0.2, modAsp: 2.2, colA: '#f7f7f7', colB: '#1d9be0' }],
  ['Fluted ribs', { pattern: 'waves', N: 14, waveAmp: 0, sMin: 1, sMax: 1, mod: 'none', mode: 'relief', profile: 'round', bevel: 1, depth: 0.35, colA: '#d9dbde', colB: '#d9dbde', gloss: 0.1, ao: 0.35 }],
  ['Wavy wall', { pattern: 'waves', N: 7, waveAmp: 0.45, waveFreq: 2, waveDrift: 1, sMin: 1, sMax: 1, mod: 'none', mode: 'relief', profile: 'smooth', bevel: 1, depth: 0.45, colA: '#e4e4e2', colB: '#e4e4e2', ao: 0.3 }],
  ['Ogee cushions', { pattern: 'ogee', N: 4, stretch: 1.4, waveAmp: 0.18, sMin: 0.9, sMax: 0.9, mod: 'none', mode: 'relief', profile: 'round', bevel: 0.6, depth: 0.3, colA: '#cbb595', colB: '#cbb595', ao: 0.4 }],
  ['Cube relief', { glyph: 'cube', layout: 'hex', N: 7, stroke: 0.2, sMin: 1, sMax: 1, mod: 'none', mode: 'relief', profile: 'linear', bevel: 0.04, depth: 1, colA: '#efefed', colB: '#efefed', ao: 0.1 }],
  ['Pyramid knurl', { glyph: 'square', layout: 'square', N: 30, sMin: 1, sMax: 1, mod: 'none', mode: 'relief', profile: 'linear', bevel: 0.5, depth: 0.5, colA: '#b9bcc0', colB: '#b9bcc0', gloss: 0.55, amb: 0.3, ao: 0.2 }],
  ['Flower petals', { pattern: 'petals', N: 4, sMin: 0.5, sMax: 0.5, mod: 'none', mode: 'relief', engrave: true, profile: 'round', bevel: 0.22, depth: 0.6, colA: '#d8cfbd', colB: '#d8cfbd', ao: 0.3 }],
  ['Organic worms', { pattern: 'worms', noiseScale: 9, sMin: 0.5, sMax: 0.5, mod: 'none', warp: 'noise', warpAmt: 0.03, warpScale: 4, mode: 'relief', profile: 'round', bevel: 0.04, depth: 0.5, colA: '#a7abb0', colB: '#a7abb0', gloss: 0.35, ao: 0.2 }],
  ['Pebble cells', { pattern: 'cells', N: 9, jit: 0.9, sMin: 0.85, sMax: 0.85, mod: 'none', mode: 'relief', profile: 'round', bevel: 0.25, depth: 0.5, colA: '#c4c0b8', colB: '#c4c0b8', ao: 0.4 }],
  ['Scales', { pattern: 'scales', N: 7, sMin: 0.6, sMax: 0.6, mod: 'none', mode: 'relief', profile: 'round', bevel: 0.5, depth: 0.5, colA: '#c9b28f', colB: '#c9b28f', ao: 0.3 }],
  ['Line warp', { glyph: 'bar', layout: 'square', N: 34, sMin: 0.12, sMax: 0.85, mod: 'radial', modR: 0.55, modAsp: 0.6, warp: 'bulge', warpAmt: 0.35, colA: '#f2e500', colB: '#121212', seamless: false }],
  ['Pill links', { glyph: 'rounded', layout: 'brick', N: 10, stretch: 2, stroke: 0.5, sMin: 0.8, sMax: 0.8, mod: 'none', mode: 'relief', profile: 'round', bevel: 0.12, depth: 0.6, colA: '#e9edf2', colB: '#e9edf2', ao: 0.45 }],
  ['Gold vortex', { glyph: 'circle', layout: 'hex', N: 56, sMin: 0, sMax: 0.95, mod: 'ring', modR: 0.25, modW: 0.17, warp: 'swirl', warpAmt: 0.22, colA: '#1b1b1c', colB: '#f0c419' }],
  ['Engraved crosses', { glyph: 'plus', layout: 'square', N: 18, stroke: 0.22, sMin: 0.3, sMax: 0.8, mod: 'radial', modR: 0.5, mode: 'relief', engrave: true, bevel: 0.06, depth: 0.6, colA: '#ecebe7', colB: '#3a352f', ao: 0.1 }],
];
const PAL = [['#f4f2ee', '#1b1b1a'], ['#ffffff', '#1d9be0'], ['#f2e500', '#121212'], ['#1b1b1c', '#f0c419'], ['#f6f6f4', '#0f2a5c'], ['#cbb595', '#cbb595'], ['#e4e4e2', '#e4e4e2'], ['#b9bcc0', '#b9bcc0'], ['#ecebe7', '#3a352f'], ['#d6c3ae', '#7b4a2e']];
const KEY = 'txtur-graphic-lab-v1';
const PKEY = 'txtur-graphic-lab-prep-v1';
const MKEY = 'txtur-graphic-lab-mine-v1'; // saved patterns: [{ id, name, st, thumb, t }]

/* ---------- noise ---------- */
function hash2(i, j, s) { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 982451653)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const gcache = new Map();
function gtab(p, s) { const k = p + '|' + s; let t = gcache.get(k); if (!t) { t = new Float32Array(p * p * 2); for (let j = 0; j < p; j++) for (let i = 0; i < p; i++) { const a = hash2(i, j, s) * TAU; t[(j * p + i) * 2] = Math.cos(a); t[(j * p + i) * 2 + 1] = Math.sin(a); } gcache.set(k, t); } return t; }
function perlin(x, y, p, t) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, i0 = ((ix % p) + p) % p, j0 = ((iy % p) + p) % p, i1 = (i0 + 1) % p, j1 = (j0 + 1) % p;
  const a = (j0 * p + i0) * 2, b = (j0 * p + i1) * 2, c = (j1 * p + i0) * 2, d = (j1 * p + i1) * 2;
  const n00 = t[a] * fx + t[a + 1] * fy, n10 = t[b] * (fx - 1) + t[b + 1] * fy, n01 = t[c] * fx + t[c + 1] * (fy - 1), n11 = t[d] * (fx - 1) + t[d + 1] * (fy - 1);
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10), q0 = n00 + (n10 - n00) * ux, q1 = n01 + (n11 - n01) * ux; return q0 + (q1 - q0) * uy;
}
function fbm(u, v, p, s, oct) { let a = 0, amp = 0.5, f = 1; for (let o = 0; o < oct; o++) { const P = p * f; a += amp * perlin(u * P, v * P, P, gtab(P, s + o)); amp *= 0.5; f *= 2; } return a; }

/* ---------- glyph SDFs (cell units, negative inside) ---------- */
const SEAMS = [[0, 1], [-0.8660254, -0.5], [0.8660254, -0.5]];
function box(x, y, hx, hy) { const dx = Math.abs(x) - hx, dy = Math.abs(y) - hy; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0); }

/**
 * Build the creator inside `host` (an element that covers the workspace).
 * opts.onUse(px, label): receives { data, w, h, channels, maxVal, bits } to load as the texture.
 * opts.getDownloads(): the Claude downloads capability, or null.
 * opts.hosted: true inside the Claude viewer (no plain file downloads).
 * opts.onClose(): called when the creator closes.
 */
export function createCreator(host, opts = {}) {
  let built = false, api = null;
  host.hidden = true;
  const open = () => {
    if (!built) { built = true; api = build(host, opts); }
    host.hidden = false;
    api.shown();
  };
  const close = () => { if (host.hidden) return; host.hidden = true; opts.onClose && opts.onClose(); };
  const isOpen = () => !host.hidden;
  return { open, close, isOpen };
}

function build(hostEl, opts) {
  const root = hostEl.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>${MARKUP}`;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => root.querySelectorAll(s);
  const wrap = $('#wrap');

  let st = { ...DEF };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) st = { ...DEF, ...s }; } catch { /* storage unavailable */ }

  /* ---------- modulation field (0..1) ---------- */
  function modAt(u, v) {
    const m = st.mod; let r = 1;
    if (m === 'linear') {
      const a = st.modAng * DEG, c = Math.cos(a), s = Math.sin(a), n = Math.abs(c) + Math.abs(s);
      if (st.seamless) r = ((1 - Math.abs(2 * fr(u) - 1)) * Math.abs(c) + (1 - Math.abs(2 * fr(v) - 1)) * Math.abs(s)) / n; else r = 0.5 + ((u - 0.5) * c + (v - 0.5) * s) / n;
    } else if (m === 'radial' || m === 'ring' || m === 'spiral') {
      let dx = u - st.modCx, dy = v - st.modCy; if (st.seamless) { dx -= Math.round(dx); dy -= Math.round(dy); } dy *= st.modAsp; const R = Math.hypot(dx, dy);
      if (m === 'radial') r = 1 - R / st.modR; else if (m === 'ring') r = 1 - Math.abs(R - st.modR) / st.modW; else r = 0.5 + 0.5 * Math.cos(Math.round(st.modScale) * Math.atan2(dy, dx) - R * TAU * st.modW * 12);
    } else if (m === 'noise') { r = 0.5 + fbm(u, v, Math.max(1, Math.round(st.modScale)), st.seed + 101, 3) * 1.3; } else if (m === 'waves') { const a = st.modAng * DEG, kx = Math.round(Math.cos(a) * st.modScale), ky = Math.round(Math.sin(a) * st.modScale); r = 0.5 + 0.5 * Math.sin(TAU * (u * kx + v * ky)); }
    if (m === 'none') return st.modInv ? 0 : 1;
    r = Math.pow(clamp(r), st.modGamma); return st.modInv ? 1 - r : r;
  }
  const sz = (u, v) => lerp(st.sMin, st.sMax, modAt(u, v));

  let OE = 0;
  function glyph(g, x, y, s, w) {
    const h = s * 0.5, t = Math.max(s * w * 0.5, 0.002);
    switch (g) {
      case 'circle': return Math.hypot(x, y) - h;
      case 'square': return box(x, y, h, h);
      case 'rounded': { const r = Math.min(h, h * w * 2); return box(x, y, h - r, h - r) - r; }
      case 'diamond': return (Math.abs(x) + Math.abs(y) - h) * R2;
      case 'hex': { const ax = Math.abs(x), ay = Math.abs(y); return Math.max(ax, ax * 0.5 + ay * 0.8660254) - h; }
      case 'plus': return Math.min(box(x, y, h, t), box(x, y, t, h));
      case 'x': { const a = (x + y) * R2, b = (x - y) * R2; return Math.min(box(a, b, h, t), box(a, b, t, h)); }
      case 'star': { const a = (x + y) * R2, b = (x - y) * R2; return Math.min(box(x, y, h, t), box(x, y, t, h), box(a, b, h * 0.75, t), box(a, b, t, h * 0.75)); }
      case 'ring': return Math.abs(Math.hypot(x, y) - (h - t)) - t;
      case 'bar': return box(x, y, h, 0.8);
      case 'tri': { const r = h; let px = Math.abs(x) - r, py = -y + r / S3; if (px + S3 * py > 0) { const q = (px - S3 * py) / 2; py = (-S3 * px - py) / 2; px = q; } px -= clamp(px, -2 * r, 0); return -Math.hypot(px, py) * Math.sign(py); }
      case 'cube': {
        const ax = Math.abs(x), ay = Math.abs(y), hd = Math.max(ax, ax * 0.5 + ay * 0.8660254) - h, L = h / 0.8660254; let ds = 1e9;
        for (const sm of SEAMS) { const p = clamp(x * sm[0] + y * sm[1], 0, L), d = Math.hypot(x - p * sm[0], y - p * sm[1]); if (d < ds) ds = d; }
        const a = Math.atan2(y, x); OE = (a > -5 * Math.PI / 6 && a < -Math.PI / 6) ? 0 : (a >= -Math.PI / 6 && a < Math.PI / 2) ? -x * 0.9 : x * 0.9;
        return Math.max(hd, Math.max(0.006, s * w * 0.25) - ds);
      }
    }
    return 1;
  }

  /* ---------- patterns: return signed distance d ---------- */
  let P = {};
  function prepare() {
    P = {}; const N = Math.max(1, Math.round(st.N)); P.N = N; P.k = N; const ev = (n) => Math.max(2, 2 * Math.round(n / 2));
    if (st.pattern === 'glyph') {
      const cols = Math.max(1, Math.round(N / st.stretch)), rows = st.layout === 'hex' ? ev(cols * 2 / S3) : st.layout === 'brick' ? ev(N) : N;
      Object.assign(P, { cols, rows, k: cols, yk: cols / rows * st.stretch, stag: st.layout !== 'square', alt: st.glyph === 'plusx' });
      const n = cols * rows; P.size = new Float32Array(n); P.c = new Float32Array(n); P.s = new Float32Array(n);
      for (let j = 0; j < rows; j++) {
        const off = (P.stag && (j & 1)) ? 0.5 : 0;
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i, m = modAt(fr((i + 0.5 + off) / cols), (j + 0.5) / rows);
          P.size[k] = lerp(st.sMin, st.sMax, m); const a = (st.rot + st.twist * m + st.jitter * (hash2(i, j, st.seed) * 2 - 1)) * DEG; P.c[k] = Math.cos(a); P.s[k] = Math.sin(a);
        }
      }
    } else if (st.pattern === 'rings') { P.sp = 1 / N; } else if (st.pattern === 'ogee') { P.rows = Math.max(1, Math.round(N * st.stretch)); } else if (st.pattern === 'petals') { P.rows = ev(N * 2 / S3); } else if (st.pattern === 'cells') {
      P.fx = new Float32Array(N * N); P.fy = new Float32Array(N * N); for (let k = 0; k < N * N; k++) { P.fx[k] = 0.5 + (hash2(k, 1, st.seed) - 0.5) * st.jit; P.fy[k] = 0.5 + (hash2(k, 2, st.seed) - 0.5) * st.jit; }
    } else if (st.pattern === 'worms') { P.ns = Math.max(1, Math.round(st.noiseScale)); P.k = P.ns; }
    P.wp = Math.max(1, Math.round(st.warpScale));
  }
  function pGlyph(u, v) {
    const X = u * P.cols, Yr = v * P.rows, j0 = Math.floor(Yr); let best = 1e9, be = 0;
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      const jw = ((j % P.rows) + P.rows) % P.rows, off = (P.stag && (jw & 1)) ? 0.5 : 0, i0 = Math.floor(X - off), y0 = (Yr - j - 0.5) * P.yk;
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        const iw = ((i % P.cols) + P.cols) % P.cols, k = jw * P.cols + iw, c = P.c[k], s = P.s[k]; let x = X - i - 0.5 - off, y = y0;
        if (s !== 0 || c !== 1) { const t = x * c + y * s; y = y * c - x * s; x = t; }
        OE = 0; const d = glyph(P.alt ? (((iw + jw) & 1) ? 'x' : 'plus') : st.glyph, x, y, P.size[k], st.stroke); if (d < best) { best = d; be = OE; }
      }
    }
    OE = be; return best;
  }
  function pRings(u, v) {
    const dx = u - 0.5, dy = v - 0.5, R = Math.hypot(dx, dy), th = Math.atan2(dy, dx), sp = P.sp, i0 = Math.round(R / sp); let best = 1e9;
    for (let i = Math.max(0, i0 - 1); i <= i0 + 1; i++) {
      const cnt = i === 0 ? 1 : Math.max(1, Math.round(TAU * i * st.ringDen)), step = TAU / cnt, off = i * st.ringTwist, k0 = Math.round((th - off) / step);
      for (let k = k0 - 1; k <= k0 + 1; k++) {
        const a = off + k * step, cx = Math.cos(a) * i * sp, cy = Math.sin(a) * i * sp, m = modAt(cx + 0.5, cy + 0.5); let x = (dx - cx) / sp, y = (dy - cy) / sp;
        const an = (st.rot + st.twist * m) * DEG + (st.orient ? a : 0), c = Math.cos(an), s = Math.sin(an), t = x * c + y * s; y = y * c - x * s; x = t;
        const d = glyph(st.glyph === 'plusx' ? ((k & 1) ? 'x' : 'plus') : st.glyph, x, y, lerp(st.sMin, st.sMax, m), st.stroke); if (d < best) best = d;
      }
    }
    OE = 0; return best;
  }
  function pWaves(u, v) { const s = sz(u, v), f = v * P.N + st.waveAmp * Math.sin(TAU * (u * st.waveFreq + v * st.waveDrift)), t = Math.abs(fr(f) - 0.5) * 2; OE = 0; return t - s; }
  function pOgee(u, v) { const s = sz(u, v), X = u * P.N, Y = v * P.rows + st.waveAmp * Math.sin(TAU * X), a = fr(X + Y), b = fr(X - Y), t = Math.min(a, 1 - a, b, 1 - b) * 2; OE = 0; return (1 - s) - t; }
  function pScales(u, v) {
    const s = sz(u, v), R = 0.5 + 0.3 * s, X = u * P.N, y = v * P.N, rows = P.N * 2, jt = Math.ceil((y + R) / 0.5), jb = Math.floor((y - R) / 0.5); let best = 1e9; OE = 0;
    for (let j = jt; j >= jb; j--) {
      const jw = ((j % rows) + rows) % rows, off = (jw & 1) * 0.5, ic = Math.round(X - off); let md = 1e9;
      for (let i = ic - 1; i <= ic + 1; i++) { const d = Math.hypot(X - i - off, y - j * 0.5); if (d < md) md = d; }
      if (md < R) return md - R; if (md - R < best) best = md - R;
    }
    return best;
  }
  function pPetals(u, v) {
    const s = sz(u, v), w = 0.015 + 0.08 * s, X = u * P.N, Yr = v * P.rows, hy = P.N / P.rows, y = Yr * hy, j0 = Math.round(Yr); let best = 1e9;
    for (let j = j0 - 2; j <= j0 + 2; j++) {
      const jw = ((j % P.rows) + P.rows) % P.rows, off = (jw & 1) * 0.5, ic = Math.round(X - off);
      for (let i = ic - 1; i <= ic + 1; i++) { const g = Math.abs(Math.hypot(X - i - off, y - j * hy) - 1); if (g < best) best = g; }
    }
    OE = 0; return best - w;
  }
  function pCells(u, v) {
    const s = sz(u, v), N = P.N, X = u * N, Y = v * N, ix = Math.floor(X), iy = Math.floor(Y); let f1 = 9, f2 = 9;
    for (let j = iy - 1; j <= iy + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) { const k = (((j % N) + N) % N) * N + (((i % N) + N) % N), d = Math.hypot(X - i - P.fx[k], Y - j - P.fy[k]); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
    OE = 0; return (1 - s) * 0.35 + 0.005 - (f2 - f1) * 0.5;
  }
  function pWorms(u, v) { const s = sz(u, v), n = fbm(u, v, P.ns, st.seed, 2), c = fbm(u, v, P.ns, st.seed + 50, 2); OE = 0; return Math.abs(n) - s * 0.07 + Math.max(0, c - 0.05) * 0.6; }
  const PAT = { glyph: pGlyph, rings: pRings, waves: pWaves, ogee: pOgee, scales: pScales, petals: pPetals, cells: pCells, worms: pWorms };
  let WU = 0, WV = 0;
  function doWarp(u, v) {
    const a = st.warpAmt;
    if (st.warp === 'noise') { WU = u + a * fbm(u, v, P.wp, st.seed + 17, 3); WV = v + a * fbm(u, v, P.wp, st.seed + 29, 3); } else if (st.warp === 'wave') { WU = u + a * 0.5 * Math.sin(TAU * v * P.wp); WV = v + a * 0.5 * Math.sin(TAU * u * P.wp); } else {
      let dx = u - st.modCx, dy = v - st.modCy; if (st.seamless) { dx -= Math.round(dx); dy -= Math.round(dy); } const f = Math.max(0, 1 - Math.hypot(dx, dy) / 0.5), g = f * f * (3 - 2 * f);
      if (st.warp === 'bulge') { const k = 1 - a * g; WU = st.modCx + dx * k; WV = st.modCy + dy * k; } else { const an = a * TAU * g, c = Math.cos(an), s = Math.sin(an); WU = st.modCx + dx * c - dy * s; WV = st.modCy + dx * s + dy * c; }
    }
  }

  /* ---------- render ---------- */
  function rows(res, y0, y1, D, E) {
    const fn = PAT[st.pattern], w = st.warp !== 'none';
    for (let y = y0; y < y1; y++) { const v = (y + 0.5) / res; for (let x = 0; x < res; x++) { const u = (x + 0.5) / res; let d; if (w) { doWarp(u, v); d = fn(WU, WV); } else d = fn(u, v); const i = y * res + x; D[i] = d; if (E) E[i] = d < 0 ? OE : 0; } }
  }
  const needE = () => st.pattern === 'glyph' && st.glyph === 'cube';
  async function compute(res, tok, onp) {
    prepare(); const D = new Float32Array(res * res), E = needE() ? new Float32Array(res * res) : null; let y = 0, t0 = performance.now();
    while (y < res) { rows(res, y, y + 1, D, E); y++; if (performance.now() - t0 > 24) { onp && onp(y / res); await new Promise((r) => setTimeout(r, 0)); if (tok.dead) return null; t0 = performance.now(); } }
    return { D, E, res, k: P.k };
  }
  const PROF = { round: (t) => Math.sqrt(1 - (1 - t) * (1 - t)), smooth: (t) => t * t * (3 - 2 * t), linear: (t) => t, cove: (t) => t * t };
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  /** Relief height 0..1 (white = raised), as the Height render shows it. */
  function heightField(r) {
    const { D, E, res } = r, n = res * res, H = new Float32Array(n), bev = Math.max(0.005, st.bevel), eng = st.engrave, pf = PROF[st.profile] || PROF.round;
    for (let i = 0; i < n; i++) { let t = pf(clamp((eng ? D[i] : -D[i]) / bev)); if (E) t += E[i]; H[i] = t; }
    return H;
  }
  function shade(r, kind) {
    const { D, res } = r, H = heightField(r);
    const img = new ImageData(res, res), px = img.data, A = hex(st.colA), B = hex(st.colB), sm = st.seamless, kk = res / r.k * st.depth, mode = kind === 'image' ? st.mode : kind;
    const az = st.az * DEG, el = st.el * DEG, Lx = Math.cos(el) * Math.cos(az), Ly = Math.cos(el) * Math.sin(az), Lz = Math.sin(el);
    let hx = Lx, hy = Ly, hz = Lz + 1; const hl = Math.hypot(hx, hy, hz); hx /= hl; hy /= hl; hz /= hl; const shin = 6 + st.gloss * 90;
    for (let y = 0; y < res; y++) {
      const yu = y > 0 ? y - 1 : (sm ? res - 1 : 0), yd = y < res - 1 ? y + 1 : (sm ? 0 : res - 1);
      for (let x = 0; x < res; x++) {
        const xl = x > 0 ? x - 1 : (sm ? res - 1 : 0), xr = x < res - 1 ? x + 1 : (sm ? 0 : res - 1), i = y * res + x, o = i * 4; let R, G, Bc;
        if (mode === 'height') { R = G = Bc = clamp(H[i]) * 255; } else if (mode === 'tone') { const t = clamp(H[i]); R = lerp(A[0], B[0], t); G = lerp(A[1], B[1], t); Bc = lerp(A[2], B[2], t); } else {
          const gx0 = (D[y * res + xr] - D[y * res + xl]) * 0.5, gy0 = (D[yd * res + x] - D[yu * res + x]) * 0.5, aw = Math.hypot(gx0, gy0) + 1e-6, cov = clamp(0.5 - D[i] / aw);
          R = lerp(A[0], B[0], cov); G = lerp(A[1], B[1], cov); Bc = lerp(A[2], B[2], cov);
          if (mode === 'relief' || mode === 'normal') {
            const gx = (H[y * res + xr] - H[y * res + xl]) * 0.5 * kk, gy = (H[yd * res + x] - H[yu * res + x]) * 0.5 * kk, nl = 1 / Math.sqrt(gx * gx + gy * gy + 1), nx = -gx * nl, ny = -gy * nl, nz = nl;
            if (mode === 'normal') { R = (nx * 0.5 + 0.5) * 255; G = (-ny * 0.5 + 0.5) * 255; Bc = (nz * 0.5 + 0.5) * 255; } else {
              const dif = Math.max(0, nx * Lx + ny * Ly + nz * Lz), lum = (st.amb + (1 - st.amb) * dif / Lz) * (1 - st.ao * (1 - clamp(H[i]))), sp = Math.pow(Math.max(0, nx * hx + ny * hy + nz * hz), shin) * st.gloss * 255;
              R = R * lum + sp; G = G * lum + sp; Bc = Bc * lum + sp;
            }
          }
        }
        px[o] = R; px[o + 1] = G; px[o + 2] = Bc; px[o + 3] = 255;
      }
    }
    return img;
  }

  /* ---------- preview ---------- */
  const vc = $('#vc'), view = $('#view'), tile = document.createElement('canvas'); let ptok = { dead: true }, hiT = 0;
  let MODE = 'gen';
  function drawView() {
    if (MODE === 'prep') return drawPrep();
    const dpr = window.devicePixelRatio || 1, W = Math.round(view.clientWidth * dpr), H = Math.round(view.clientHeight * dpr); if (vc.width !== W || vc.height !== H) { vc.width = W; vc.height = H; }
    const c = vc.getContext('2d'); c.clearRect(0, 0, W, H); if (!tile.width) return; const pad = Math.round(14 * dpr), side = Math.max(10, Math.min(W, H) - pad * 2), x0 = Math.round((W - side) / 2), y0 = Math.round((H - side) / 2);
    c.imageSmoothingQuality = 'high'; if (st.tiled) { const h = side / 2; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) c.drawImage(tile, x0 + i * h, y0 + j * h, h, h); } else c.drawImage(tile, x0, y0, side, side);
  }
  async function run(tok, res) {
    const t0 = performance.now(), pb = $('#pbar'); const r = await compute(res, tok, (p) => { if (res > 300) pb.style.width = (p * 100) + '%'; }); if (!r || tok.dead) return false;
    const img = shade(r, 'image'); tile.width = res; tile.height = res; tile.getContext('2d').putImageData(img, 0, 0); drawView(); pb.style.width = '0';
    $('#stat').textContent = `${res} px preview · ${Math.round(performance.now() - t0)} ms${st.seamless ? ' · seamless' : ''}`; return true;
  }
  function hiRes() { const dpr = window.devicePixelRatio || 1, side = Math.min(view.clientWidth, view.clientHeight) * dpr / (st.tiled ? 2 : 1); return Math.round(clamp(side, 256, 900)); }
  function requestRender() {
    if (MODE === 'prep' || hostEl.hidden) return; ptok.dead = true; clearTimeout(hiT); const tok = ptok = { dead: false };
    run(tok, 192).then((ok) => { if (ok) hiT = setTimeout(() => { if (!tok.dead) run(tok, hiRes()); }, 140); });
  }

  /* ---------- controls ---------- */
  const pat = (...a) => () => a.includes(st.pattern), md = (...a) => () => a.includes(st.mod);
  const STK = ['plus', 'x', 'plusx', 'star', 'ring', 'rounded', 'cube'];
  const C = [
    { sec: 'Pattern', id: 'pattern', t: 'sel', l: 'Pattern', o: [['glyph', 'Glyph grid'], ['rings', 'Radial rings'], ['waves', 'Ribs & waves'], ['ogee', 'Ogee cushions'], ['scales', 'Scales'], ['petals', 'Flower petals'], ['cells', 'Pebble cells'], ['worms', 'Organic worms']] },
    { id: 'glyph', t: 'sel', l: 'Glyph', o: [['circle', 'Dot'], ['plus', 'Plus'], ['x', 'Cross X'], ['plusx', 'Plus / X alternating'], ['star', 'Star'], ['square', 'Square'], ['rounded', 'Rounded / pill'], ['diamond', 'Diamond'], ['hex', 'Hexagon'], ['cube', 'Cube, 3 faces'], ['tri', 'Triangle'], ['ring', 'Ring'], ['bar', 'Line screen']], v: pat('glyph', 'rings') },
    { id: 'layout', t: 'sel', l: 'Layout', o: [['square', 'Square grid'], ['brick', 'Brick offset'], ['hex', 'Hex grid']], v: pat('glyph') },
    { id: 'N', t: 'rng', l: 'Repeats', min: 2, max: 96, step: 1, v: () => st.pattern !== 'worms' },
    { id: 'stretch', t: 'rng', l: 'Cell aspect', min: 0.5, max: 3, step: 0.05, v: pat('glyph', 'ogee') },
    { id: 'stroke', t: 'rng', l: 'Stroke', min: 0.04, max: 0.5, step: 0.01, v: () => ['glyph', 'rings'].includes(st.pattern) && STK.includes(st.glyph) },
    { id: 'waveAmp', t: 'rng', l: 'Wave height', min: 0, max: 1, step: 0.01, v: pat('waves', 'ogee') },
    { id: 'waveFreq', t: 'rng', l: 'Waves across', min: 1, max: 12, step: 1, v: pat('waves') },
    { id: 'waveDrift', t: 'rng', l: 'Wave drift', min: 0, max: 6, step: 1, v: pat('waves') },
    { id: 'ringDen', t: 'rng', l: 'Dots per ring', min: 0.4, max: 2, step: 0.05, v: pat('rings') },
    { id: 'ringTwist', t: 'rng', l: 'Spiral twist', min: -0.6, max: 0.6, step: 0.01, v: pat('rings') },
    { id: 'orient', t: 'chk', l: 'Glyphs face the centre', v: pat('rings') },
    { id: 'jit', t: 'rng', l: 'Irregularity', min: 0, max: 1, step: 0.01, v: pat('cells') },
    { id: 'noiseScale', t: 'rng', l: 'Noise scale', min: 1, max: 16, step: 1, v: pat('worms') },
    { id: 'seed', t: 'rng', l: 'Seed', min: 1, max: 999, step: 1 },
    { sec: 'Size and rotation', id: 'sMin', t: 'rng', l: 'Size low', min: 0, max: 1.6, step: 0.01 },
    { id: 'sMax', t: 'rng', l: 'Size high', min: 0, max: 1.6, step: 0.01 },
    { id: 'rot', t: 'rng', l: 'Rotation', min: -180, max: 180, step: 1, u: '°', v: pat('glyph', 'rings') },
    { id: 'twist', t: 'rng', l: 'Turn by field', min: -180, max: 180, step: 1, u: '°', v: pat('glyph', 'rings') },
    { id: 'jitter', t: 'rng', l: 'Random turn', min: 0, max: 180, step: 1, u: '°', v: pat('glyph') },
    { sec: 'Modulation field', id: 'mod', t: 'sel', l: 'Field', o: [['none', 'None, uniform'], ['linear', 'Linear gradient'], ['radial', 'Radial'], ['ring', 'Ring'], ['spiral', 'Spiral'], ['noise', 'Noise'], ['waves', 'Sine waves']] },
    { id: 'modAng', t: 'rng', l: 'Angle', min: 0, max: 360, step: 1, u: '°', v: md('linear', 'waves') },
    { id: 'modCx', t: 'rng', l: 'Focus X', min: 0, max: 1, step: 0.01, v: () => ['radial', 'ring', 'spiral'].includes(st.mod) || ['bulge', 'swirl'].includes(st.warp) },
    { id: 'modCy', t: 'rng', l: 'Focus Y', min: 0, max: 1, step: 0.01, v: () => ['radial', 'ring', 'spiral'].includes(st.mod) || ['bulge', 'swirl'].includes(st.warp) },
    { id: 'modAsp', t: 'rng', l: 'Ellipse', min: 0.25, max: 4, step: 0.05, v: md('radial', 'ring', 'spiral') },
    { id: 'modR', t: 'rng', l: 'Radius', min: 0.05, max: 1, step: 0.01, v: md('radial', 'ring') },
    { id: 'modW', t: 'rng', l: 'Band width', min: 0.02, max: 0.6, step: 0.01, v: md('ring', 'spiral') },
    { id: 'modScale', t: 'rng', l: 'Frequency', min: 1, max: 12, step: 1, v: md('noise', 'waves', 'spiral') },
    { id: 'modGamma', t: 'rng', l: 'Contrast curve', min: 0.25, max: 4, step: 0.05, v: () => st.mod !== 'none' },
    { id: 'modInv', t: 'chk', l: 'Invert field' },
    { sec: 'Warp', id: 'warp', t: 'sel', l: 'Warp', o: [['none', 'None'], ['noise', 'Noise'], ['wave', 'Wave'], ['bulge', 'Bulge / pinch'], ['swirl', 'Swirl']] },
    { id: 'warpAmt', t: 'rng', l: 'Amount', min: -1, max: 1, step: 0.01, v: () => st.warp !== 'none' },
    { id: 'warpScale', t: 'rng', l: 'Warp scale', min: 1, max: 10, step: 1, v: () => ['noise', 'wave'].includes(st.warp) },
    { sec: 'Surface', id: 'mode', t: 'seg', l: 'Render', o: [['ink', 'Ink'], ['tone', 'Tone'], ['relief', 'Relief'], ['height', 'Height']] },
    { id: 'profile', t: 'sel', l: 'Edge profile', o: [['round', 'Rounded'], ['smooth', 'S-curve'], ['linear', 'Chamfer'], ['cove', 'Cove']] },
    { id: 'bevel', t: 'rng', l: 'Bevel width', min: 0.01, max: 1, step: 0.01 },
    { id: 'engrave', t: 'chk', l: 'Engrave: pattern sits below the surface' },
    { id: 'depth', t: 'rng', l: 'Depth', min: 0, max: 3, step: 0.01, v: () => st.mode === 'relief' },
    { id: 'az', t: 'rng', l: 'Light angle', min: 0, max: 360, step: 1, u: '°', v: () => st.mode === 'relief' },
    { id: 'el', t: 'rng', l: 'Light height', min: 5, max: 85, step: 1, u: '°', v: () => st.mode === 'relief' },
    { id: 'amb', t: 'rng', l: 'Ambient', min: 0, max: 0.9, step: 0.01, v: () => st.mode === 'relief' },
    { id: 'gloss', t: 'rng', l: 'Gloss', min: 0, max: 1, step: 0.01, v: () => st.mode === 'relief' },
    { id: 'ao', t: 'rng', l: 'Cavity shade', min: 0, max: 1, step: 0.01, v: () => st.mode === 'relief' },
    { sec: 'Colour', id: 'colA', t: 'col', l: 'Background' },
    { id: 'colB', t: 'col', l: 'Pattern' },
    { sec: 'Output', id: 'seamless', t: 'chk', l: 'Seamless tile (wraps at the edges)' },
    { id: 'out', t: 'sel', l: 'Export size', o: [['512', '512 × 512'], ['1024', '1024 × 1024'], ['2048', '2048 × 2048'], ['4096', '4096 × 4096']] },
  ];
  const EXTRA = {
    Surface: '<p class="hint">Edge profile, bevel width and Engrave shape the height that Use on model sends, in every render mode. Switch to Height to see it.</p>',
    Colour: `<div class="btns"><button class="btn" id="swap">Swap colours</button></div><div class="pal" id="pal">${PAL.map((p, i) => `<button data-p="${i}" title="${p[0]} / ${p[1]}" aria-label="Palette ${i + 1}" style="background:linear-gradient(135deg,${p[0]} 50%,${p[1]} 50%)"></button>`).join('')}</div><p class="hint">Colours only change the preview and exported images, not the height on the model.</p>`,
    Output: `<p class="hint" id="hint"></p><div class="btns" style="margin-top:6px"><button class="btn" id="e-image">Export image</button><button class="btn" id="e-height">Height map</button><button class="btn" id="e-normal">Normal map</button></div>
 <progress id="prog" max="1" value="0" hidden></progress><p class="hint">Exports are square PNGs. Normal maps use the OpenGL convention (green up).</p>
 <div class="btns" style="margin-top:6px"><button class="btn" id="copy">Copy settings</button></div>
 <details style="border:0"><summary style="font-weight:500;font-size:13px">Load settings</summary><textarea id="ld" aria-label="Settings JSON"></textarea><div class="btns" style="margin-top:6px"><button class="btn" id="ldgo">Apply settings</button></div></details>`,
  };
  const fmt = (c, v) => (c.step >= 1 ? Math.round(v) : (+v).toFixed(2)) + (c.u || '');
  function row(c) {
    const id = 'c-' + c.id;
    if (c.t === 'rng') return `<div class="ctl" data-id="${c.id}"><label for="${id}">${c.l}</label><input type="range" id="${id}" min="${c.min}" max="${c.max}" step="${c.step}"><output id="o-${c.id}" for="${id}"></output></div>`;
    if (c.t === 'sel') return `<div class="ctl wide" data-id="${c.id}"><label for="${id}">${c.l}</label><select id="${id}">${c.o.map((o) => `<option value="${o[0]}">${o[1]}</option>`).join('')}</select></div>`;
    if (c.t === 'chk') return `<label class="chk ctl" data-id="${c.id}"><input type="checkbox" id="${id}">${c.l}</label>`;
    if (c.t === 'seg') return `<div class="ctl wide" data-id="${c.id}"><span class="lab">${c.l}</span><div class="seg" id="${id}">${c.o.map((o) => `<button type="button" data-v="${o[0]}">${o[1]}</button>`).join('')}</div></div>`;
    return `<div class="ctl" data-id="${c.id}"><label for="${id}">${c.l}</label><input type="color" id="${id}"><output id="o-${c.id}"></output></div>`;
  }
  let html = '', cur = null;
  for (const c of C) { if (c.sec) { if (cur) html += (EXTRA[cur] || '') + '</div></details>'; cur = c.sec; html += `<details open><summary>${c.sec}</summary><div class="sec">`; } html += row(c); }
  html += (EXTRA[cur] || '') + '</div></details>'; $('#ctls').innerHTML = html;
  const CM = Object.fromEntries(C.map((c) => [c.id, c]));
  function setOut(c) { const el = $('#c-' + c.id); if (c.t === 'rng') { $('#o-' + c.id).textContent = fmt(c, st[c.id]); el.style.setProperty('--p', ((st[c.id] - c.min) / (c.max - c.min) * 100) + '%'); } if (c.t === 'col') $('#o-' + c.id).textContent = st[c.id]; }
  function vis() {
    for (const c of C) { const r = root.querySelector(`[data-id="${c.id}"]`); if (r) r.hidden = c.v ? !c.v() : false; }
    const h = []; if (st.seamless && st.pattern === 'rings') h.push('Radial rings are centred, so they will not wrap cleanly. Turn off Seamless or use a glyph grid with a radial field.');
    if (st.seamless && st.mod === 'linear') h.push('With Seamless on, the linear gradient mirrors so it can wrap.');
    if (st.seamless && ['bulge', 'swirl'].includes(st.warp)) h.push('Bulge and swirl wrap only when they stay inside the tile.');
    if (!st.seamless) h.push('Seamless is off: the texture will show seams where it repeats on the model.');
    $('#hint').textContent = h.join(' ');
  }
  function syncUI() {
    for (const c of C) {
      const el = $('#c-' + c.id); if (!el) continue;
      if (c.t === 'chk') el.checked = !!st[c.id]; else if (c.t === 'seg') el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === st[c.id])); else el.value = st[c.id]; setOut(c);
    }
    $$('#viewseg button').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.v === '1') === !!st.tiled)); $('#useRes').value = st.useRes; vis();
  }

  /* ---------- history ---------- */
  const hist = [JSON.stringify(st)]; let hT = 0;
  function save() { const j = JSON.stringify(st); if (j !== hist[hist.length - 1]) { hist.push(j); if (hist.length > 100) hist.shift(); } try { localStorage.setItem(KEY, j); } catch { /* storage unavailable */ } }
  function commit() { clearTimeout(hT); hT = setTimeout(save, 350); }
  function changed() { vis(); requestRender(); commit(); }
  function undo() { clearTimeout(hT); save(); if (hist.length < 2) { toast('Nothing to undo'); return; } hist.pop(); st = { ...DEF, ...JSON.parse(hist[hist.length - 1]) }; try { localStorage.setItem(KEY, hist[hist.length - 1]); } catch { /* storage unavailable */ } syncUI(); requestRender(); }
  function apply(s) { st = s; syncUI(); changed(); }

  /* ---------- events ---------- */
  const rack = $('#ctls');
  rack.addEventListener('input', (e) => { const id = e.target.id.slice(2), c = CM[id]; if (!c || !e.target.id.startsWith('c-')) return; st[id] = c.t === 'chk' ? e.target.checked : c.t === 'rng' ? +e.target.value : e.target.value; setOut(c); changed(); });
  rack.addEventListener('change', (e) => { const id = e.target.id.slice(2), c = CM[id]; if (c && (c.t === 'sel' || c.t === 'chk')) { st[id] = c.t === 'chk' ? e.target.checked : e.target.value; changed(); } });
  rack.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.closest('#c-mode')) { st.mode = b.dataset.v; syncUI(); changed(); } else if (b.dataset.p) { const p = PAL[+b.dataset.p]; st.colA = p[0]; st.colB = p[1]; syncUI(); changed(); } else if (b.id === 'swap') { [st.colA, st.colB] = [st.colB, st.colA]; syncUI(); changed(); } else if (b.id.startsWith('e-')) doExport(b.id.slice(2));
    else if (b.id === 'copy') { const j = JSON.stringify(st, null, 1); navigator.clipboard.writeText(j).then(() => toast('Settings copied'), () => { $('#ld').value = j; $('#ld').closest('details').open = true; toast('Copy blocked here: settings are in the Load box'); }); } else if (b.id === 'ldgo') {
      try { const s = JSON.parse($('#ld').value); if (typeof s !== 'object' || !s) throw 0; const n = { ...DEF }; for (const k in DEF) if (k in s && typeof s[k] === typeof DEF[k]) n[k] = s[k]; apply(n); toast('Settings applied'); } catch { toast('That text is not valid settings JSON'); }
    }
  });
  $('#useRes').addEventListener('change', (e) => { st.useRes = e.target.value; commit(); });
  $('#viewseg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.tiled = b.dataset.v === '1'; syncUI(); drawView(); requestRender(); commit(); });
  $('#undo').onclick = () => (MODE === 'prep' ? toast('Undo works on the generator') : undo());
  $('#exp').onclick = () => (MODE === 'prep' ? exportPrep() : doExport('image'));
  $('#use').onclick = () => (MODE === 'prep' ? usePrep() : useGenerated());
  $('#close').onclick = () => opts.close && opts.close();
  $('#ovx').onclick = () => { $('#ov').hidden = true; URL.revokeObjectURL($('#ovimg').src); };
  document.addEventListener('keydown', (e) => {
    if (hostEl.hidden) return;
    const inField = /INPUT|TEXTAREA|SELECT/.test((e.composedPath()[0] || e.target).tagName || '');
    if (e.key === 'Escape' && !inField) { if (!$('#ov').hidden) $('#ov').hidden = true; else if (opts.close) opts.close(); return; }
    if (MODE === 'gen' && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveMine(); return; }
    if (MODE === 'gen' && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/TEXTAREA/.test((e.composedPath()[0] || e.target).tagName || '')) { e.preventDefault(); undo(); }
  });
  $('#rand').onclick = () => {
    const r = Math.random, pick = (a) => a[Math.floor(r() * a.length)], p = pick(['glyph', 'glyph', 'glyph', 'rings', 'waves', 'ogee', 'scales', 'petals', 'cells', 'worms']), pal = pick(PAL), rel = r() < 0.5;
    apply({
      ...st, pattern: p, glyph: pick(['circle', 'circle', 'plus', 'x', 'plusx', 'star', 'square', 'rounded', 'diamond', 'hex', 'ring', 'tri', 'bar']), layout: pick(['square', 'brick', 'hex']), N: Math.round(5 + r() * 36), stretch: pick([1, 1, 1, 1.5, 2]), stroke: +(0.12 + r() * 0.25).toFixed(2),
      sMin: +(r() * 0.4).toFixed(2), sMax: +(0.7 + r() * 0.5).toFixed(2), rot: pick([0, 0, 45, Math.round(r() * 90)]), twist: pick([0, 0, Math.round(r() * 180 - 90)]), jitter: 0,
      mod: pick(['none', 'linear', 'radial', 'ring', 'spiral', 'noise', 'waves']), modInv: r() < 0.3, modR: +(0.3 + r() * 0.5).toFixed(2), modW: +(0.08 + r() * 0.2).toFixed(2), modScale: Math.round(2 + r() * 5), modAsp: pick([1, 1, 1.6, 0.6]),
      warp: pick(['none', 'none', 'noise', 'wave', 'bulge', 'swirl']), warpAmt: +(r() * 0.3).toFixed(2), waveAmp: +(r() * 0.5).toFixed(2), waveDrift: pick([0, 0, 1, 2]), ringTwist: +(r() * 0.3 - 0.15).toFixed(2),
      mode: rel ? 'relief' : pick(['ink', 'ink', 'tone']), engrave: r() < 0.3, bevel: +(0.05 + r() * 0.5).toFixed(2), seed: 1 + Math.floor(r() * 998), colA: pal[0], colB: pal[1], seamless: p !== 'rings',
    });
  };

  /* ---------- presets ---------- */
  const pr = $('#presets'); pr.innerHTML = PRESETS.map((p, i) => `<button data-i="${i}"><canvas width="72" height="72"></canvas>${p[0]}</button>`).join('');
  pr.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; apply({ ...DEF, ...PRESETS[+b.dataset.i][1], out: st.out, tiled: st.tiled, useRes: st.useRes }); });
  function thumbs() {
    const keep = st, keepP = P;
    pr.querySelectorAll('canvas').forEach((cv, i) => { st = { ...DEF, ...PRESETS[i][1] }; prepare(); const res = 72, D = new Float32Array(res * res), E = needE() ? new Float32Array(res * res) : null; rows(res, 0, res, D, E); cv.getContext('2d').putImageData(shade({ D, E, res, k: P.k }, 'image'), 0, 0); });
    st = keep; P = keepP;
  }

  /* ---------- my patterns ---------- */
  // Generator settings the user saved, with a small rendered thumbnail.
  // They are kept in this browser (localStorage); Copy settings / Load
  // settings still move a single pattern between browsers.
  const ml = $('#mlist');
  const loadMine = () => { try { const a = JSON.parse(localStorage.getItem(MKEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  const storeMine = (a) => { try { localStorage.setItem(MKEY, JSON.stringify(a)); return true; } catch { toast('Could not save: browser storage is full or unavailable'); return false; } };
  let mine = loadMine();
  function thumbOf(s) {
    const keep = st, keepP = P;
    st = { ...DEF, ...s }; prepare();
    const res = 72, D = new Float32Array(res * res), E = needE() ? new Float32Array(res * res) : null; rows(res, 0, res, D, E);
    const c = document.createElement('canvas'); c.width = c.height = res;
    c.getContext('2d').putImageData(shade({ D, E, res, k: P.k }, 'image'), 0, 0);
    st = keep; P = keepP;
    return c.toDataURL('image/png');
  }
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  function drawMine(cur) {
    if (!mine.length) { ml.innerHTML = '<p class="mempty">Patterns you save appear here. Click one to bring it back.</p>'; return; }
    ml.innerHTML = mine.map((m) => `<button data-id="${m.id}" class="${m.id === cur ? 'cur' : ''}" title="${esc(m.name)}: click to use, double-click the name to rename"><img src="${m.thumb}" alt=""><span class="mn">${esc(m.name)}</span><i class="mx" data-del="${m.id}" title="Delete">✕</i></button>`).join('');
  }
  function saveMine() {
    clearTimeout(hT); save();
    let name = $('#mname').value.trim();
    if (!name) { let i = mine.length + 1; name = `Pattern ${i}`; while (mine.some((m) => m.name === name)) name = `Pattern ${++i}`; }
    const keepSt = { ...st };
    const rec = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, st: keepSt, thumb: thumbOf(keepSt), t: Date.now() };
    const i = mine.findIndex((m) => m.name === name);
    const next = i >= 0 ? mine.map((m, j) => (j === i ? { ...rec, id: m.id } : m)) : [rec, ...mine];
    if (!storeMine(next)) return;
    mine = next; $('#mname').value = '';
    drawMine(i >= 0 ? mine[i].id : rec.id);
    toast(i >= 0 ? `Updated "${name}"` : `Saved "${name}"`);
  }
  $('#msave').onclick = saveMine;
  drawMine();
  $('#mname').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveMine(); e.stopPropagation(); });
  ml.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      if (!del.classList.contains('arm')) { del.classList.add('arm'); del.textContent = 'Delete?'; setTimeout(() => { if (del.isConnected) { del.classList.remove('arm'); del.textContent = '✕'; } }, 3000); return; }
      const m = mine.find((x) => x.id === del.dataset.del); const next = mine.filter((x) => x.id !== del.dataset.del);
      if (storeMine(next)) { mine = next; drawMine(); toast(`Deleted "${m ? m.name : 'pattern'}"`); }
      return;
    }
    if (e.target.closest('input')) return;
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const m = mine.find((x) => x.id === b.dataset.id); if (!m) return;
    apply({ ...DEF, ...m.st, out: st.out, tiled: st.tiled, useRes: st.useRes });
    drawMine(m.id); toast(`Using "${m.name}"`);
  });
  ml.addEventListener('dblclick', (e) => {
    const sp = e.target.closest('.mn'); if (!sp) return;
    const b = sp.closest('button[data-id]'); const m = mine.find((x) => x.id === b.dataset.id); if (!m) return;
    const inp = document.createElement('input'); inp.value = m.name; inp.maxLength = 60; sp.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = (ok) => { if (done) return; done = true; const v = inp.value.trim(); if (ok && v) { m.name = v; storeMine(mine); } drawMine(m.id); };
    inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') fin(true); if (ev.key === 'Escape') fin(false); });
    inp.addEventListener('blur', () => fin(true));
  });

  /* ---------- use on model ---------- */
  let busy = false;
  async function useGenerated() {
    if (busy) return; busy = true; ptok.dead = true; clearTimeout(hiT);
    const res = +st.useRes, fs = $('#fs'), pg = $('#prog'); fs.disabled = true; pg.hidden = false; pg.value = 0; $('#stat').textContent = `Rendering ${res} px height map…`;
    try {
      const r = await compute(res, { dead: false }, (p) => { pg.value = p; $('#pbar').style.width = (p * 100) + '%'; });
      const H = heightField(r), data = new Uint16Array(H.length);
      for (let i = 0; i < H.length; i++) data[i] = Math.round(clamp(H[i]) * 65535);
      const name = PATTERN_NAMES[st.pattern] + (st.pattern === 'glyph' ? ' ' + st.glyph : '');
      opts.onUse({ data, w: res, h: res, channels: 1, maxVal: 65535, bits: 16, ppi: null, seamless: st.seamless }, `Creator: ${name}`);
    } catch (err) { toast('Could not make the height map: ' + ((err && err.message) || 'try a smaller size')); } finally { busy = false; fs.disabled = false; pg.hidden = true; $('#pbar').style.width = '0'; requestRender(); }
  }
  function usePrep() {
    if (!PS.img) { toast('Load an image first'); return; }
    const n = Math.min(+PS.out, +st.useRes || 4096), c = prepCanvas(n), d = c.getContext('2d').getImageData(0, 0, n, n).data;
    opts.onUse({ data: d, w: n, h: n, channels: 4, maxVal: 255, bits: 8, ppi: null, seamless: PS.blend > 0 }, `Creator: ${PS.name}`);
  }
  const PATTERN_NAMES = { glyph: 'glyph grid', rings: 'radial rings', waves: 'ribs', ogee: 'ogee', scales: 'scales', petals: 'petals', cells: 'pebble cells', worms: 'worms' };

  /* ---------- export ---------- */
  async function doExport(kind) {
    if (busy) return; busy = true; ptok.dead = true; clearTimeout(hiT); const fs = $('#fs'), pg = $('#prog'), res = +st.out; fs.disabled = true; pg.hidden = false; pg.value = 0; $('#stat').textContent = `Rendering ${res} px ${kind}…`;
    try {
      const r = await compute(res, { dead: false }, (p) => { pg.value = p * 0.9; $('#pbar').style.width = (p * 100) + '%'; }); $('#stat').textContent = 'Shading…'; await new Promise((f) => setTimeout(f, 30));
      const img = shade(r, kind), cv = document.createElement('canvas'); cv.width = cv.height = res; cv.getContext('2d').putImageData(img, 0, 0); pg.value = 0.97;
      const blob = await new Promise((f) => cv.toBlob(f, 'image/png')), name = `txtur_${st.pattern}_${kind === 'image' ? st.mode : kind}_${res}${st.seamless ? '_tile' : ''}.png`;
      await saveBlob(blob, name);
    } catch (err) { toast('Export failed: ' + ((err && err.message) || 'out of memory? try a smaller size')); } finally { busy = false; fs.disabled = false; pg.hidden = true; $('#pbar').style.width = '0'; requestRender(); }
  }
  async function saveBlob(blob, name) {
    const DL = opts.getDownloads ? opts.getDownloads() : null;
    if (DL) {
      try { await DL.save({ filename: name, data: blob }); toast('Saved ' + name); } catch (err) { if (err && err.code === 'declined') toast('Save cancelled'); else if (err && err.code === 'rate_limited') toast('A save is already waiting for you'); else showImg(blob, name); }
      return;
    }
    if (opts.hosted) { showImg(blob, name); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Saved ' + name);
  }
  function showImg(blob, name) { $('#ovimg').src = URL.createObjectURL(blob); $('#ovt').textContent = name; $('#ov').hidden = false; }
  let tT = 0; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => t.classList.remove('on'), 2200); }

  /* ---------- image prep ---------- */
  const PS = { img: null, name: 'image', W: 0, H: 0, sel: { x: 0, y: 0, w: 0, h: 0 }, sq: true, tol: 24, ins: 2, fit: 'cover', blend: 0.15, bg: '#ffffff', out: '2048', tiled: false };
  try { Object.assign(PS, JSON.parse(localStorage.getItem(PKEY) || '{}'), { img: null, W: 0, H: 0, sel: { x: 0, y: 0, w: 0, h: 0 } }); } catch { /* storage unavailable */ }
  const savePS = () => { try { const { sq, tol, ins, fit, blend, bg, out, tiled } = PS; localStorage.setItem(PKEY, JSON.stringify({ sq, tol, ins, fit, blend, bg, out, tiled })); } catch { /* storage unavailable */ } };
  let PV = { k: 1, ox: 0, oy: 0 }, drag = null, pT = 0;
  function setMode(m) {
    MODE = m; wrap.classList.toggle('prep', m === 'prep'); $('#fs').hidden = m === 'prep'; $('#prep').hidden = m !== 'prep';
    $$('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m));
    $('#exp').textContent = m === 'prep' ? 'Export prepared PNG' : 'Export PNG'; $('#pempty').hidden = !(m === 'prep' && !PS.img);
    $('#useHint').textContent = m === 'prep'
      ? 'Use on model sends the prepared square (its brightness is the height) to the Texture panel, at the smaller of Export size and this size.'
      : 'Use on model sends the height of the pattern (white = raised) as a 16-bit height map to the Texture panel, so it is displaced on the selected surfaces right away.';
    if (m === 'prep') { $('#stat').textContent = 'Prep image: choose the area, then use it or export'; ptok.dead = true; clearTimeout(hiT); $('#pbar').style.width = '0'; syncPrep(); } else requestRender(); drawView();
  }
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); });
  function syncPrep() {
    $('#psq').checked = PS.sq; $('#ptol').value = PS.tol; $('#o-ptol').textContent = PS.tol; $('#ptol').style.setProperty('--p', PS.tol / 80 * 100 + '%');
    $('#pins').value = PS.ins; $('#o-pins').textContent = PS.ins + ' px'; $('#pins').style.setProperty('--p', PS.ins / 40 * 100 + '%'); $('#pfit').value = PS.fit; $('#pblend').value = PS.blend; $('#o-pblend').textContent = PS.blend ? Math.round(PS.blend * 100) + '%' : 'Off'; $('#pblend').style.setProperty('--p', PS.blend / 0.45 * 100 + '%');
    $('#pbg').value = PS.bg; $('#o-pbg').textContent = PS.bg; $('#pout').value = PS.out;
    $$('#ptile button').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.v === '1') === PS.tiled));
    const r = PS.sel; $('#psel').textContent = PS.img ? `Using ${Math.round(r.w)} × ${Math.round(r.h)} px at ${Math.round(r.x)}, ${Math.round(r.y)} of a ${PS.W} × ${PS.H} px image.` + (Math.abs(r.w - r.h) > 1 && PS.fit === 'cover' ? ' Crop to fill keeps the centred square of this area.' : '') : 'No image loaded.';
    schedPrev();
  }
  function sqIn(x, y, w, h) { const m = Math.min(w, h); return { x: x + (w - m) / 2, y: y + (h - m) / 2, w: m, h: m }; }
  function selAll() { PS.sel = PS.sq ? sqIn(0, 0, PS.W, PS.H) : { x: 0, y: 0, w: PS.W, h: PS.H }; }
  function autoTrim(quiet) {
    if (!PS.img) return; const sc = Math.min(1, 1024 / Math.max(PS.W, PS.H)), w = Math.max(1, Math.round(PS.W * sc)), h = Math.max(1, Math.round(PS.H * sc)), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(PS.img, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data;
    const cs = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4]; let R = 0, G = 0, B = 0, A = 0; for (const i of cs) { R += d[i]; G += d[i + 1]; B += d[i + 2]; A += d[i + 3]; } R /= 4; G /= 4; B /= 4; A /= 4;
    const tr = A < 128, tol = PS.tol; let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      const i = (y * w + xx) * 4, a = d[i + 3]; const on = tr ? a > 24 : (a > 24 && (Math.abs(d[i] - R) + Math.abs(d[i + 1] - G) + Math.abs(d[i + 2] - B)) / 3 > tol);
      if (on) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) { if (!quiet) toast('No border found to trim'); selAll(); return; }
    const ins = Math.ceil(PS.ins * sc) + 1; x0 = Math.min(x0 + ins, x1); y0 = Math.min(y0 + ins, y1); x1 = Math.max(x1 - ins, x0); y1 = Math.max(y1 - ins, y0);
    const X = x0 / sc, Y = y0 / sc, W = (x1 + 1) / sc - X, H = (y1 + 1) / sc - Y; PS.sel = PS.sq ? sqIn(X, Y, W, H) : { x: X, y: Y, w: W, h: H };
    if (!quiet) toast(x0 <= ins && y0 <= ins && x1 >= w - 1 - ins && y1 >= h - 1 - ins ? 'No border found: the whole image is in use' : 'Trimmed to the image content');
  }
  function loadFile(f) {
    if (!f || !/^image\//.test(f.type)) { toast('That file is not an image'); return; } const u = URL.createObjectURL(f), im = new Image();
    im.onload = () => {
      PS.img = im; PS.W = im.naturalWidth; PS.H = im.naturalHeight; PS.name = (f.name || 'image').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40) || 'image';
      $('#pinfo').textContent = `${f.name} · ${PS.W} × ${PS.H} px`; autoTrim(true); if (MODE !== 'prep') setMode('prep'); else { $('#pempty').hidden = true; drawPrep(); syncPrep(); }
    };
    im.onerror = () => toast('Could not read that image'); im.src = u;
  }
  $('#pfile').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
  // Keep drops inside the creator away from the model workspace's drop handler.
  view.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); view.classList.add('drop'); });
  view.addEventListener('dragleave', () => view.classList.remove('drop'));
  view.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); view.classList.remove('drop'); loadFile(e.dataTransfer.files[0]); });
  function drawPrep() {
    const dpr = window.devicePixelRatio || 1, W = Math.round(view.clientWidth * dpr), H = Math.round(view.clientHeight * dpr); if (vc.width !== W || vc.height !== H) { vc.width = W; vc.height = H; }
    const c = vc.getContext('2d'); c.clearRect(0, 0, W, H); if (!PS.img) return; const pad = 16 * dpr, k = Math.min((W - 2 * pad) / PS.W, (H - 2 * pad) / PS.H), ox = (W - PS.W * k) / 2, oy = (H - PS.H * k) / 2; PV = { k, ox, oy, dpr };
    const ck = 8 * dpr; c.fillStyle = '#bbb'; c.fillRect(ox, oy, PS.W * k, PS.H * k); c.fillStyle = '#e6e6e6'; for (let y = 0; y < PS.H * k; y += ck) for (let x = (Math.floor(y / ck) % 2) * ck; x < PS.W * k; x += ck * 2) c.fillRect(ox + x, oy + y, Math.min(ck, PS.W * k - x), Math.min(ck, PS.H * k - y));
    c.imageSmoothingQuality = 'high'; c.drawImage(PS.img, ox, oy, PS.W * k, PS.H * k);
    const r = PS.sel, rx = ox + r.x * k, ry = oy + r.y * k, rw = r.w * k, rh = r.h * k; c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.rect(ox, oy, PS.W * k, PS.H * k); c.rect(rx, ry, rw, rh); c.fill('evenodd');
    c.strokeStyle = '#3d8bfd'; c.lineWidth = 2 * dpr; c.strokeRect(rx, ry, rw, rh); const hs = 10 * dpr; c.fillStyle = '#fff';
    for (const [hx, hy] of [[rx, ry], [rx + rw, ry], [rx, ry + rh], [rx + rw, ry + rh]]) { c.fillRect(hx - hs / 2, hy - hs / 2, hs, hs); c.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs); }
  }
  function toImg(e) { const b = vc.getBoundingClientRect(), d = PV.dpr || 1; return { x: clamp(((e.clientX - b.left) * d - PV.ox) / PV.k, 0, PS.W), y: clamp(((e.clientY - b.top) * d - PV.oy) / PV.k, 0, PS.H), vx: (e.clientX - b.left) * d, vy: (e.clientY - b.top) * d }; }
  vc.addEventListener('pointerdown', (e) => {
    if (MODE !== 'prep' || !PS.img) return; e.preventDefault(); const p = toImg(e), r = PS.sel, k = PV.k, hit = 16 * (PV.dpr || 1);
    const cn = [[r.x, r.y, r.x + r.w, r.y + r.h], [r.x + r.w, r.y, r.x, r.y + r.h], [r.x, r.y + r.h, r.x + r.w, r.y], [r.x + r.w, r.y + r.h, r.x, r.y]];
    const h = cn.find((q) => Math.hypot(PV.ox + q[0] * k - p.vx, PV.oy + q[1] * k - p.vy) < hit);
    if (h) drag = { t: 'size', ax: h[2], ay: h[3] }; else if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) drag = { t: 'move', dx: p.x - r.x, dy: p.y - r.y }; else drag = { t: 'size', ax: p.x, ay: p.y };
    vc.setPointerCapture(e.pointerId);
  });
  vc.addEventListener('pointermove', (e) => {
    if (!drag) return; const p = toImg(e), r = PS.sel;
    if (drag.t === 'move') { r.x = clamp(p.x - drag.dx, 0, PS.W - r.w); r.y = clamp(p.y - drag.dy, 0, PS.H - r.h); } else {
      const ax = drag.ax, ay = drag.ay; let w = Math.abs(p.x - ax), h = Math.abs(p.y - ay); if (PS.sq) { const m = Math.min(Math.max(w, h), p.x < ax ? ax : PS.W - ax, p.y < ay ? ay : PS.H - ay); w = h = m; }
      w = Math.max(w, 4); h = Math.max(h, 4); PS.sel = { x: clamp(p.x < ax ? ax - w : ax, 0, PS.W - w), y: clamp(p.y < ay ? ay - h : ay, 0, PS.H - h), w, h };
    }
    drawPrep(); syncPrep();
  });
  const endDrag = () => { drag = null; }; vc.addEventListener('pointerup', endDrag); vc.addEventListener('pointercancel', endDrag);
  function seamBlend(ctx, n, b) {
    const d = ctx.getImageData(0, 0, n, n), s = d.data, o = new Uint8ClampedArray(s.length), h = n >> 1, bw = Math.max(1, b * n), wx = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = clamp(Math.min(i + 0.5, n - i - 0.5) / bw); wx[i] = t * t * (3 - 2 * t); }
    for (let y = 0; y < n; y++) { const ys = (y + h) % n; for (let x = 0; x < n; x++) { const a = Math.min(wx[x], wx[y]), i = (y * n + x) * 4, j = (ys * n + (x + h) % n) * 4; o[i] = s[i] * a + s[j] * (1 - a); o[i + 1] = s[i + 1] * a + s[j + 1] * (1 - a); o[i + 2] = s[i + 2] * a + s[j + 2] * (1 - a); o[i + 3] = 255; } }
    d.data.set(o); ctx.putImageData(d, 0, 0);
  }
  function prepCanvas(n) {
    const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = PS.bg; x.fillRect(0, 0, n, n); if (!PS.img) return c;
    x.imageSmoothingQuality = 'high'; const img = PS.img, { x: sx, y: sy, w: sw, h: sh } = PS.sel;
    if (PS.fit === 'stretch') x.drawImage(img, sx, sy, sw, sh, 0, 0, n, n);
    else if (PS.fit === 'cover') { const m = Math.min(sw, sh); x.drawImage(img, sx + (sw - m) / 2, sy + (sh - m) / 2, m, m, 0, 0, n, n); } else {
      const k = n / Math.max(sw, sh), dw = Math.round(sw * k), dh = Math.round(sh * k), dx = Math.floor((n - dw) / 2), dy = Math.floor((n - dh) / 2);
      if (PS.fit === 'extend') { if (dx > 0) { x.drawImage(img, sx, sy, 1, sh, 0, dy, dx + 1, dh); x.drawImage(img, sx + sw - 1, sy, 1, sh, dx + dw - 1, dy, n - dx - dw + 1, dh); } if (dy > 0) { x.drawImage(img, sx, sy, sw, 1, dx, 0, dw, dy + 1); x.drawImage(img, sx, sy + sh - 1, sw, 1, dx, dy + dh - 1, dw, n - dy - dh + 1); } } else {
        for (const s of [-1, 1]) { if (dx > 0) { x.save(); x.translate(s < 0 ? dx : dx + dw * 2, 0); x.scale(-1, 1); x.drawImage(img, sx, sy, sw, sh, 0, dy, dw, dh); x.restore(); } if (dy > 0) { x.save(); x.translate(0, s < 0 ? dy : dy + dh * 2); x.scale(1, -1); x.drawImage(img, sx, sy, sw, sh, dx, 0, dw, dh); x.restore(); } }
      }
      x.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    }
    if (PS.blend > 0) seamBlend(x, n, PS.blend); return c;
  }
  function schedPrev() {
    cancelAnimationFrame(pT); pT = requestAnimationFrame(() => {
      const pc = $('#pc'), dpr = window.devicePixelRatio || 1, W = Math.max(1, Math.round(pc.clientWidth * dpr)); pc.width = pc.height = W; const c = pc.getContext('2d');
      if (!PS.img) { c.clearRect(0, 0, W, W); return; } const t = prepCanvas(Math.min(512, W)); c.imageSmoothingQuality = 'high'; if (PS.tiled) { const h = W / 2; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) c.drawImage(t, i * h, j * h, h, h); } else c.drawImage(t, 0, 0, W, W);
    });
  }
  const prepEl = $('#prep');
  prepEl.addEventListener('input', (e) => { const t = e.target; if (t.id === 'ptol') PS.tol = +t.value; else if (t.id === 'pins') PS.ins = +t.value; else if (t.id === 'pblend') PS.blend = +t.value; else if (t.id === 'pbg') PS.bg = t.value; else return; syncPrep(); savePS(); });
  prepEl.addEventListener('change', (e) => { const t = e.target; if (t.id === 'psq') { PS.sq = t.checked; if (PS.sq && PS.img) { const r = PS.sel; PS.sel = sqIn(r.x, r.y, r.w, r.h); } drawPrep(); } else if (t.id === 'pfit') PS.fit = t.value; else if (t.id === 'pout') PS.out = t.value; else return; syncPrep(); savePS(); });
  prepEl.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'ptrim') { if (!PS.img) return toast('Load an image first'); autoTrim(false); drawPrep(); syncPrep(); } else if (b.id === 'pall') { if (!PS.img) return toast('Load an image first'); selAll(); drawPrep(); syncPrep(); } else if (b.closest('#ptile')) { PS.tiled = b.dataset.v === '1'; syncPrep(); savePS(); } else if (b.id === 'pexp') exportPrep();
  });
  async function exportPrep() {
    if (!PS.img) { toast('Load an image first'); return; } const n = +PS.out; $('#stat').textContent = `Preparing ${n} px image…`; await new Promise((f) => setTimeout(f, 30));
    try { const c = prepCanvas(n), blob = await new Promise((f) => c.toBlob(f, 'image/png')); await saveBlob(blob, `txtur_prep_${PS.name}_${n}${PS.blend > 0 ? '_tile' : ''}.png`); $('#stat').textContent = `Prepared ${n} px image`; } catch { toast('Export failed: try a smaller size'); }
  }

  /* ---------- boot ---------- */
  const ro = new ResizeObserver(() => { if (hostEl.hidden) return; drawView(); if (MODE === 'prep') schedPrev(); }); ro.observe(view);
  let rzT = 0; const ro2 = new ResizeObserver(() => { clearTimeout(rzT); rzT = setTimeout(requestRender, 250); }); ro2.observe(view);
  syncUI();
  let thumbsDone = false;
  return {
    shown() {
      if (MODE === 'prep') { drawPrep(); schedPrev(); } else requestRender();
      if (!thumbsDone) { thumbsDone = true; setTimeout(thumbs, 60); }
    },
    toast,
  };
}
