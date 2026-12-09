// Area selection on a triangle mesh: adjacency, smart fill with angle
// cutoffs, and brush painting. Pure functions on typed arrays.

/** Neighbour triangle across each edge (t*3+e, edge e = corner e→e+1), or -1. */
export function triangleAdjacency(indices, nv) {
  const nt = indices.length / 3;
  const adj = new Int32Array(nt * 3).fill(-1);
  const open = new Map();
  for (let t = 0; t < nt; t++) {
    for (let e = 0; e < 3; e++) {
      const a = indices[t * 3 + e], b = indices[t * 3 + ((e + 1) % 3)];
      const k = a < b ? a * nv + b : b * nv + a;
      const o = open.get(k);
      if (o === undefined) open.set(k, t * 3 + e);
      else if (o >= 0) { adj[t * 3 + e] = o / 3 | 0; adj[o] = t; open.set(k, -1); }
      // A third triangle on the same edge (non-manifold) stays unlinked.
    }
  }
  return adj;
}

export function triangleCentroids(positions, indices) {
  const nt = indices.length / 3;
  const c = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) {
      c[t * 3 + k] = (positions[indices[t * 3] * 3 + k] + positions[indices[t * 3 + 1] * 3 + k] + positions[indices[t * 3 + 2] * 3 + k]) / 3;
    }
  }
  return c;
}

let STAMP = 0;
const dot = (n, a, b) => n[a * 3] * n[b * 3] + n[a * 3 + 1] * n[b * 3 + 1] + n[a * 3 + 2] * n[b * 3 + 2];

/**
 * Flood fill from a seed triangle.
 * opts.creaseDeg: never cross an edge whose two faces differ by more than this.
 * opts.cutoffDeg: only include faces within this angle of the seed face's
 *   normal (or of opts.refNormal, e.g. the normal where a brush stroke began).
 * opts.center + opts.radius: only include faces whose centroid is within radius.
 * opts.centroids: required with radius.
 * Returns an array of triangle ids.
 */
export function floodSelect(seed, normals, adj, opts = {}) {
  const nt = adj.length / 3;
  const crease = opts.creaseDeg != null ? Math.cos((opts.creaseDeg * Math.PI) / 180) : -2;
  const cutoff = opts.cutoffDeg != null ? Math.cos((opts.cutoffDeg * Math.PI) / 180) : -2;
  const r2 = opts.radius != null ? opts.radius * opts.radius : Infinity;
  const C = opts.centroids, P = opts.center, R = opts.refNormal;
  const seen = opts.scratch && opts.scratch.length >= nt ? opts.scratch : new Uint32Array(nt);
  const stamp = ++STAMP;
  const out = [seed];
  seen[seed] = stamp;
  const stack = [seed];
  while (stack.length) {
    const t = stack.pop();
    for (let e = 0; e < 3; e++) {
      const o = adj[t * 3 + e];
      if (o < 0 || seen[o] === stamp) continue;
      if (dot(normals, t, o) < crease) continue;
      if (R) { if (normals[o * 3] * R[0] + normals[o * 3 + 1] * R[1] + normals[o * 3 + 2] * R[2] < cutoff) continue; }
      else if (dot(normals, seed, o) < cutoff) continue;
      if (r2 !== Infinity) {
        const dx = C[o * 3] - P[0], dy = C[o * 3 + 1] - P[1], dz = C[o * 3 + 2] - P[2];
        if (dx * dx + dy * dy + dz * dz > r2) continue;
      }
      seen[o] = stamp;
      out.push(o);
      stack.push(o);
    }
  }
  return out;
}

/** Grow (+1) or shrink (-1) a per-triangle selection by one ring. */
export function growShrink(sel, adj, dir) {
  const nt = sel.length;
  const out = sel.slice();
  for (let t = 0; t < nt; t++) {
    if (dir > 0 && !sel[t]) {
      for (let e = 0; e < 3; e++) { const o = adj[t * 3 + e]; if (o >= 0 && sel[o]) { out[t] = 1; break; } }
    } else if (dir < 0 && sel[t]) {
      for (let e = 0; e < 3; e++) { const o = adj[t * 3 + e]; if (o < 0 || !sel[o]) { out[t] = 0; break; } }
    }
  }
  return out;
}

/**
 * Grow a per-triangle selection outward by a surface distance (mm),
 * measured centroid-to-centroid across neighbouring triangles. With
 * creaseDeg set, growth never crosses an edge sharper than that angle.
 */
