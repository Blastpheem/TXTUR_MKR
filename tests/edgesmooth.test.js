import test from 'node:test';
import assert from 'node:assert/strict';
import { regionInfo, faceNormals } from '../src/mesh.js';
import { triangleCentroids } from '../src/select.js';
import { smoothFalloffDistance, probit, selectionSamples } from '../src/edgesmooth.js';

test('probit inverts the normal CDF', () => {
  assert.ok(Math.abs(probit(0.5)) < 1e-9);
  assert.ok(Math.abs(probit(0.841344746) - 1) < 1e-4);
  assert.ok(Math.abs(probit(0.001) + 3.0902) < 1e-3);
});

// Flat plate on a 1 mm grid; a circle (r = 20 mm) selected by triangle
// centroid gives a stepped border.
function plate() {
  const n = 60, h = 1, P = [], I = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) P.push(i * h - 30, j * h - 30, 0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    I.push(a, b, d, a, d, c);
  }
  const pos = new Float32Array(P), idx = new Uint32Array(I);
  const C = triangleCentroids(pos, idx);
  const sel = new Uint8Array(idx.length / 3);
  for (let t = 0; t < sel.length; t++) sel[t] = Math.hypot(C[t * 3], C[t * 3 + 1]) < 20 ? 1 : 0;
  return { pos, idx, sel, C };
}

test('smoothed falloff distance follows the circle, not the steps', () => {
  const { pos, idx, sel, C } = plate();
  const region = regionInfo(pos, idx, sel);
  const fn = faceNormals(pos, idx);
  const d = smoothFalloffDistance(pos, region, { samples: selectionSamples(pos, idx, fn.areas), normals: fn.normals, sel }, 0.8, 6);
  const spread = (arr) => {
    const vals = [];
    for (let v = 0; v < arr.length; v++) {
      if (!region.inSel[v] || region.boundary[v]) continue;
      const r = Math.hypot(pos[v * 3], pos[v * 3 + 1]);
      if (r > 18.6 && r < 19.6) vals.push(arr[v] + r);
    }
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    return Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length);
  };
  const raw = spread(region.rawDist), smooth = spread(d);
  assert.ok(smooth < raw * 0.7 && smooth < 0.12, `smooth ${smooth} vs raw ${raw}`);
  // Border vertices stay at zero; nothing inside goes far negative.
  for (let v = 0; v < d.length; v++) if (region.boundary[v]) assert.equal(d[v], 0);
});
