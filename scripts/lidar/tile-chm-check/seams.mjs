// node seams.mjs <joined.tif>=<alone.json> ...: cells two tiles both fill, and how far apart the two
// tiles' heights are there, with the edges joined (the page's GeoTIFFs) and alone (node-run.mts).
import { readFileSync } from 'node:fs'
import { fromFile } from 'geotiff'
const alonePath = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')))
const joined = {}, alone = {}
for (const t of Object.keys(alonePath)) {
  const im = await (await fromFile(t)).getImage(); const [v] = await im.readRasters(); const [w, n] = im.getOrigin()
  joined[t] = { west: w, north: n, width: im.getWidth(), height: im.getHeight(), v }
  const m = JSON.parse(readFileSync(alonePath[t])); alone[t] = { ...m, v: new Float32Array(readFileSync(alonePath[t] + '.f32').buffer.slice(0)) }
}
const names = Object.keys(alonePath)
const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b]))
for (const [a, b] of pairs) for (const [label, set] of [['joined', joined], ['alone', alone]]) {
  const A = set[a], B = set[b]; let n = 0, eq = 0, sum = 0, over50 = 0, max = 0
  for (let r = 0; r < A.height; r++) { const y = A.north - r - 0.5, rb = Math.floor(B.north - y); if (rb < 0 || rb >= B.height) continue
    for (let c = 0; c < A.width; c++) { const x = A.west + c + 0.5, cb = Math.floor(x - B.west); if (cb < 0 || cb >= B.width) continue
      const p = A.v[r * A.width + c], q = B.v[rb * B.width + cb]; if (p !== p || q !== q) continue
      n++; const d = Math.abs(p - q); sum += d; if (d <= 0.01) eq++; if (d > 0.5) over50++; if (d > max) max = d } }
  console.log(a, b, label, { cells: n, within1cm: eq, over50cm: over50, mae_cm: (100 * sum / n).toFixed(1), max: max.toFixed(1) })
}
