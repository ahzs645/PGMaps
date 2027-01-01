/**
 * Export the PGMaps explorer as a local file for field review. All plot data, worker
 * code and styles travel together. Deliberately keep this out of the public build.
 */
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { Buffer } from 'node:buffer'
import { log } from 'node:console'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'
import { portablePlots, usedBlocks } from './viewer_assets.mjs'
import { viewerNotices } from './viewer_notices.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const destination = path.resolve(root, 'dist-lidar-local', 'PGMaps-LiDAR.html')
const notices = viewerNotices(root)

const dataBlocks = new Map()

const output = await build({
  configFile: false,
  root,
  publicDir: false,
  plugins: [react(), portablePlots(root, dataBlocks), notices.plugin()],
  worker: { plugins: () => [notices.plugin()] },
  resolve: {
    alias: [
      { find: '@', replacement: path.join(root, 'src') },
      // Match the app's MapLibre 6 setup. Library mode inlines the entry's worker ?url.
      { find: /^maplibre-gl$/, replacement: path.join(root, 'src/lib/maplibre-gl-entry.ts') },
    ],
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    sourcemap: false,
    minify: true,
    cssCodeSplit: false,
    reportCompressedSize: false,
    modulePreload: false,
    // Library mode inlines remaining assets such as WASM codecs.
    lib: {
      entry: path.join(root, 'lidar-preview/explorer.tsx'),
      // The bundled map loader uses import.meta.url to construct an optional worker.
      formats: ['es'],
      name: 'PGMapsLidar',
    },
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const files = [output].flat().flatMap((bundle) => bundle.output)
const styles = files.filter((f) => f.fileName.endsWith('.css'))
const workers = files.filter((f) => f.type === 'asset' && /\.worker[-.].*\.js$/.test(f.fileName))
const scripts = files.filter((f) => f.type === 'chunk')
if (!styles.length || scripts.length !== 1 || files.length !== scripts.length + styles.length + workers.length)
  throw Error('The explorer must be self-contained. Check emitted assets: ' + files.map((f) => f.fileName).join(', '))
const css = styles
  .map((f) => f.source)
  .join('\n')
  .replace(/<\/style/gi, '<\\/style')
let code = scripts[0].code
for (const worker of workers) {
  const uri = 'data:text/javascript;base64,' + Buffer.from(worker.source).toString('base64')
  code = code
    .replaceAll('./' + worker.fileName, uri)
    .replaceAll('/' + worker.fileName, uri)
    .replaceAll(worker.fileName, uri)
}
const js = code.replace(/<\/script/gi, '<\\/script')
const html = [
  '<!doctype html><html lang="en-CA"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<link rel="icon" href="data:,"><title>PGMaps · LiDAR explorer</title>',
  '<style>',
  css,
  '\n#root{display:flex;flex-direction:column;height:100vh;height:100dvh}</style>',
  '</head><body><div id="root"><p style="margin:auto">Opening PGMaps LiDAR explorer…</p></div>',
  ...usedBlocks(dataBlocks, js),
  notices.html(),
  '<script type="module">',
  js,
  '</script></body></html>',
].join('')
await mkdir(path.dirname(destination), { recursive: true })
await writeFile(destination, html, { mode: 0o600 })
log('Saved ' + destination + ' (' + (Buffer.byteLength(html) / 2 ** 20).toFixed(1) + ' MiB).')
