// node compare-tif.mjs <reference.tif> <page.tif> [alone.json]: cell-by-cell agreement of a
// page-made CHM GeoTIFF with a reference (lidR's p2r_1m) and, optionally, with a node-run.mts grid.
// node compare-tif.mjs <ref.tif> <page.tif> [alone.json]
import { readFileSync } from 'node:fs'
import { fromFile } from 'geotiff'
const [refPath, pagePath, alonePath] = process.argv.slice(2)
const read = async (p) => { const im = await (await fromFile(p)).getImage(); const [r] = await im.readRasters(); return { v: r, w: im.getWidth(), h: im.getHeight(), o: im.getOrigin(), comp: im.fileDirectory.Compression, pred: im.fileDirectory.Predictor } }
const ref = await read(refPath), page = await read(pagePath)
console.log('page tif', page.w, page.h, page.o, 'compression', page.comp, 'predictor', page.pred)
let alone = null
if (alonePath) { const m = JSON.parse(readFileSync(alonePath)); alone = { v: new Float32Array(readFileSync(alonePath + '.f32').buffer.slice(0)), w: m.width } }
const stat = (a, b, label) => {
  let both = 0, one = 0, exact = 0, cm = 0, sum = 0, max = 0
  for (let i = 0; i < a.length; i++) { const x = a[i], y = b[i]; if (x !== x && y !== y) continue; if (x !== x || y !== y) { one++; continue } both++; const d = Math.abs(x - y); sum += d; if (d === 0) exact++; if (d <= 0.01) cm++; if (d > max) max = d }
  console.log(label, { both, one, exact, within1cm: cm, share_exact: (exact / both).toFixed(5), mae_mm: (1000 * sum / both).toFixed(2), max: max.toFixed(2) })
}
stat(page.v, ref.v, 'page (with neighbours) vs lidR')
if (alone) stat(page.v, alone.v, 'page (with neighbours) vs page alone')
