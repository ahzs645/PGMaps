// Build the same dev page as a single local file. No separate worker,
// service worker, data server or film file is needed to open it.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import react from '@vitejs/plugin-react'

const root = fileURLToPath(new URL('../../', import.meta.url))
const fromRoot = (rel) => path.resolve(root, rel)
const destination = path.resolve(process.argv[2] || 'Michael-Simulator.html')
if (!destination.toLowerCase().endsWith('.html')) throw Error('Output path must end with .html')

const built = await build({
  root,
  configFile: false,
  envFile: false,
  publicDir: false,
  base: '/',
  plugins: [react()],
  define: { 'import.meta.env.VITE_MICHAEL_PORTABLE': JSON.stringify('true') },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: [
      { find: '@', replacement: fromRoot('src') },
      { find: /^maplibre-gl$/, replacement: fromRoot('src/lib/maplibre-gl-entry.ts') },
    ],
  },
  build: {
    write: false,
    assetsInlineLimit: Infinity,
    target: 'es2022',
    cssCodeSplit: false,
    license: { fileName: 'notices.md' },
    modulePreload: false,
    rolldownOptions: {
      input: fromRoot('scripts/michael-simulator/portable.tsx'),
      output: { format: 'es', codeSplitting: false },
    },
  },
})
const files = built.output
const script = files.find((file) => file.type === 'chunk' && file.isEntry)
const style = files.find((file) => file.fileName.endsWith('.css'))
const notices = files.find((file) => file.fileName === 'notices.md')
const workers = files.filter((file) => file.type === 'asset' && file.fileName.endsWith('.js'))
if (!script || !style || !notices || files.length !== 3 + workers.length) {
  throw Error('Expected script, stylesheet and notices. Got ' + files.map((f) => f.fileName).join(', '))
}
const licence = await readFile(fromRoot('LICENSE'), 'utf8')
const font = await readFile(fromRoot('src/pages/dev-michael-simulator/fonts/Barlow-OFL.txt'), 'utf8')
const plantNotices = await Promise.all(
  ['LICENSE-TreeGen.txt', 'DemoForest1-LICENSE.txt', 'Field-references.md', 'LICENSE-Three.txt'].map((name) =>
    readFile(fromRoot('public/licenses/treegen/' + name), 'utf8'),
  ),
)
const gear = await Promise.all(
  [
    'michael-camp/Field-references.md',
    'michael-camp/CC0-1.0.txt',
    'michael-vehicle/Field-references.md',
    'michael-transfer/Field-references.md',
    'michael-roads/Field-references.md',
  ].map((name) => readFile(fromRoot('public/licenses/' + name), 'utf8')),
)
const credits = [licence, font, ...plantNotices, ...gear, notices.source]
  .join('\n')
  .replace(/<\/script/gi, '<\\/script')
let code = script.code.replace(/<\/script/gi, '<\\/script')
// Toolkit workers created with new Worker(new URL(...)) remain separate
// assets even with an infinite assetsInlineLimit. Give each a self-contained URL.
for (const worker of workers) {
  const data = 'data:text/javascript;base64,' + Buffer.from(worker.source).toString('base64')
  code = code.replaceAll('/' + worker.fileName, data)
  if (code.includes(worker.fileName)) throw Error('Unresolved worker ' + worker.fileName)
}
const html =
  `<!doctype html>
<html lang="en" class="dark"><head><meta charset="utf-8">
<title>Michael Simulator · PGMaps</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#151919">
<style>` +
  style.source +
  `
html,body,#root{margin:0;width:100%;height:100%;overflow:hidden;background:#151919}
</style></head>
<body><div id="root"><noscript>Enable JavaScript to play Michael Simulator.</noscript></div>
<script type="text/plain" id="licences">` +
  credits +
  `</script>
<script type="module">` +
  code +
  `</script></body></html>`
await writeFile(destination, html)
console.log(destination, Buffer.byteLength(html), 'bytes')
