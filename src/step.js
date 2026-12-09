// STEP (.step / .stp) import through OpenCascade compiled to WebAssembly
// (occt-import-js). Loaded only when a STEP file is opened.
let occtPromise = null;

function loadOcct() {
  if (!occtPromise) {
    occtPromise = (async () => {
      const [mod, wasm] = await Promise.all([
        import('occt-import-js'),
        import('occt-import-js/dist/occt-import-js.wasm?url'),
      ]);
      const init = mod.default || mod;
      return init({ locateFile: () => wasm.default });
    })();
    occtPromise.catch(() => { occtPromise = null; });
  }
  return occtPromise;
}

/**
 * Tessellate a STEP file.
 * quality: { linear (mm, max distance between mesh and true surface),
 *            angular (degrees, max angle between neighbouring facets) }
 * Returns { soup: Float32Array (9 floats per triangle), faceOf: Int32Array
 * (B-rep face id per triangle), faces, solids }.
 */
export async function readStep(bytes, quality) {
  const occt = await loadOcct();
  const r = occt.ReadStepFile(bytes, {
    linearUnit: 'millimeter',
    linearDeflectionType: 'absolute_value',
    linearDeflection: quality.linear,
    angularDeflection: (quality.angular * Math.PI) / 180,
  });
  if (!r || !r.success) throw new Error('The STEP file could not be read');
  let nt = 0;
  for (const m of r.meshes) nt += m.index.array.length / 3;
  if (!nt) throw new Error('The STEP file contains no solid or surface geometry');
  const soup = new Float32Array(nt * 9);
  const faceOf = new Int32Array(nt);
  let t = 0, faceBase = 0;
  for (const m of r.meshes) {
    const P = m.attributes.position.array, I = m.index.array;
    const mt = I.length / 3;
    const local = new Int32Array(mt).fill(-1);
    m.brep_faces.forEach((f, k) => { for (let i = f.first; i <= f.last; i++) local[i] = k; });
    for (let i = 0; i < mt; i++) {
      for (let c = 0; c < 3; c++) {
        const v = I[i * 3 + c] * 3;
        soup[t * 9 + c * 3] = P[v]; soup[t * 9 + c * 3 + 1] = P[v + 1]; soup[t * 9 + c * 3 + 2] = P[v + 2];
      }
      faceOf[t] = local[i] >= 0 ? faceBase + local[i] : faceBase + m.brep_faces.length;
      t++;
    }
    faceBase += m.brep_faces.length + 1;
  }
  return { soup, faceOf, faces: r.meshes.reduce((n, m) => n + m.brep_faces.length, 0), solids: r.meshes.length };
}
