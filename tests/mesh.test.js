import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weld, detectSurfaces, subdivide, regionInfo, faceNormals } from '../src/mesh.js';
import { preset, processHeight, analyze, sample } from '../src/texture.js';
import { displace, projectionFrame } from '../src/displace.js';

// 20 mm cube as a triangle soup (outward CCW winding).
function cubeSoup(s = 20) {
  const v = [[0,0,0],[s,0,0],[s,s,0],[0,s,0],[0,0,s],[s,0,s],[s,s,s],[0,s,s]];
  const f = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  return new Float32Array(f.flatMap((t) => t.flatMap((i) => v[i])));
}

function edgeUse(indices) {
  const m = new Map();
  for (let t = 0; t < indices.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e], b = indices[t + (e + 1) % 3];
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      m.set(k, (m.get(k) || 0) + 1);
    }
  return m;
}

test('weld and surface detection on a cube', () => {
  const { positions, indices } = weld(cubeSoup());
  assert.equal(positions.length / 3, 8);
  assert.equal(indices.length / 3, 12);
  const { count } = detectSurfaces(positions, indices, 30);
  assert.equal(count, 6);
});

test('subdivision stays watertight and refines only the selection', () => {
  const { positions, indices } = weld(cubeSoup());
  const { surfaceOf } = detectSurfaces(positions, indices, 30);
  const top = surfaceOf[2];
  const triSel = Uint8Array.from(surfaceOf, (s) => (s === top ? 1 : 0));
  const out = subdivide(positions, indices, triSel, surfaceOf, 1.0);
  for (const c of edgeUse(out.indices).values()) assert.equal(c, 2, 'every edge shared by exactly two triangles');
  // All selected edges are short enough.
  for (let t = 0; t < out.indices.length / 3; t++) {
    if (!out.triSel[t]) continue;
    for (let e = 0; e < 3; e++) {
      const a = out.indices[t * 3 + e], b = out.indices[t * 3 + (e + 1) % 3];
      const d = Math.hypot(out.positions[a*3]-out.positions[b*3], out.positions[a*3+1]-out.positions[b*3+1], out.positions[a*3+2]-out.positions[b*3+2]);
      assert.ok(d <= 1.0 + 1e-9);
    }
  }
  assert.ok(out.indices.length / 3 > 500);
});

test('displacement moves only interior selected vertices, along +Z on the top face', () => {
  const { positions, indices } = weld(cubeSoup());
  const { surfaceOf } = detectSurfaces(positions, indices, 30);
  const top = surfaceOf[2];
  const triSel = Uint8Array.from(surfaceOf, (s) => (s === top ? 1 : 0));
  const m = subdivide(positions, indices, triSel, surfaceOf, 0.5);
  const region = regionInfo(m.positions, m.indices, m.triSel);
  const frame = projectionFrame(m.positions, region);
  const map = processHeight(preset('dots', 128), { black: 0, white: 1, gamma: 1 });
  const out = new Float32Array(m.positions.length);
  const p = { scale: 5, aspect: 1, rotation: 15, offsetU: 0, offsetV: 0, height: 1, midlevel: 0, falloff: 2, falloffCurve: 'smooth', projection: 'triplanar', blendSharpness: 4 };
  displace(out, m.positions, region, frame, map, p);
  let moved = 0, maxDz = 0;
  for (let v = 0; v < out.length / 3; v++) {
    const dx = out[v*3] - m.positions[v*3], dy = out[v*3+1] - m.positions[v*3+1], dz = out[v*3+2] - m.positions[v*3+2];
    if (!region.inSel[v] || region.boundary[v]) assert.equal(Math.hypot(dx, dy, dz), 0);
    else {
      assert.ok(Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6 && dz >= -1e-6);
      if (dz > 1e-4) moved++;
      maxDz = Math.max(maxDz, dz);
      // Falloff: within 2 mm of the edge the displacement is reduced.
      if (region.dist[v] < 0.5) assert.ok(dz < 0.2);
    }
  }
  assert.ok(moved > 100);
  assert.ok(maxDz > 0.8 && maxDz <= 1.0001);
});

test('texture analysis finds the repeat period of a striped preset', () => {
  const a = analyze(preset('stripes', 256));
  assert.equal(a.tileable, 'good');
  assert.ok(Math.abs(a.x.period - 25.6) <= 1.5, `period ${a.x.period}`);
  assert.ok(sample(preset('stripes', 256), 0.3, 0.7) >= 0);
});

import { makeSeamless } from '../src/texture.js';
test('smart tiling removes the seam of a non-tileable image', () => {
  const w = 200, h = 120, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = (x / w) * 0.7 + (y / h) * 0.3; // ramp: big seam
  const raw = { data: d, w, h };
  assert.equal(analyze(raw).tileable, 'poor');
  const s = makeSeamless(raw, 0.2);
  assert.equal(analyze(s).tileable, 'good');
});

