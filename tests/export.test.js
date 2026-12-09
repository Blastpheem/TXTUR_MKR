import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, checkMesh, writeBinarySTL, writeAsciiSTL } from '../src/export.js';

// Tetrahedron
const P = new Float32Array([0, 0, 1, 10, 0, 1, 0, 10, 1, 0, 0, 11]);
const I = new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]);
const sel = new Uint8Array([1, 0, 0, 0]);

test('export options: units, drop to plate, selection only, check, writers', () => {
  const all = buildExport(P, I, sel, { matrix: null, dropToPlate: true, unit: 'in', onlySelected: false });
  assert.equal(all.count, 4);
  assert.ok(Math.abs(all.bbox.z - 10 / 25.4) < 1e-6);
  assert.equal(Math.min(...all.soup.filter((_, i) => i % 3 === 2)), 0);
  assert.equal(checkMesh(I, all.kept, P).watertight, true);
  const part = buildExport(P, I, sel, { matrix: null, dropToPlate: false, unit: 'mm', onlySelected: true });
  assert.equal(part.count, 1);
  assert.equal(checkMesh(I, part.kept, P).open, 3);
  const bin = writeBinarySTL(all.soup);
  assert.equal(bin.length, 84 + 4 * 50);
  assert.equal(new DataView(bin.buffer).getUint32(80, true), 4);
  const txt = new TextDecoder().decode(writeAsciiSTL(all.soup));
  assert.equal((txt.match(/facet normal/g) || []).length, 4);
  assert.equal((txt.match(/endloop/g) || []).length, 4);
  assert.ok(!txt.includes('outer loop\nendfacet'));
});
