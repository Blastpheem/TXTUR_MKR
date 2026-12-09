// Heightmap handling: conversion from image pixels, processing (levels,
// gamma, blur, invert), analysis (histogram, stats, tileability, feature
// period) and bilinear tiled sampling.

export const MAX_SIZE = 2048;

/** Convert RGBA pixels to a Float32 grey map in [0,1]. */
export function toGrey(rgba, w, h, channel = 'luma') {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    let v;
    if (channel === 'r') v = r;
    else if (channel === 'g') v = g;
    else if (channel === 'b') v = b;
    else v = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    out[i] = v / 255;
  }
  return { data: out, w, h };
}

function boxBlur(src, w, h, r) {
  if (r < 1) return src;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * r + 1;
  // Horizontal, wrapping (textures tile).
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[y * w + ((k % w) + w) % w];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / win;
      acc += src[y * w + ((x + r + 1) % w)] - src[y * w + (((x - r) % w) + w) % w];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += tmp[(((k % h) + h) % h) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      acc += tmp[((y + r + 1) % h) * w + x] - tmp[((((y - r) % h) + h) % h) * w + x];
    }
  }
  return out;
}

/**
 * Smart tiling: make a map seamless by cross-fading a band at the end of
 * each axis into the start of that axis and cropping the band off. Unlike a
 * half-offset blend this leaves the middle of the image untouched (no
 * ghosting). band is a fraction of the size (0.02–0.45).
 */
export function makeSeamless(map, band = 0.15) {
  let { data, w, h } = map;
  const ease = (t) => t * t * (3 - 2 * t);
  const bx = Math.max(1, Math.min(Math.floor(w * band), Math.floor(w / 2) - 1));
  const nw = w - bx;
  let out = new Float32Array(nw * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < nw; x++) {
      let v = data[y * w + x];
      if (x < bx) { const t = ease((x + 0.5) / bx); v = data[y * w + nw + x] * (1 - t) + v * t; }
      out[y * nw + x] = v;
    }
  }
  data = out; w = nw;
  const by = Math.max(1, Math.min(Math.floor(h * band), Math.floor(h / 2) - 1));
  const nh = h - by;
  out = new Float32Array(w * nh);
  for (let y = 0; y < nh; y++) {
    const t = y < by ? ease((y + 0.5) / by) : 1;
    for (let x = 0; x < w; x++) {
      let v = data[y * w + x];
      if (t < 1) v = data[(nh + y) * w + x] * (1 - t) + v * t;
      out[y * w + x] = v;
    }
  }
  return { data: out, w, h: nh };
}

/** Crop a map by fractions of its size from each side. */
export function cropMap(map, l = 0, r = 0, t = 0, b = 0) {
  if (!(l || r || t || b)) return map;
  const { data, w, h } = map;
  const x0 = Math.round(w * l), x1 = Math.max(x0 + 4, Math.round(w * (1 - r)));
  const y0 = Math.round(h * t), y1 = Math.max(y0 + 4, Math.round(h * (1 - b)));
  const nw = Math.min(w, x1) - x0, nh = Math.min(h, y1) - y0;
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) out.set(data.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + nw), y * nw);
  return { data: out, w: nw, h: nh };
}

/**
 * Stage 1 – height map editing, applied to the image before any tiling
 * step: crop → smooth → levels / gamma → invert.
 * opts: { cropL, cropR, cropT, cropB, blur, black, white, gamma, invert }
 */
export function editHeight(raw, opts) {
  raw = cropMap(raw, opts.cropL, opts.cropR, opts.cropT, opts.cropB);
  const { w, h } = raw;
  let d = raw.data;
  const blur = Math.round(opts.blur || 0);
  if (blur > 0) d = boxBlur(boxBlur(d, w, h, blur), w, h, blur);
  const out = new Float32Array(w * h);
  const lo = opts.black ?? 0, hi = Math.max(lo + 1e-4, opts.white ?? 1);
  const g = opts.gamma ?? 1;
  for (let i = 0; i < w * h; i++) {
    let v = (d[i] - lo) / (hi - lo);
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    if (g !== 1) v = Math.pow(v, g);
    if (opts.invert) v = 1 - v;
    out[i] = v;
  }
  return { data: out, w, h };
}