test('auto projection detects a cylinder wall and its axis', () => {
  const soup = [];
  const n = 64, r = 10, H = 30;
  for (let i = 0; i < n; i++) {
    const a0 = (2 * Math.PI * i) / n, a1 = (2 * Math.PI * (i + 1)) / n;
    // Cylinder along X.
    const p = (a, z) => [z, r * Math.cos(a), r * Math.sin(a)];
    soup.push(...p(a0, 0), ...p(a1, 0), ...p(a1, H), ...p(a0, 0), ...p(a1, H), ...p(a0, H));
  }
  const { positions, indices } = weld(new Float32Array(soup));
  const triSel = new Uint8Array(indices.length / 3).fill(1);
  const region = regionInfo(positions, indices, triSel);
  const f = projectionFrame(positions, region);
  assert.equal(f.shape, 'cylindrical');
  assert.ok(Math.abs(Math.abs(f.axis[0]) - 1) < 1e-3);
  assert.ok(Math.abs(f.radius - r) < 0.2);
});

import { greyFromPixels, downsampleArea, buildPyramid, sampleCubic } from '../src/texture.js';
test('16-bit pixels keep full precision; area downsample and pyramid average correctly', () => {
  const w = 8, h = 4, d = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = i * 1000 + 1;
  const g = greyFromPixels(d, w, h, 1, 65535);
  assert.ok(Math.abs(g.data[1] - 1001 / 65535) < 1e-7);
  const ds = downsampleArea(g, 4);
  assert.equal(ds.w, 4); assert.equal(ds.h, 2);
  assert.ok(Math.abs(ds.data[0] - (g.data[0] + g.data[1] + g.data[8] + g.data[9]) / 4) < 1e-6);
  const big = preset('noise', 64);
  const pyr = buildPyramid(big);
  assert.equal(pyr[1].w, 32);
  const mean = (m) => m.data.reduce((a, b) => a + b, 0) / m.data.length;
  assert.ok(Math.abs(mean(pyr[0]) - mean(pyr[2])) < 1e-4);
  // Bicubic reproduces pixel centres exactly.
  const x = 10, y = 20;
  assert.ok(Math.abs(sampleCubic(big, (x + 0.5) / 64, 1 - (y + 0.5) / 64) - big.data[y * 64 + x]) < 1e-6);
});

import { makeTiler } from '../src/tiling.js';
test('tiling: offsets shift rows, overlap blends continuously, mirror is seamless', () => {
  // Ramp image: value = x (not tileable: jumps from 1 to 0 at tile edges).
  const w = 64, h = 64, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = (x + 0.5) / w;
  const map = { data: d, w, h };
  const plain = makeTiler(map, {}, false);
  const brick = makeTiler(map, { tileOffset: 0.5 }, false);
  // Row 1 (v in [1,2)) is shifted by half a tile.
  assert.ok(Math.abs(brick(0.25, 1.5) - plain(0.75, 1.5)) < 1e-6);
  assert.ok(Math.abs(brick(0.25, 0.5) - plain(0.25, 0.5)) < 1e-6);
  // Without overlap there is a jump at the tile edge; with overlap it is smooth.
  const jump = (f) => { let m = 0; for (let u = 0.9; u < 1.1; u += 0.001) m = Math.max(m, Math.abs(f(u + 0.001, 0.5) - f(u, 0.5))); return m; };
  assert.ok(jump(plain) > 0.05);
  assert.ok(jump(makeTiler(map, { overlap: 0.2 }, false)) < 0.02);
  assert.ok(jump(makeTiler(map, { mirror: true }, false)) < 0.02);
});

import { editHeight, prepareTile, cropMap, refinePeriod } from '../src/texture.js';
test('pipeline: height map edits come first, seam blend only in the tiling stage', () => {
  const raw = preset('stripes', 200);
  const edited = editHeight(raw, { cropL: 0.1, cropR: 0.1, invert: true });
  assert.equal(edited.w, 160);
  assert.ok(Math.abs(edited.data[0] - (1 - raw.data[20])) < 1e-6);
  assert.equal(prepareTile(edited, { seamless: false }), edited);
  assert.ok(prepareTile(edited, { seamless: true, seamBlend: 0.1 }).w < 160);
  assert.equal(cropMap(raw).w, 200);
  assert.equal(refinePeriod(raw, 18, false), 20);
});

import { triangleAdjacency, triangleCentroids, dilateByDistance } from '../src/select.js';
test('dilateByDistance grows a selection by surface distance and respects sharp edges', () => {
  const { positions, indices } = weld(cubeSoup());
  const { surfaceOf } = detectSurfaces(positions, indices, 30);
  const all = new Uint8Array(indices.length / 3).fill(1);
  const r = subdivide(positions, indices, all, surfaceOf, 1);
  const top = r.triSurf[r.triSurf.length - 1];
  const sel = Uint8Array.from(r.triSurf, (s) => (s === top ? 1 : 0));
  const adj = triangleAdjacency(r.indices, r.positions.length / 3);
  const C = triangleCentroids(r.positions, r.indices);
  const N = faceNormals(r.positions, r.indices).normals;
  const count = (a) => a.reduce((n, x) => n + x, 0);
  assert.equal(count(dilateByDistance(sel, adj, C, N, 3, 30)), count(sel));
  const grown = dilateByDistance(sel, adj, C, N, 3, null);
  assert.ok(count(grown) > count(sel));
  assert.ok(count(grown) < sel.length);
});
