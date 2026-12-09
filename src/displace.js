// Texture displacement: maps the processed heightmap onto the selected
// region and moves vertices along their normals.
import { makeTiler } from './tiling.js';

/** Projection frame for the selected region (computed once per selection). */
export function projectionFrame(positions, region) {
  const nv = positions.length / 3;
  let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0, c = 0;
  let minZ = Infinity, maxZ = -Infinity;
  for (let v = 0; v < nv; v++) {
    if (!region.inSel[v]) continue;
    nx += region.normals[v * 3]; ny += region.normals[v * 3 + 1]; nz += region.normals[v * 3 + 2];
    cx += positions[v * 3]; cy += positions[v * 3 + 1]; cz += positions[v * 3 + 2];
    c++;
  }
  if (!c) return null;
  cx /= c; cy /= c; cz /= c;
  let l = Math.hypot(nx, ny, nz);
  if (l < 1e-6) { nx = 0; ny = 0; nz = 1; l = 1; }
  const n = [nx / l, ny / l, nz / l];
  // Tangent basis: pick the world axis least aligned with n.
  const ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  let t = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]];
  const tl = Math.hypot(...t);
  t = t.map((x) => x / tl);
  const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  // Swap so that "up" (b) points roughly along +Z where possible.
  // Average radius around the Z axis through the centroid (cylindrical).
  let r = 0, rs = 0;
  for (let v = 0; v < nv; v++) {
    if (!region.inSel[v]) continue;
    r += Math.hypot(positions[v * 3] - cx, positions[v * 3 + 1] - cy);
    rs += Math.hypot(positions[v * 3] - cx, positions[v * 3 + 1] - cy, positions[v * 3 + 2] - cz);
    minZ = Math.min(minZ, positions[v * 3 + 2]); maxZ = Math.max(maxZ, positions[v * 3 + 2]);
  }
  // Shape analysis from the second moment of the normals: a plane has one
  // dominant direction, a cylinder (or cone/fillet) has normals in a plane,
  // perpendicular to its axis.
  const M = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let v = 0; v < nv; v++) {
    if (!region.inSel[v]) continue;
    const a = region.normals[v * 3], bb = region.normals[v * 3 + 1], cc = region.normals[v * 3 + 2];
    M[0] += a * a; M[1] += a * bb; M[2] += a * cc; M[4] += bb * bb; M[5] += bb * cc; M[8] += cc * cc;
  }
  M[3] = M[1]; M[6] = M[2]; M[7] = M[5];
  for (let i = 0; i < 9; i++) M[i] /= c;
  const { values, vectors } = eigenSym3(M);
  let shape = 'triplanar';
  if (values[2] > 0.97) shape = 'planar';
  else if (values[0] < 0.04 && values[1] > 0.12) shape = 'cylindrical';
  const axis = shape === 'cylindrical' ? vectors[0] : [0, 0, 1];
  if (axis[2] < 0 || (axis[2] === 0 && axis[0] + axis[1] < 0)) { axis[0] = -axis[0]; axis[1] = -axis[1]; axis[2] = -axis[2]; }
  const r2 = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let e1 = [r2[1] * axis[2] - r2[2] * axis[1], r2[2] * axis[0] - r2[0] * axis[2], r2[0] * axis[1] - r2[1] * axis[0]];
  const e1l = Math.hypot(...e1); e1 = e1.map((x) => x / e1l);
  const e2 = [axis[1] * e1[2] - axis[2] * e1[1], axis[2] * e1[0] - axis[0] * e1[2], axis[0] * e1[1] - axis[1] * e1[0]];
  let cr = 0;
  for (let v = 0; v < nv; v++) {
    if (!region.inSel[v]) continue;
    const dx = positions[v * 3] - cx, dy = positions[v * 3 + 1] - cy, dz = positions[v * 3 + 2] - cz;
    const h = dx * axis[0] + dy * axis[1] + dz * axis[2];
    cr += Math.hypot(dx - h * axis[0], dy - h * axis[1], dz - h * axis[2]);
  }
  return {
    center: [cx, cy, cz], normal: n, tangent: b, bitangent: t,
    radius: Math.max(1e-3, (shape === 'cylindrical' ? cr : r) / c), sphereRadius: Math.max(1e-3, rs / c),
    axis, e1, e2, shape,
  };
}

/** Eigen-decomposition of a symmetric 3x3 matrix (Jacobi), ascending. */
function eigenSym3(m) {
  const a = [[m[0], m[1], m[2]], [m[3], m[4], m[5]], [m[6], m[7], m[8]]];
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
    if (off < 1e-12) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = cs * akp - sn * akq; a[k][q] = sn * akp + cs * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = cs * apk - sn * aqk; a[q][k] = sn * apk + cs * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = V[k][p], vkq = V[k][q];
        V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq;
      }
    }
  }
  const idx = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => [V[0][i], V[1][i], V[2][i]]) };
}