/** Stage 2 – optional seam blend, applied to the edited height map. */
export function prepareTile(edited, opts) {
  return opts.seamless ? makeSeamless(edited, opts.seamBlend ?? 0.15) : edited;
}

/** Both stages (edit, then tile preparation). */
export function processHeight(raw, opts) {
  return prepareTile(editHeight(raw, opts), opts);
}

/**
 * Exact repeat period near a rough estimate: tests every lag within
 * ±radius and returns the one with the smallest mean difference.
 */
export function refinePeriod(map, rough, vertical, radius = 6) {
  if (!rough) return 0;
  const { data, w, h } = map;
  const L = vertical ? h : w, lines = vertical ? w : h;
  const step = Math.max(1, Math.floor(lines / 48));
  let best = rough, bestErr = Infinity;
  for (let lag = Math.max(2, rough - radius); lag <= Math.min(L - 2, rough + radius); lag++) {
    let err = 0, n = 0;
    for (let li = 0; li < lines; li += step) {
      for (let i = 0; i + lag < L; i += 2) {
        const a = vertical ? data[i * w + li] : data[li * w + i];
        const b = vertical ? data[(i + lag) * w + li] : data[li * w + i + lag];
        err += Math.abs(a - b); n++;
      }
    }
    err /= Math.max(1, n);
    if (err < bestErr) { bestErr = err; best = lag; }
  }
  return best;
}

/** Histogram, statistics, tileability and dominant feature period. */
export function analyze(map) {
  const { data, w, h } = map;
  const n = w * h;
  const hist = new Uint32Array(64);
  let sum = 0, sum2 = 0, min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = data[i];
    sum += v; sum2 += v * v;
    if (v < min) min = v;
    if (v > max) max = v;
    hist[Math.min(63, Math.floor(v * 64))]++;
  }
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));

  // Percentiles for auto levels.
  const pct = (p) => {
    const target = p * n;
    let acc = 0;
    for (let b = 0; b < 64; b++) { acc += hist[b]; if (acc >= target) return b / 64; }
    return 1;
  };

  // Tileability: compare opposite edges against typical neighbour difference.
  let seam = 0, inner = 0;
  for (let y = 0; y < h; y++) {
    seam += Math.abs(data[y * w] - data[y * w + w - 1]);
    inner += Math.abs(data[y * w + (w >> 1)] - data[y * w + (w >> 1) - 1]);
  }
  for (let x = 0; x < w; x++) {
    seam += Math.abs(data[x] - data[(h - 1) * w + x]);
    inner += Math.abs(data[(h >> 1) * w + x] - data[((h >> 1) - 1) * w + x]);
  }
  const seamRatio = seam / Math.max(1e-6, inner);

  return {
    mean, std, min, max, hist,
    p02: pct(0.02), p98: pct(0.98),
    seamRatio,
    tileable: seamRatio < 1.6 ? 'good' : seamRatio < 3.5 ? 'fair' : 'poor',
    x: period(data, w, h, false),
    y: period(data, w, h, true),
    detail: edgeEnergy(data, w, h),
  };
}

/** Average gradient magnitude: a rough "how busy is the texture" measure. */
function edgeEnergy(d, w, h) {
  let s = 0, c = 0;
  const step = Math.max(1, Math.floor(Math.min(w, h) / 256));
  for (let y = 0; y < h - step; y += step) {
    for (let x = 0; x < w - step; x += step) {
      s += Math.abs(d[y * w + x + step] - d[y * w + x]) + Math.abs(d[(y + step) * w + x] - d[y * w + x]);
      c++;
    }
  }
  return s / Math.max(1, c) / step;
}

/**
 * Dominant repeat period (pixels) via averaged circular autocorrelation along
 * rows (or columns). period is 0 when no clear repeat is found; corr is the
 * lag where correlation falls to 50% (a feature-size estimate).
 */
