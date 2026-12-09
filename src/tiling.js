// Tile layout: how the height map repeats across the surface.
// Supports a row (brick) or column (half-drop) offset, overlapping tiles
// with feathered blending, random per-tile shift and mirrored alternate
// tiles. u,v are in tile units (1 = one tile).
import { sample, sampleCubic } from './texture.js';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const hash = (i, j, k) => {
  const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Returns f(u, v) → height in [0,1].
 * t: { tileOffset (0..1), offsetDir ('rows'|'columns'), overlap (0..0.45),
 *      jitter (0..1), mirror (bool) }
 */
export function makeTiler(map, t, cubic = true) {
  const S = cubic ? sampleCubic : sample;
  const off = t.tileOffset || 0, o = Math.min(0.45, Math.max(0, t.overlap || 0));
  const jit = t.jitter || 0, mirror = !!t.mirror, cols = t.offsetDir === 'columns';
  if (!off && !o && !jit && !mirror) return (u, v) => S(map, u, v);
  const span = 1 + 2 * o;
  const px = cubic ? 1.5 : 0.5;
  const ea = px / (cols ? map.h : map.w), eb = px / (cols ? map.w : map.h);
  // Weight of a tile at local position x (0..1 is the tile's own cell).
  const win = o > 0
    ? (x) => smooth((x + o) / (2 * o)) * smooth((1 + o - x) / (2 * o))
    : (x) => (x >= 0 && x < 1 ? 1 : 0);
  // a = axis carrying the offset per row of b.
  const f = (a, b) => {
    let acc = 0, wsum = 0;
    const jb = Math.floor(b), fb = b - jb;
    for (let dj = -1; dj <= 1; dj++) {
      if (dj === -1 && fb >= o) continue;
      if (dj === 1 && fb <= 1 - o) continue;
      const j = jb + dj;
      const wb = win(b - j);
      if (wb <= 0) continue;
      const aa = a - j * off;
      const ia = Math.floor(aa), fa = aa - ia;
      for (let di = -1; di <= 1; di++) {
        if (di === -1 && fa >= o) continue;
        if (di === 1 && fa <= 1 - o) continue;
        const i = ia + di;
        const w = wb * win(aa - i);
        if (w <= 0) continue;
        let la = (aa - i + o) / span, lb = (b - j + o) / span;
        if (mirror) { if (i & 1) la = 1 - la; if (j & 1) lb = 1 - lb; }
        if (jit) { la += hash(i, j, 1) * jit; lb += hash(i, j, 2) * jit; }
        else {
          // Keep samples inside the image so tile edges never wrap around
          // to the opposite side of the picture.
          la = la < ea ? ea : la > 1 - ea ? 1 - ea : la;
          lb = lb < eb ? eb : lb > 1 - eb ? 1 - eb : lb;
        }
        acc += w * (cols ? S(map, lb, la) : S(map, la, lb));
        wsum += w;
      }
    }
    return wsum > 0 ? acc / wsum : 0;
  };
  return cols ? (u, v) => f(v, u) : (u, v) => f(u, v);
}
