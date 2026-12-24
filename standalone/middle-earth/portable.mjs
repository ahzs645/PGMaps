// Make an offline, private review copy of the Vite build, with no local server.
import { URL } from 'node:url'
import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const dir = new URL('./dist/', import.meta.url)
const read = (path) => readFile(new URL(path.replace(/^\//, ''), dir))
const mime = {
  png: 'image/png',
  webp: 'image/webp',
  woff2: 'font/woff2',
  jpg: 'image/jpeg',
  json: 'application/json',
  svg: 'image/svg+xml',
}
const data = async (name) => 'data:' + mime[name.split('.').pop()] + ';base64,' + (await read(name)).toString('base64')
const sources = JSON.parse(await read('sources.json'))
const files = {}
for (const name of [
  'atlas.json',
  'overview.png',
  'detail.webp',
  'WynnFine.woff2',
  'sources.json',
  'paper.jpg',
  'relief.png',
  'woods.png',
  'WynnBook.woff2',
  'WynnBold.woff2',
  'WynnUprightBook.woff2',
  'WynnUprightBold.woff2',
  'WynnUprightFine.woff2',
  'plate.svg',
  ...sources.groups.flatMap((g) => g.items.map((i) => i.id + '.jpg')),
]) {
  // The survey is two thirds smaller compressed, so there is less text to
  // parse before the first paint. `getJson` inflates it.
  files['/' + name] =
    name === 'atlas.json'
      ? 'data:application/gzip;base64,' + gzipSync(await read(name), { level: 9 }).toString('base64')
      : await data(name)
}
let html = (await read('index.html')).toString()
const script = html.match(/<script [^>]*src="([^"]+\.js)"[^>]*><\/script>/)
const css = html.match(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/)
let styles = (await read(css[1])).toString()
for (const match of styles.matchAll(/url\(["']?(\/[^)"']+\.(?:woff2|jpg))["']?\)/g)) {
  styles = styles.replace(match[0], 'url(' + (await data(match[1])) + ')')
}
const js = (await read(script[1])).toString().replace(/<\/script/gi, '<\\/script')
html = html
  .replace(script[0], '')
  .replace(css[0], () => '<style>' + styles + '</style>')
  .replace(/<link rel="preload"[^>]+>/, '')
  .replace('src="/plate.svg"', 'src="' + files['/plate.svg'] + '"')
  .replace(
    '</body>',
    () =>
      `<script type="application/json" id="atlas-assets">${JSON.stringify(files)}</script><script type="module">${js}</script></body>`,
  )
await writeFile(new URL('Middle-earth.html', dir), html)
