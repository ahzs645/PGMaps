import { exportParts } from './export.mjs'
import { example } from './sample.mjs'
import { run } from './analyze.mjs'
import { notices } from './licenses.mjs'
// Make a single offline demo alongside the reusable ES module and declarations.
// Load the module and sample inside a worker, including when opened over file://.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const read = (path) => readFileSync(path, 'utf8')
// Classic workers avoid module imports from an opaque local-file origin.
const wasm = readFileSync('target/worker/lidar_bg.wasm').toString('base64')
const worker = `
${read('target/worker/lidar.js')}
${example}
${run}
const ready = wasm_bindgen({module_or_path: Uint8Array.from(atob('${wasm}'), c => c.charCodeAt(0))})
self.onmessage = async ({data}) => {
  try {
    await ready
    const bytes = data.file ? new Uint8Array(await data.file.arrayBuffer()) : null
    const result = run(wasm_bindgen, bytes, data.size, data.seconds)
    postMessage(result, [result.cells.buffer, result.track.buffer, result.beams.buffer])
  } catch (e) {postMessage({error: String(e)})}
}
`
const licenses = notices()
writeFileSync('dist/NOTICE.txt', licenses)
const html = read('web/index.html')
  .replace('/*CONTROLS*/', () => exportParts.toString() + '\n' + read('web/controls.js'))
  .replace('/*WORKER*/', () => JSON.stringify(worker))
  .replace('<!--NOTICES-->', () => licenses.replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
writeFileSync('dist/pgmaps-occlusion.html', html)

// PGMaps' regular Vite build uses this checked-in package without a Rust toolchain.
mkdirSync('pkg', { recursive: true })
for (const name of ['lidar.js', 'lidar.d.ts', 'lidar_bg.wasm', 'NOTICE.txt']) {
  const generated = readFileSync('dist/' + name)
  if (process.argv.includes('--check')) {
    if (!generated.equals(readFileSync('pkg/' + name))) throw Error('Rebuild ' + name + ' with npm run wasm:occlusion')
  } else writeFileSync('pkg/' + name, generated)
}