function period(d, w, h, vertical) {
  const L = vertical ? h : w;
  const lines = vertical ? w : h;
  const maxLag = Math.floor(L / 2);
  const step = Math.max(1, Math.floor(lines / 64));
  const ac = new Float64Array(maxLag + 1);
  const xs = new Float64Array(L);
  for (let li = 0; li < lines; li += step) {
    let mean = 0;
    for (let i = 0; i < L; i++) { xs[i] = vertical ? d[i * w + li] : d[li * w + i]; mean += xs[i]; }
    mean /= L;
    for (let i = 0; i < L; i++) xs[i] -= mean;
    const lagStep = Math.max(1, Math.floor(L / 512));
    for (let lag = 0; lag <= maxLag; lag += lagStep) {
      let s = 0;
      for (let i = 0; i < L; i += lagStep) s += xs[i] * xs[(i + lag) % L];
      ac[lag] += s;
    }
  }
  if (ac[0] <= 0) return { period: 0, corr: 0 };
  // Fill skipped lags by nearest computed value.
  const lagStep = Math.max(1, Math.floor(L / 512));
  for (let i = 0; i <= maxLag; i++) if (i % lagStep) ac[i] = ac[i - (i % lagStep)];
  let corr = 1;
  while (corr < maxLag && ac[corr] > 0.5 * ac[0]) corr++; // correlation length
  let i = 1;
  while (i < maxLag && ac[i] > 0) i++; // first zero crossing
  let best = 0, bestV = 0.15 * ac[0];
  for (; i < maxLag; i++) {
    if (ac[i] > bestV && ac[i] >= ac[i - 1] && ac[i] >= ac[i + 1]) { best = i; bestV = ac[i]; break; }
  }
  return { period: best, corr };
}

/** Bilinear sample with wrap-around tiling. u,v in tile units. */
export function sample(map, u, v) {
  const { data, w, h } = map;
  let x = (u - Math.floor(u)) * w - 0.5;
  let y = (1 - (v - Math.floor(v))) * h - 0.5;
  if (x < 0) x += w;
  if (y < 0) y += h;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const x1 = (x0 + 1) % w, y1 = (y0 + 1) % h;
  const xa = x0 % w, ya = y0 % h;
  const a = data[ya * w + xa], b = data[ya * w + x1], c = data[y1 * w + xa], e = data[y1 * w + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
}

/** Built-in procedural textures (grey maps), useful without an image. */
export function preset(name, size = 512) {
  const d = new Float32Array(size * size);
  const S = size;
  const hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const vnoise = (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const h = (i, j) => hash(((i % p) + p) % p, ((j % p) + p) % p);
    return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      let val = 0;
      switch (name) {
        case 'knurl': {
          const a = Math.abs(((u + v) * 8) % 1 - 0.5) * 2;
          const b = Math.abs(((u - v + 1) * 8) % 1 - 0.5) * 2;
          val = 1 - Math.max(a, b);
          break;
        }
        case 'hex': {
          const sc = 6;
          let px = u * sc * 1.0, py = v * sc * 1.1547005;
          // Hex distance via axial rounding.
          const q = (2 / 3) * px, r = (-1 / 3) * px + (Math.sqrt(3) / 3) * py;
          let cx = q, cz = r, cy = -q - r;
          let rx = Math.round(cx), ry = Math.round(cy), rz = Math.round(cz);
          const dx = Math.abs(rx - cx), dy = Math.abs(ry - cy), dz = Math.abs(rz - cz);
          if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
          const hx = rx * 1.5, hy = (rz + rx / 2) * Math.sqrt(3);
          const ddx = px - hx, ddy = py - hy;
          const dd = Math.max(Math.abs(ddx) * 0.866 + Math.abs(ddy) * 0.5, Math.abs(ddy));
          val = dd < 0.75 ? 1 : Math.max(0, 1 - (dd - 0.75) / 0.12);
          break;
        }
        case 'stripes':
          val = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 10);
          break;
        case 'dots': {
          const fx = (u * 10) % 1 - 0.5, fy = (v * 10) % 1 - 0.5;
          const r = Math.hypot(fx, fy);
          val = r < 0.3 ? Math.sqrt(1 - (r / 0.3) ** 2) : 0;
          break;
        }
        case 'leather':
        default: {
          let a = 0, amp = 0.5, f = 8;
          for (let o = 0; o < 5; o++) { a += amp * vnoise(u * f, v * f, f); amp *= 0.5; f *= 2; }
          val = name === 'leather' ? 1 - Math.abs(a * 2 - 1) : a;
          break;
        }
      }
      d[y * S + x] = val;
    }
  }
  return { data: d, w: S, h: S };
}

