/* global console, process */
// Where each WMS gallery layer starts to draw. DataBC's styles are blank outside the scales they were made for, so a
// layer's `minZoom` can promise a map that stays empty. From the layer's `preview`, where it is known to draw, this
// steps out a zoom at a time in every style until the picture is blank: the wider view holds all the nearer one did,
// so a blank is the style's limit and not a place without data.
//   node scripts/layer-gallery/check-zooms.mjs [--write] [id…]
// `--write` raises a `minZoom` to the first zoom the layer's first style draws at. It never lowers one: large layers
// start late on purpose (docs/layer-gallery.md).
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { picture } from './databc-picture.mjs'

const FOLDER = 'src/lib/layerGallery/sources'
const write = process.argv.includes('--write')
const asked = process.argv.slice(2).filter((word) => !word.startsWith('--'))

/** Pixels with anything drawn in them, or null when the service did not answer. */
async function drawn(access, [lon, lat], zoom, style) {
  const shot = await picture(access, lon, lat, zoom, style)
  if (!shot) return null
  let count = 0
  for (let i = 3; i < shot.data.length; i += 4) if (shot.data[i] > 0) count++
  return count
}

/** The furthest-out zoom a style draws at, from `from` down to `to`; null when it is blank or unanswered at `from`. */
async function firstZoom(access, at, from, to, style) {
  const counts = []
  let first = null
  for (let zoom = from; zoom >= to; zoom--) {
    const count = await drawn(access, at, zoom, style)
    counts.unshift(`${zoom}:${count ?? 'no answer'}`)
    if (count === null) return { first: null, counts }
    if (!count) break
    first = zoom
  }
  return { first, counts }
}

const work = []
for (const name of (await readdir(FOLDER)).filter((file) => file.endsWith('.json'))) {
  const text = await readFile(join(FOLDER, name), 'utf8')
  const layer = JSON.parse(text)
  if (layer.access.kind === 'wms' && layer.preview && (!asked.length || asked.includes(layer.id)))
    work.push({ name, text, layer })
}

async function run() {
  for (let job = work.shift(); job; job = work.shift()) {
    const { name, text, layer } = job
    const { access, preview } = layer
    const found = []
    for (const style of access.styles)
      found.push({ style, ...(await firstZoom(access, preview.at, preview.zoom, access.minZoom, style.id)) })
    const first = found[0].first
    const verdict = first === null ? 'UNKNOWN' : first > access.minZoom ? `RAISE ${access.minZoom} -> ${first}` : 'ok'
    console.log(`${layer.id}: ${verdict}`)
    for (const { style, first: zoom, counts } of found)
      if (verdict !== 'ok' || zoom !== first)
        console.log(`    ${style.id || '(default)'} ${style.label}: from ${zoom ?? 'nowhere'} [${counts.join(' ')}]`)
    if (write && first > access.minZoom)
      await writeFile(join(FOLDER, name), text.replace(`"minZoom": ${access.minZoom}`, `"minZoom": ${first}`))
  }
}
await Promise.all(Array.from({ length: 4 }, run))
