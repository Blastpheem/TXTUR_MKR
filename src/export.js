// STL export: builds the final triangle list from the textured working mesh
// with the chosen options, checks it, and writes binary or ASCII STL.

export const UNITS = { mm: 1, cm: 0.1, m: 0.001, in: 1 / 25.4 };

/**
 * positions: Float32Array xyz per work vertex (displaced, model-local).
 * indices: Uint32Array triangles of work vertices. triSel: per-triangle selection.
 * opts: { matrix (16 numbers, column-major) | null, dropToPlate, unit, onlySelected }
 * Returns { soup: Float32Array (9 per triangle), count, bbox, indices } .
 */
export function buildExport(positions, indices, triSel, opts) {
  const nt = indices.length / 3;
  const keep = [];
  for (let t = 0; t < nt; t++) if (!opts.onlySelected || triSel[t]) keep.push(t);
  const m = opts.matrix;
  const s = UNITS[opts.unit] || 1;
  const soup = new Float32Array(keep.length * 9);
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < keep.length; i++) {
    const t = keep[i];
    for (let c = 0; c < 3; c++) {
      const v = indices[t * 3 + c] * 3;
      let x = positions[v], y = positions[v + 1], z = positions[v + 2];
      if (m) {
        const nx = m[0] * x + m[4] * y + m[8] * z + m[12];
        const ny = m[1] * x + m[5] * y + m[9] * z + m[13];
        const nz = m[2] * x + m[6] * y + m[10] * z + m[14];
        x = nx; y = ny; z = nz;
      }
      const o = i * 9 + c * 3;
      soup[o] = x; soup[o + 1] = y; soup[o + 2] = z;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  const dz = opts.dropToPlate && keep.length ? -minZ : 0;
  for (let i = 0; i < soup.length; i += 3) {
    soup[i] *= s; soup[i + 1] *= s; soup[i + 2] = (soup[i + 2] + dz) * s;
  }
  const bbox = keep.length ? { x: (maxX - minX) * s, y: (maxY - minY) * s, z: (maxZ - minZ) * s } : { x: 0, y: 0, z: 0 };
  return { soup, count: keep.length, bbox, kept: keep };
}

/** Topology check on the triangles that will be written. */
export function checkMesh(indices, kept, positions) {
  const edges = new Map();
  const nv = positions.length / 3;
  let degenerate = 0;
  for (const t of kept) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    const ux = positions[b * 3] - positions[a * 3], uy = positions[b * 3 + 1] - positions[a * 3 + 1], uz = positions[b * 3 + 2] - positions[a * 3 + 2];
    const vx = positions[c * 3] - positions[a * 3], vy = positions[c * 3 + 1] - positions[a * 3 + 1], vz = positions[c * 3 + 2] - positions[a * 3 + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-12) degenerate++;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const k = p < q ? p * nv + q : q * nv + p;
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  }
  let open = 0, nonManifold = 0;
  for (const n of edges.values()) { if (n === 1) open++; else if (n > 2) nonManifold++; }
  return { open, nonManifold, degenerate, watertight: open === 0 && nonManifold === 0 };
}

function faceNormal(s, o) {
  const ux = s[o + 3] - s[o], uy = s[o + 4] - s[o + 1], uz = s[o + 5] - s[o + 2];
  const vx = s[o + 6] - s[o], vy = s[o + 7] - s[o + 1], vz = s[o + 8] - s[o + 2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

export function writeBinarySTL(soup, header = 'TXTUR_MKR textured STL') {
  const n = soup.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const h = new TextEncoder().encode(header.slice(0, 80));
  new Uint8Array(buf, 0, h.length).set(h);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let t = 0; t < n; t++) {
    const nrm = faceNormal(soup, t * 9);
    dv.setFloat32(o, nrm[0], true); dv.setFloat32(o + 4, nrm[1], true); dv.setFloat32(o + 8, nrm[2], true);
    for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, soup[t * 9 + k], true);
    o += 50;
  }
  return new Uint8Array(buf);
}

export function writeAsciiSTL(soup, name = 'txtur_mkr') {
  const n = soup.length / 9;
  const f = (x) => x.toExponential(6);
  const parts = [`solid ${name}\n`];
  for (let t = 0; t < n; t++) {
    const o = t * 9, nrm = faceNormal(soup, o);
    parts.push(`facet normal ${f(nrm[0])} ${f(nrm[1])} ${f(nrm[2])}\n outer loop\n` +
      `  vertex ${f(soup[o])} ${f(soup[o + 1])} ${f(soup[o + 2])}\n` +
      `  vertex ${f(soup[o + 3])} ${f(soup[o + 4])} ${f(soup[o + 5])}\n` +
      `  vertex ${f(soup[o + 6])} ${f(soup[o + 7])} ${f(soup[o + 8])}\n endloop\nendfacet\n`);
  }
  parts.push(`endsolid ${name}\n`);
  return new TextEncoder().encode(parts.join(''));
}

/** Estimated file size in bytes. */
export function estimateSize(count, ascii) { return ascii ? 84 + count * 250 : 84 + count * 50; }
