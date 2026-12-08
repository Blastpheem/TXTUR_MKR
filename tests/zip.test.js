import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipStore } from '../src/zip.js';

test('zipStore output is a valid zip', async () => {
  const data = new Uint8Array(1000).map((_, i) => i % 251);
  const blob = zipStore([{ name: 'a.stl', data }]);
  const f = path.join(os.tmpdir(), 'txtur-test.zip');
  fs.writeFileSync(f, Buffer.from(await blob.arrayBuffer()));
  const out = execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.read("a.stl")))', f], { encoding: 'utf8' });
  assert.equal(out.trim(), 'None 1000');
});