export function dilateByDistance(sel, adj, centroids, normals, dist, creaseDeg = null) {
  const nt = sel.length;
  const out = sel.slice();
  if (!(dist > 0)) return out;
  const crease = creaseDeg != null ? Math.cos((creaseDeg * Math.PI) / 180) : -2;
  const d = new Float32Array(nt).fill(Infinity);
  // Binary heap of (tri, dist).
  let hi = new Int32Array(1024), hk = new Float32Array(1024), n = 0;
  const push = (t, k) => {
    if (n === hi.length) { const a = new Int32Array(n * 2); a.set(hi); hi = a; const b = new Float32Array(n * 2); b.set(hk); hk = b; }
    let i = n++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hi[i] = hi[p]; hk[i] = hk[p]; i = p; }
    hi[i] = t; hk[i] = k;
  };
  const pop = () => {
    const t = hi[0], k = hk[0], lt = hi[--n], lk = hk[n];
    let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= lk) break; hi[i] = hi[c]; hk[i] = hk[c]; i = c; }
    hi[i] = lt; hk[i] = lk;
    return [t, k];
  };
  for (let t = 0; t < nt; t++) if (sel[t]) { d[t] = 0; push(t, 0); }
  while (n) {
    const [t, k] = pop();
    if (k > d[t] || k > dist) continue;
    out[t] = 1;
    for (let e = 0; e < 3; e++) {
      const o = adj[t * 3 + e];
      if (o < 0) continue;
      if (normals[t * 3] * normals[o * 3] + normals[t * 3 + 1] * normals[o * 3 + 1] + normals[t * 3 + 2] * normals[o * 3 + 2] < crease) continue;
      const dx = centroids[o * 3] - centroids[t * 3], dy = centroids[o * 3 + 1] - centroids[t * 3 + 1], dz = centroids[o * 3 + 2] - centroids[t * 3 + 2];
      const nk = k + Math.hypot(dx, dy, dz);
      if (nk < d[o] && nk <= dist) { d[o] = nk; push(o, nk); }
    }
  }
  return out;
}

/**
 * Clean the border of a selection made from thin triangles (STEP slivers):
 * a triangle whose edge neighbours mostly disagree with it is flipped, so
 * one-triangle spikes and notches disappear and the border follows the
 * drawn shape. Only triangles in `cand` are considered. Neighbours across
 * an edge sharper than creaseDeg (or open edges) do not vote.
 */
export function cleanSelectionEdge(sel, adj, normals, cand, creaseDeg = 30, passes = 3) {
  const cosC = Math.cos((creaseDeg * Math.PI) / 180);
  let list = [...new Set(cand)];
  let flipped = 0;
  for (let p = 0; p < passes; p++) {
    const flips = [];
    for (const t of list) {
      let agree = 0, votes = 0;
      for (let e = 0; e < 3; e++) {
        const o = adj[t * 3 + e];
        if (o < 0) continue;
        const d = normals[t * 3] * normals[o * 3] + normals[t * 3 + 1] * normals[o * 3 + 1] + normals[t * 3 + 2] * normals[o * 3 + 2];
        if (d < cosC) continue;
        votes++;
        if (!!sel[o] === !!sel[t]) agree++;
      }
      if (votes >= 2 && agree * 2 < votes) flips.push(t);
    }
    if (!flips.length) break;
    const next = new Set();
    for (const t of flips) {
      sel[t] = sel[t] ? 0 : 1;
      for (let e = 0; e < 3; e++) { const o = adj[t * 3 + e]; if (o >= 0) next.add(o); }
      next.add(t);
    }
    flipped += flips.length;
    list = [...next];
  }
  return flipped;
}

/**
 * Carry a selection over to a re-made mesh of the same part (new selection
 * detail, or a STEP re-mesh): each new triangle takes the state of the
 * nearest old triangle facing the same way.
 */
export function remapSelection(oldC, oldN, oldSel, newC, newN, cell) {
  const no = oldSel.length, nn = newC.length / 3;
  const out = new Uint8Array(nn);
  const inv = 1 / cell;
  const key = (x, y, z) => `${Math.floor(x * inv)},${Math.floor(y * inv)},${Math.floor(z * inv)}`;
  const grid = new Map();
  for (let t = 0; t < no; t++) {
    const k = key(oldC[t * 3], oldC[t * 3 + 1], oldC[t * 3 + 2]);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(t);
  }
  for (let t = 0; t < nn; t++) {
    const x = newC[t * 3], y = newC[t * 3 + 1], z = newC[t * 3 + 2];
    const cx = Math.floor(x * inv), cy = Math.floor(y * inv), cz = Math.floor(z * inv);
    let best = -1, bd = Infinity;
    for (let r = 1; r <= 3 && best < 0; r++) {
      for (let a = cx - r; a <= cx + r; a++) for (let b = cy - r; b <= cy + r; b++) for (let c = cz - r; c <= cz + r; c++) {
        const l = grid.get(`${a},${b},${c}`);
        if (!l) continue;
        for (const o of l) {
          if (oldN[o * 3] * newN[t * 3] + oldN[o * 3 + 1] * newN[t * 3 + 1] + oldN[o * 3 + 2] * newN[t * 3 + 2] < 0.5) continue;
          const dx = oldC[o * 3] - x, dy = oldC[o * 3 + 1] - y, dz = oldC[o * 3 + 2] - z;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < bd) { bd = d; best = o; }
        }
      }
    }
    if (best >= 0) out[t] = oldSel[best];
  }
  return out;
}
