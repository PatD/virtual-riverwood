// The village is built and painted in memory, then copied to the graphics card.
// Nothing reads the originals after that, so they are let go chunk by chunk as
// each copy is made. The price: if the graphics card resets, there is nothing
// left to send again, so the page reloads (see main.js).

const EMPTY = new Map(); // typed array class -> one shared empty array

/** Drop a geometry's arrays once each has been uploaded. Only for shapes that never change. */
export function freeGeometry(geo) {
  for (const a of [...Object.values(geo.attributes), geo.index]) {
    if (!a?.onUpload) continue;
    a.onUpload(function () {
      const T = this.array.constructor;
      if (!EMPTY.has(T)) EMPTY.set(T, new T(0));
      this.array = EMPTY.get(T);
    });
  }
}

/** Drop a painted texture's canvas once it has been uploaded. Copies of the texture share the upload. */
export function freeTexture(tex) {
  tex.onUpdate = () => {
    tex.onUpdate = null;
    const c = tex.source.data;
    if (!c?.getContext) return;
    tex.source.data = { width: c.width, height: c.height };
    c.width = c.height = 0;
  };
}

const MAPS = ['map', 'normalMap', 'roughnessMap', 'bumpMap'];

/** Free everything static under these objects after upload: ordinary meshes and their painted textures. */
export function freeAfterUpload(...roots) {
  const geos = new Set(), texs = new Set();
  for (const root of roots) root?.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    geos.add(o.geometry);
    for (const m of [].concat(o.material)) for (const k of MAPS) if (m[k]?.isCanvasTexture) texs.add(m[k]);
  });
  geos.forEach(freeGeometry);
  texs.forEach(freeTexture);
  return { geometries: geos.size, textures: texs.size };
}