/** Projection actually used ('auto' resolves to the detected shape). */
export function resolveProjection(p, frame) {
  return p.projection === 'auto' ? (frame ? frame.shape : 'triplanar') : p.projection;
}

/**
 * Write displaced positions into `out` (Float32Array, xyz per vertex).
 * base: Float64Array of rest positions. region: from regionInfo().
 */
export function displace(out, base, region, frame, map, p) {
  const nv = base.length / 3;
  const rot = (p.rotation * Math.PI) / 180;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const proj = resolveProjection(p, frame);
  let su = 1 / Math.max(1e-4, p.scale);
  // Smart tiling: fit a whole number of tiles around a cylinder / sphere so
  // the wrap-around line has no seam.
  if (p.fitWrap && frame && (proj === 'cylindrical' || proj === 'spherical')) {
    const C = 2 * Math.PI * (proj === 'cylindrical' ? frame.radius : frame.sphereRadius);
    su = Math.max(1, Math.round(C / Math.max(1e-4, p.scale))) / C;
  }
  const sv = su / (p.aspect || 1);
  const H = p.height, mid = p.midlevel;
  const fall = Math.max(0, p.falloff);
  const sharp = p.blendSharpness || 4;
  const cubic = p.cubic !== false;
  const tile = map ? makeTiler(map, p, cubic) : null;

  const tex = (x, y) => {
    // x,y in mm → rotate → tile space.
    const u = (x * cr - y * sr) * su + p.offsetU;
    const v = (x * sr + y * cr) * sv + p.offsetV;
    return tile(u, v);
  };

  for (let v = 0; v < nv; v++) {
    const i = v * 3;
    const x = base[i], y = base[i + 1], z = base[i + 2];
    if (!region.inSel[v] || region.boundary[v] || !map || !frame) {
      out[i] = x; out[i + 1] = y; out[i + 2] = z;
      continue;
    }
    // Edge falloff mask.
    let m = 1;
    const bd = region.dist[v];
    if (bd <= 0) m = 0; // outside the smoothed selection border
    else if (fall > 0) {
      if (bd < fall) {
        const t = bd / fall;
        m = p.falloffCurve === 'linear' ? t : p.falloffCurve === 'sharp' ? Math.sqrt(t) : t * t * (3 - 2 * t);
      }
    }
    const nx = region.normals[i], ny = region.normals[i + 1], nz = region.normals[i + 2];
    let hgt;
    const dx = x - frame.center[0], dy = y - frame.center[1], dz = z - frame.center[2];
    if (proj === 'planar') {
      const u = dx * frame.tangent[0] + dy * frame.tangent[1] + dz * frame.tangent[2];
      const w = dx * frame.bitangent[0] + dy * frame.bitangent[1] + dz * frame.bitangent[2];
      hgt = tex(u, w);
    } else if (proj === 'cylindrical') {
      const a = frame.axis, e1 = frame.e1, e2 = frame.e2;
      const ang = Math.atan2(dx * e2[0] + dy * e2[1] + dz * e2[2], dx * e1[0] + dy * e1[1] + dz * e1[2]);
      hgt = tex(ang * frame.radius, dx * a[0] + dy * a[1] + dz * a[2]);
    } else if (proj === 'spherical') {
      const R = frame.sphereRadius;
      const r = Math.hypot(dx, dy, dz) || 1;
      hgt = tex(Math.atan2(dy, dx) * R, Math.asin(Math.max(-1, Math.min(1, dz / r))) * R);
    } else {
      // Triplanar blend of three axis-aligned projections.
      let wx = Math.pow(Math.abs(nx), sharp), wy = Math.pow(Math.abs(ny), sharp), wz = Math.pow(Math.abs(nz), sharp);
      const ws = wx + wy + wz || 1;
      wx /= ws; wy /= ws; wz /= ws;
      hgt = 0;
      if (wx > 0.01) hgt += wx * tex(nx >= 0 ? dy : -dy, dz);
      if (wy > 0.01) hgt += wy * tex(ny >= 0 ? -dx : dx, dz);
      if (wz > 0.01) hgt += wz * tex(nz >= 0 ? dx : -dx, dy);
    }
    const d = H * (hgt - mid) * m;
    out[i] = x + nx * d; out[i + 1] = y + ny * d; out[i + 2] = z + nz * d;
  }
}
