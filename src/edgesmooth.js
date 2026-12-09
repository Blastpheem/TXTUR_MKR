// Smooth selection edges for the falloff.
//
// A selection is a set of triangles, so where it cuts across a surface (a
// marquee ellipse, a brush stroke, a fill that stops at an angle) its border
// follows the triangle edges and looks like a staircase. STEP tessellations
// make this worse: their long thin triangles turn the border into spikes.
// Measuring the falloff from that border prints the steps into the texture.
//
// Behind the scenes we instead average the selection over the surface: at
// each point, the area-weighted share of selected surface within a Gaussian
// window. Averaging a straight edge gives the normal CDF of the distance to
// it, so inverting that share gives a distance to a smooth version of the
// border, whatever the triangles look like. Surface across an edge sharper
// than the edge break angle is not averaged in, and real part edges keep
// their exact path distance.

/** Inverse of the standard normal CDF (Acklam's approximation). */
export function probit(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) return -probit(1 - p);
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Sample points for averaging the selection: each triangle is split into its
 * four midpoint sub-triangles and their centres are used, so the average is
 * smooth even where the triangles are long and thin.
 */
export function selectionSamples(positions, indices, areas) {
  const nt = indices.length / 3;
  const pts = new Float32Array(nt * 12), w = new Float32Array(nt * 4), tri = new Uint32Array(nt * 4);
  for (let t = 0; t < nt; t++) {
    const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
    for (let k = 0; k < 3; k++) {
      const A = positions[a + k], B = positions[b + k], C = positions[c + k];
      pts[t * 12 + k] = (4 * A + B + C) / 6;
      pts[t * 12 + 3 + k] = (A + 4 * B + C) / 6;
      pts[t * 12 + 6 + k] = (A + B + 4 * C) / 6;
      pts[t * 12 + 9 + k] = (A + B + C) / 3;
    }
    for (let q = 0; q < 4; q++) { w[t * 4 + q] = areas[t] / 4; tri[t * 4 + q] = t; }
  }
  return { pts, w, tri };
}

/**
 * Falloff distance for every vertex of the working mesh, measured to the
 * smoothed selection border.
 * @param {Float32Array|Float64Array} P working positions
 * @param {object} region from regionInfo (inSel, boundary, normals, rawDist)
 * @param {object} src {samples (from selectionSamples), normals per triangle, sel per triangle}
 * @param {number} sigma smoothing length (mm)
 * @param {number} maxDist only vertices with a path distance below this are changed
 * @param {number} creaseDeg surface across sharper edges is not averaged in
 * @returns {Float32Array} distances; values <= 0 get no texture
 */