/** Render a grey map into an ImageData-compatible RGBA buffer. */
export function toRGBA(map) {
  const out = new Uint8ClampedArray(map.w * map.h * 4);
  for (let i = 0; i < map.w * map.h; i++) {
    const v = Math.round(map.data[i] * 255);
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * Grey map from raw pixel data with any channel count and bit depth
 * (8- or 16-bit, as decoded from PNG). maxVal is 255 or 65535.
 */
export function greyFromPixels(data, w, h, channels, maxVal, channel = 'luma') {
  const out = new Float32Array(w * h);
  const inv = 1 / maxVal;
  for (let i = 0; i < w * h; i++) {
    const o = i * channels;
    let v;
    if (channels < 3) v = data[o];
    else if (channel === 'r') v = data[o];
    else if (channel === 'g') v = data[o + 1];
    else if (channel === 'b') v = data[o + 2];
    else v = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
    out[i] = v * inv;
  }
  return { data: out, w, h };
}

/** Area-average downsample so the longest side is at most maxSize. */
export function downsampleArea(map, maxSize) {
  const { data, w, h } = map;
  const s = Math.max(w, h) / maxSize;
  if (s <= 1) return map;
  const nw = Math.max(1, Math.round(w / s)), nh = Math.max(1, Math.round(h / s));
  const out = new Float32Array(nw * nh);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let acc = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) acc += data[yy * w + xx];
      out[y * nw + x] = acc / ((x1 - x0) * (y1 - y0));
    }
  }
  return { data: out, w: nw, h: nh };
}

/**
 * Pre-filtered levels (each half the size of the previous, wrap-aware box
 * filter). Sampling a level whose pixel size matches the mesh spacing avoids
 * aliasing when the image has more detail than the mesh can hold.
 */
export function buildPyramid(map) {
  const levels = [map];
  let m = map;
  while (Math.min(m.w, m.h) >= 16) {
    const nw = m.w >> 1, nh = m.h >> 1;
    const out = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const a = (2 * y) * m.w + 2 * x, b = (2 * y + 1) * m.w + 2 * x;
        out[y * nw + x] = (m.data[a] + m.data[a + 1] + m.data[b] + m.data[b + 1]) * 0.25;
      }
    }
    m = { data: out, w: nw, h: nh };
    levels.push(m);
  }
  return levels;
}

/** Bicubic (Catmull-Rom) sample with wrap-around tiling. u,v in tile units. */
export function sampleCubic(map, u, v) {
  const { data, w, h } = map;
  const x = (u - Math.floor(u)) * w - 0.5 + w;
  const y = (1 - (v - Math.floor(v))) * h - 0.5 + h;
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const fx2 = fx * fx, fx3 = fx2 * fx, fy2 = fy * fy, fy3 = fy2 * fy;
  const ax = 0.5 * (-fx3 + 2 * fx2 - fx), bx = 0.5 * (3 * fx3 - 5 * fx2 + 2), cx = 0.5 * (-3 * fx3 + 4 * fx2 + fx), dx = 0.5 * (fx3 - fx2);
  const ay = 0.5 * (-fy3 + 2 * fy2 - fy), by = 0.5 * (3 * fy3 - 5 * fy2 + 2), cy = 0.5 * (-3 * fy3 + 4 * fy2 + fy), dy = 0.5 * (fy3 - fy2);
  const x0 = (xi - 1) % w, x1 = xi % w, x2 = (xi + 1) % w, x3 = (xi + 2) % w;
  const row = (r) => {
    const o = (r % h) * w;
    return ax * data[o + x0] + bx * data[o + x1] + cx * data[o + x2] + dx * data[o + x3];
  };
  const acc = ay * row(yi - 1) + by * row(yi) + cy * row(yi + 1) + dy * row(yi + 2);
  return acc < 0 ? 0 : acc > 1 ? 1 : acc;
}
