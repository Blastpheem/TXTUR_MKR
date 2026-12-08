// Texture displacement: maps the processed heightmap onto the selected
// region and moves vertices along their normals.
import { sample } from './texture.js';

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
  return { center: [cx, cy, cz], normal: n, tangent: b, bitangent: t, radius: Math.max(1e-3, r / c), sphereRadius: Math.max(1e-3, rs / c) };
}

/**
 * Write displaced positions into `out` (Float32Array, xyz per vertex).
 * base: Float64Array of rest positions. region: from regionInfo().
 */
export function displace(out, base, region, frame, map, p) {
  const nv = base.length / 3;
  const rot = (p.rotation * Math.PI) / 180;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const su = 1 / Math.max(1e-4, p.scale);
  const sv = 1 / Math.max(1e-4, p.scale * (p.aspect || 1));
  const H = p.height, mid = p.midlevel;
  const fall = Math.max(0, p.falloff);
  const sharp = p.blendSharpness || 4;
  const proj = p.projection;

  const tex = (x, y) => {
    // x,y in mm → rotate → tile space.
    const u = (x * cr - y * sr) * su + p.offsetU;
    const v = (x * sr + y * cr) * sv + p.offsetV;
    return sample(map, u, v);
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
    if (fall > 0) {
      const d = region.dist[v];
      if (d < fall) {
        const t = d / fall;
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
      const ang = Math.atan2(dy, dx);
      hgt = tex(ang * frame.radius, dz);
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