export function smoothFalloffDistance(P, region, src, sigma, maxDist, creaseDeg = 30) {
  const raw = region.rawDist;
  if (!(sigma > 0)) return raw;
  const nv = raw.length;
  const { inSel, boundary, normals: VN } = region;
  // Vertices to update: the selected band near the border (plus the border
  // itself, used to measure how far the smooth border sits inside it).
  const band = [];
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let v = 0; v < nv; v++) {
    if (!inSel[v] || !(raw[v] < maxDist)) continue;
    band.push(v);
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z;
    if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
  }
  const out = new Float32Array(raw);
  if (!band.length) return out;

  // Spatial grid of source triangles near the band.
  const R = 3 * sigma, cell = R;
  const { samples: { pts: C, w: A, tri: TT }, normals: TN, sel: S } = src;
  const nt = A.length;
  const gx = Math.max(1, Math.ceil((x1 - x0 + 2 * R) / cell) + 1);
  const gy = Math.max(1, Math.ceil((y1 - y0 + 2 * R) / cell) + 1);
  const gz = Math.max(1, Math.ceil((z1 - z0 + 2 * R) / cell) + 1);
  const ox = x0 - R, oy = y0 - R, oz = z0 - R;
  const grid = new Map();
  for (let t = 0; t < nt; t++) {
    const x = C[t * 3], y = C[t * 3 + 1], z = C[t * 3 + 2];
    if (x < ox || y < oy || z < oz || x > x1 + R || y > y1 + R || z > z1 + R) continue;
    const k = (Math.floor((x - ox) / cell) * gy + Math.floor((y - oy) / cell)) * gz + Math.floor((z - oz) / cell);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(t);
  }
  const cosC = Math.cos((creaseDeg * Math.PI) / 180);
  const inv = 1 / (2 * sigma * sigma), R2 = R * R;
  // The share is a smooth field, so it is evaluated on a lattice with a
  // spacing of half the smoothing length and interpolated at each vertex.
  // A fine working mesh then costs little more than a coarse one. Lattice
  // points are kept per surface direction so that faces meeting at a sharp
  // edge are averaged separately.
  const g = sigma / 2;
  const memo = new Map();
  const LY = Math.ceil((y1 - oy + R) / g) + 2, LZ = Math.ceil((z1 - oz + R) / g) + 2;
  const shareAt = (x, y, z, nx, ny, nz) => {
    const cx = Math.floor((x - ox) / cell), cy = Math.floor((y - oy) / cell), cz = Math.floor((z - oz) / cell);
    let ws = 0, wsel = 0;
    for (let a = cx - 1; a <= cx + 1; a++) {
      if (a < 0 || a >= gx) continue;
      for (let b = cy - 1; b <= cy + 1; b++) {
        if (b < 0 || b >= gy) continue;
        for (let c = cz - 1; c <= cz + 1; c++) {
          if (c < 0 || c >= gz) continue;
          const l = grid.get((a * gy + b) * gz + c);
          if (!l) continue;
          for (const t of l) {
            const dx = C[t * 3] - x, dy = C[t * 3 + 1] - y, dz = C[t * 3 + 2] - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > R2) continue;
            const tr = TT[t];
            if (TN[tr * 3] * nx + TN[tr * 3 + 1] * ny + TN[tr * 3 + 2] * nz < cosC) continue;
            const w = A[t] * Math.exp(-d2 * inv);
            ws += w;
            if (S[tr]) wsel += w;
          }
        }
      }
    }
    return ws > 0 ? wsel / ws : -1;
  };
  const share = new Float32Array(band.length).fill(1);
  for (let i = 0; i < band.length; i++) {
    const v = band[i];
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let nx = VN[v * 3], ny = VN[v * 3 + 1], nz = VN[v * 3 + 2];
    const bx = Math.round(nx * 2), by = Math.round(ny * 2), bz = Math.round(nz * 2);
    const bl = Math.hypot(bx, by, bz) || 1;
    const bn = [bx / bl, by / bl, bz / bl];
    const bucket = (bx + 2) * 25 + (by + 2) * 5 + (bz + 2);
    const fx = (x - ox) / g, fy = (y - oy) / g, fz = (z - oz) / g;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const tx = fx - ix, ty = fy - iy, tz = fz - iz;
    let acc = 0, wacc = 0;
    for (let c = 0; c < 8; c++) {
      const ax = ix + (c & 1), ay = iy + ((c >> 1) & 1), az = iz + ((c >> 2) & 1);
      const key = ((ax * LY + ay) * LZ + az) * 128 + bucket;
      let val = memo.get(key);
      if (val === undefined) {
        val = shareAt(ox + ax * g, oy + ay * g, oz + az * g, bn[0], bn[1], bn[2]);
        memo.set(key, val);
      }
      if (val < 0) continue;
      const w = (c & 1 ? tx : 1 - tx) * ((c >> 1) & 1 ? ty : 1 - ty) * ((c >> 2) & 1 ? tz : 1 - tz);
      acc += val * w; wacc += w;
    }
    if (wacc > 1e-6) share[i] = acc / wacc;
    else { const s0 = shareAt(x, y, z, nx, ny, nz); share[i] = s0 < 0 ? 1 : s0; }
  }
  // How far the smooth border sits inside the stepped one: the fixed border
  // vertices must read as outside, so the fade reaches zero there.
  const offs = [];
  for (let i = 0; i < band.length; i++) {
    if (!boundary[band[i]] || share[i] > 0.97) continue; // 0.97+: a real part edge
    offs.push(sigma * probit(Math.min(0.999, Math.max(0.001, share[i]))));
  }
  offs.sort((a, b) => a - b);
  const off = offs.length ? Math.max(0, offs[Math.floor(offs.length * 0.9)]) : 0;
  // Beyond the averaging window the border distance takes over; shift it by
  // the typical gap between the two where they meet so the hand-over is
  // seamless.
  const gaps = [];
  for (let i = 0; i < band.length; i++) {
    const v = band[i], s = share[i];
    if (boundary[v] || s < 0.85 || s > 0.97) continue;
    gaps.push(raw[v] - (sigma * probit(s) - off));
  }
  gaps.sort((a, b) => a - b);
  const gap = gaps.length ? gaps[gaps.length >> 1] : 0;
  for (let i = 0; i < band.length; i++) {
    const v = band[i];
    if (boundary[v]) continue;
    const s = share[i], r = raw[v] - gap;
    const dg = sigma * probit(Math.min(0.999, Math.max(0.001, s))) - off;
    // Fade from the smooth estimate to the border distance as the share nears 1.
    const t = Math.min(1, Math.max(0, (s - 0.88) / 0.1));
    const k = t * t * (3 - 2 * t);
    out[v] = dg * (1 - k) + Math.max(dg, r) * k;
  }
  // Past the band the shifted border distance continues on.
  if (gap) for (let v = 0; v < nv; v++) if (inSel[v] && !boundary[v] && !(raw[v] < maxDist)) out[v] = raw[v] - gap;
  return out;
}
