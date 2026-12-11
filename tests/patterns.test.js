import test from 'node:test';
import assert from 'node:assert/strict';
import { packMap, unpackMap, patternZip, patternFromZip } from '../src/patterns.js';

test('pattern zip round trip', async () => {
  const data = new Float32Array(12).map((_, i) => i / 11);
  const map = packMap({ w: 4, h: 3, data });
  const p = { name: 'Knurl fine', label: 'Preset: knurl', settings: { scale: 4, invert: true }, map, preview: null, thumb: null, created: 1 };
  const blob = patternZip(p);
  const back = patternFromZip(await blob.arrayBuffer());
  assert.equal(back.name, 'Knurl fine');
  assert.deepEqual(back.settings, { scale: 4, invert: true });
  const m = unpackMap(back.map);
  assert.equal(m.w, 4); assert.equal(m.h, 3);
  for (let i = 0; i < 12; i++) assert.ok(Math.abs(m.data[i] - data[i]) < 1e-4);
});
