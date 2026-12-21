// One captured release only. No requests, headers, application bundles or analytics
// are copied to the viewer. Keep all third-party data out of PGMaps' public tree.
import { Buffer } from 'node:buffer'
import process from 'node:process'
import console from 'node:console'
import { URL } from 'node:url'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const [, , har, inkFile] = process.argv
if (!har) throw Error('Usage: npm run middle-earth:prepare -- path/to/joshpuckett.me.har [ink.json]')
const { log } = JSON.parse(await readFile(har, 'utf8'))
const base = 'https://joshpuckett.me'
const files = new Map()
for (const { request, response } of log.entries) {
  const url = new URL(request.url)
  const { text, encoding } = response.content
  if (url.origin !== base || !text || response.status !== 200) continue
  files.set(
    url.pathname + ':' + response.content.mimeType,
    Buffer.from(text, encoding === 'base64' ? 'base64' : 'utf8'),
  )
}
function asset(pattern) {
  const match = [...files].find(([key]) => pattern.test(key))
  if (!match) throw Error('Missing captured response for ' + pattern)
  return match[1]
}
function pinned(bytes, hash) {
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Unrecognized Middle-earth release. No code from this file will be run.')
  return bytes.toString()
}
const chunk = pinned(asset(/\/2lp1c45pz5nl5\.js:/), '45004122e37a651c17dce438cbba9b3a21c3baef758d572c16b99ac761da2cac')
const drawingStyles = pinned(
  asset(/\/0ior-w0qn6j8t\.js:/),
  '64794fc0fd056775f16c8f39299964f055804ae45ff85298d6d74394ef07b5a2',
)
const page = pinned(
  asset(/^\/middle-earth:text\/html/),
  '5e7229cd263d52ca85213df336ed87bfd5b2bee8256bd6a95ecf80ec82128b6e',
)
const credits = pinned(
  asset(/^\/middle-earth\/colophon:text\/x-component/),
  '07c78437c9baad87a59df167cb636f30583d834efcb478228caa6b9369507796',
)
if (!inkFile) http.setGlobalProxyFromEnv?.()
const ink = inkFile
  ? await readFile(inkFile)
  : Buffer.from(await (await globalThis.fetch(base + '/middle-earth/ink.json')).arrayBuffer())
pinned(ink, '8f7d0cee0e170de140320a000e91775310dc50dd770541dfe3246308822da46d')

// The stop lists and chapter tracks are computed, not JSON responses. Run just
// the pinned release's data initializers in an empty offline browser context.
// The module identifiers and export point are specific to the digest above.
async function extract() {
  const browser = await chromium.launch({
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    // The offline terrain engraver uses WebGL2 during preparation only.
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  try {
    const tab = await browser.newPage({
      offline: true,
      // Bake settled engraving styles, skipping the 280 ms crossfade between zooms.
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    await tab.route('**/*', (route) => route.abort())
    await tab.addScriptTag({
      content: chunk.replace(
        'var hX=e.i(455998);',
        'window.catalog = {Survey:ln,Sheet:eG,contours:ag,styles:eK,engrave:tI,tree:o7,woods:oF,forest:oE,random:eb,features:eu, journeys:ep, books:hJ, drawings:eM(), picks:ec.PICKS,glossary:Object.fromEntries(aq)};return;',
      ),
    })
    await tab.addScriptTag({ content: drawingStyles })
    return await tab.evaluate(({ paths, unit }) => {
      const [, ...modules] = globalThis.TURBOPACK[0]
      function load(id) {
        // The contours and pen settings share one module factory in this release.
        if (id === 495916 || id === 376924) {
          const definitions = globalThis.TURBOPACK[1]
          const settings = {}
          definitions[definitions.indexOf(495916) + 1]({
            s: (list, exportId) => {
              if (exportId === id) for (let i = 0; i < list.length; i += 3) settings[list[i]] = list[i + 2]
            },
          })
          return settings
        }
        const index = modules.indexOf(id)
        // No React, workers or runtime style modules are needed for this export.
        if (index < 0 || id === 861193) return new Proxy({}, { get: (_target, _key, proxy) => proxy })
        let exports = {}
        modules[index + 1]({
          i: load,
          r: load,
          v: (value) => {
            exports = value
          },
          s: (list) => {
            for (let i = 0; i < list.length; i += 3) exports[list[i]] = list[i + 2]
          },
        })
        return exports
      }
      load(545452)
      const { features, journeys, books, drawings, picks, glossary } = globalThis.catalog
      const landmarks = drawings.map(({ id, name, at, variants, place, zMin, zMax, scale, grow }) => ({
        id,
        name,
        at,
        place,
        zMin,
        zMax,
        scale,
        grow,
        svg: (variants.find((v) => v.id === picks[id]) ?? variants[0]).svg,
      }))
      const volumes = books.map(({ book }) => {
        const { id, short, title, chapters, story } = book
        return {
          id,
          short,
          title,
          chapters: chapters.map((chapter) => {
            const { n } = chapter
            function castAt(time) {
              const cast = []
              for (const person of story.people) {
                const { at, seen } = story.whereIs(person.id, time)
                if (!seen) continue
                let group = cast.find(
                  (g) => !g.apart && !person.apart && Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) < 0.15,
                )
                if (!group) {
                  group = { at, apart: person.apart, ids: [] }
                  cast.push(group)
                }
                group.ids.push(person.id)
              }
              return cast.map(({ at, ids }) => ({
                at,
                ids,
                name: story.partyName(ids),
              }))
            }
            const legs = story.legs.filter((l) => !l.hidden && !l.jump && l.t0 >= n - 1 && l.t1 <= n)
            const times = [...new Set([n - 1, ...legs.flatMap((l) => [l.t0, l.t1])])]
              .filter((t) => t < n)
              .sort((a, b) => a - b)
            return {
              ...chapter,
              box: story.chapterBox(n),
              roadLength: story.chapterRoad(n),
              limit: story.maxZoom[n] ?? 22,
              scene: story.scenes[n],
              cast: castAt(n),
              groups: times.map((t, i) => ({
                t,
                cast: castAt((t + (times[i + 1] ?? n)) / 2),
              })),
              legs: legs.map(({ who, t0, t1, pts, by, far }) => ({
                who,
                t0,
                t1,
                pts,
                by,
                far,
              })),
            }
          }),
        }
      })
      // These outlines are identified by path number in the pinned survey.
      // Bake the engraving at four detail levels once, away from the viewer's
      // animation loop. The first row is for distant ranges.
      const outlines = [
        153, 173, 177, 209, 334, 371, 529, 581, 1391, 1436, 1489, 1596, 1784, 1880, 1898, 1901, 1947, 1965, 2150, 2153,
        2349, 2415, 2486, 2490, 2507, 2519, 2538,
      ]
      const tile = 272
      const canvas = globalThis.document.createElement('canvas')
      canvas.width = 9 * tile
      canvas.height = 4 * 3 * tile
      const ctx = canvas.getContext('2d')
      const shapes = []
      for (const [index, path] of outlines.entries()) {
        const [left, top, right, bottom, d] = paths[path]
        const width = right - left,
          height = bottom - top
        const scale = 34 / width
        shapes.push(height / width)
        const mark = new globalThis.Path2D()
        mark.addPath(
          new globalThis.Path2D(d),
          new globalThis.DOMMatrix([scale / unit, 0, 0, scale / unit, -left * scale, -top * scale]),
        )
        for (const [row, k] of [1.15, 1.8, 2.3, 3.1].entries()) {
          ctx.save()
          ctx.translate(
            (index % 9) * tile + 34,
            (3 * row + Math.floor(index / 9)) * tile + (tile - height * scale * 6) / 2,
          )
          ctx.scale(6, 6)
          globalThis.catalog.engrave(
            ctx,
            mark,
            [0, 0, 34, height * scale],
            row,
            6,
            k,
            '#1f0b00',
            '#e1b66f',
            7919 * index + 31 * row + 20,
          )
          ctx.restore()
        }
      }
      // Export just the transparent relief and forest artwork, in sheet
      // coordinates. Coastlines, ink, labels, places and routes stay separate.
      const { Survey, Sheet, contours, styles } = globalThis.catalog
      const baseSheet = new Sheet()
      baseSheet.hasBase = true
      const geography = new Survey(features, baseSheet)
      geography.makeTerrain()
      const terrain = geography.terrain
      if (!terrain.ok) throw Error('WebGL2 is required to prepare the overview artwork')
      // Only these specimens in the pinned engraving pass the survey’s
      // shape and text exclusions. Their area order selects each peak.
      const mountains = [
        656, 2485, 209, 2490, 173, 1489, 177, 1901, 1898, 2538, 1880, 2519, 371, 153, 2486, 581, 2153, 1391, 529, 334,
        1965, 2415, 1436,
      ]
        .map((i) => {
          const [x, y, r, b, d] = paths[i]
          return { path: new globalThis.Path2D(d), w: r - x, h: b - y, cx: (x + r) / 2, by: b }
        })
        .sort((a, b) => a.w * a.h - b.w * b.h)
      terrain.setLibrary({ marks: { mountains } })
      const overview = globalThis.document.createElement('canvas')
      const bounds = [300, -20, 1450, 1050]
      const [x, y, w, h] = bounds
      overview.width = w * 2
      overview.height = h * 2
      const camera = { x: x + w / 2, y: y + h / 2, z: 1 }
      const brushwork = overview.getContext('2d')
      terrain.draw(brushwork, camera, w, h, 2, 1, 1, (c) => geography.cutWater(c, 2, -2 * x, -2 * y))
      // The densest canopy and the ridge inside it need different levels of
      // detail. Pack transparent, isolated survey symbols for these areas.
      // The viewer cuts the road and water channels at the current zoom.
      const plates = []
      const packed = globalThis.document.createElement('canvas')
      packed.width = 3520
      const art = globalThis.document.createElement('canvas')
      const items = geography.items
      function plate(selected, zooms, margin) {
        const points = selected.flatMap(({ f }) => f.poly)
        const xs = points.map((p) => p[0]),
          ys = points.map((p) => p[1])
        const x = Math.floor(Math.min(...xs)) - margin,
          y = Math.floor(Math.min(...ys)) - margin
        const w = Math.ceil(Math.max(...xs)) + margin - x,
          h = Math.ceil(Math.max(...ys)) + margin - y
        plates.push({
          ids: selected.map(({ f }) => f.id),
          bounds: [x, y, w, h],
          levels: zooms.map((z) => ({ z, rect: [0, 0, Math.round(w * z), Math.round(h * z)] })),
        })
      }
      plate(
        items.filter(({ f }) => f.type === 'forest' && globalThis.catalog.forest(f.id) === 'mirkwood'),
        [2, 3.2, 5, 8],
        10,
      )
      plate(
        items.filter(({ f }) => f.id === 'base-rhov-mountains-of-mirkwood'),
        [2.4, 4.8, 7.5, 11, 17, 28],
        15,
      )
      plate(
        items.filter(({ f }) => f.id === 'base-rhov-rhun-wood' || f.id === 'base-rhov-rhun-mountains-1'),
        [2.4, 4],
        11,
      )
      // Place the tallest drawings first, fitting smaller ones beside them.
      const heights = new Uint16Array(packed.width)
      for (const { rect } of plates.flatMap((p) => p.levels).sort((a, b) => b.rect[2] - a.rect[2])) {
        const [, , w, h] = rect
        if (w > packed.width) throw Error('Survey illustration exceeds the packing width')
        let low = Infinity
        for (let left = 0; left + w <= packed.width; left++) {
          if (left > 0 && heights[left] >= heights[left - 1]) continue
          const top = Math.max(...heights.subarray(left, left + w))
          if (top < low) {
            low = top
            rect[0] = left
            rect[1] = top
          }
        }
        heights.fill(low + h + 2, rect[0], rect[0] + w + 2)
      }
      packed.height = Math.max(...heights)
      for (const {
        ids,
        bounds: [x, y, w, h],
        levels,
      } of plates) {
        const isolated = new Survey(
          features.filter((f) => ids.includes(f.id)),
          baseSheet,
        )
        isolated.makeTerrain()
        const layer = isolated.terrain
        layer.blocker = (x, y, r) => geography.onSite(x, y, r)
        if (!layer.ok) throw Error('Could not prepare survey detail')
        // Keep the paper in a peak’s silhouette. Its transparent ink-only pass
        // relies on a shared framebuffer to erase trees beneath the ridge.
        if (ids.includes('base-rhov-mountains-of-mirkwood')) layer.layerPeaks = layer.layerEnd
        layer.setLibrary({ marks: { mountains } })
        for (const {
          z,
          rect: [left, top, width, height],
        } of levels) {
          art.width = width
          art.height = height
          const view = { x: x + w / 2, y: y + h / 2, z }
          layer.draw(art.getContext('2d'), view, width, height, 1, 1, Survey.markZr(z))
          packed.getContext('2d').drawImage(art, left, top)
        }
      }
      // Join the survey's overlapping polyline chunks. The viewer strokes
      // these paths in screen pixels at the current zoom and pixel ratio.
      const bands = contours.get(geography).lines.map(({ k, lake, chunks }) => {
        const style = styles.H.lines[k]
        const coords = chunks.flatMap(({ p }, i) => Array.from(i ? p.subarray(2) : p, (v) => Math.round(v * 100) / 100))
        const xs = coords.filter((_, i) => i % 2 === 0),
          ys = coords.filter((_, i) => i % 2 === 1)
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
        return {
          path: 'M' + coords.join(' '),
          box,
          width: style.w * styles.H.linePx,
          alpha: style.alpha * (lake ? 0.85 : 1),
        }
      })
      if (!bands.length) throw Error('The survey did not produce any coastal contours')
      // Pack the five woodland styles separately so the surface can use
      // different stamp sizes for the canopy and the forest margin.
      const { woods, tree, random, forest } = globalThis.catalog
      const size = 80
      const sheet = globalThis.document.createElement('canvas')
      sheet.width = 16 * size
      sheet.height = woods.length * 4 * size
      const brush = sheet.getContext('2d')
      for (const [index, kind] of woods.entries()) {
        for (let row = 0; row < 4; row++) {
          const layer = row % 2 ? 'inner' : 'edge'
          for (let i = 0; i < 16; i++) {
            brush.save()
            brush.translate((i + 0.5) * size, (4 * index + row + 0.5) * size)
            brush.scale(size / 24, size / 24)
            const weight = { light: 1.26, old: 1.14, mirkwood: 1.38, lorien: 1.08, fangorn: 1.1 }[kind]
            tree(brush, kind, layer, random([layer, kind, i].join(':')), row < 2 ? 2.1 : weight)
            brush.restore()
          }
        }
      }
      // The survey stores ink coverage in the red channel. Composite it
      // against the paper now so the viewer only needs one draw per tree.
      const pixels = brush.getImageData(0, 0, sheet.width, sheet.height)
      for (let i = 0; i < pixels.data.length; i += 4) {
        const ink = pixels.data[i] / 255
        pixels.data[i] = 225 - 194 * ink
        pixels.data[i + 1] = 182 - 171 * ink
        pixels.data[i + 2] = 111 - 111 * ink
      }
      brush.putImageData(pixels, 0, 0)
      // Resolve the bank curves once, including the lake outlets. Keep the
      // original journey paths, road coordinates and label anchors unchanged.
      const geometry = new Map(geography.items.map((item) => [item.f.id, item]))
      const roundPoints = (points) => points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])
      const survey = features.map((f) => {
        if (f.kind === 'area' && f.type === 'forest') return { ...f, wood: woods.indexOf(forest(f.id)) }
        if (f.base && f.kind === 'area' && f.type === 'water')
          return { ...f, poly: roundPoints(geometry.get(f.id).area.smooth) }
        if (f.kind === 'area' && f.type === 'webs') {
          const item = geometry.get(f.id)
          geography.drawWebs(art.getContext('2d'), item, 5)
          return { ...f, webs: geography.webCache.get(item) }
        }
        if (f.kind === 'label' && f.base) return { ...f, capLimit: geometry.get(f.id)?.tgt }
        if (f.kind === 'line' && ['road', 'path', 'coast', 'river', 'stream'].includes(f.type)) {
          const item = geometry.get(f.id)
          if (!item) return f
          const { pts } = geography.lineGeo(item)
          const route = f.type === 'road' || f.type === 'path'
          return {
            ...f,
            pts: roundPoints(pts),
            ...(route && { major: styles.g.ids.test(f.id), unit: item.u, seed: item.seed % 997 }),
          }
        }
        return f
      })
      return {
        detail: packed.toDataURL('image/webp', 0.86).split(',')[1],
        overview: overview.toDataURL('image/png').split(',')[1],
        trees: sheet.toDataURL('image/png').split(',')[1],
        relief: canvas.toDataURL('image/png').split(',')[1],
        catalog: JSON.stringify(
          {
            features: survey,
            journeys,
            books: volumes,
            landmarks,
            glossary,
            peakRatios: shapes,
            overview: { bounds, bands, plates },
          },
          (_, v) => (v instanceof Set ? [...v] : v),
        ),
      }
    }, JSON.parse(ink))
  } finally {
    await browser.close()
  }
}

const { catalog, relief, trees, overview, detail } = await extract()
const { features, journeys, books, landmarks } = JSON.parse(catalog)
const stops = journeys.flatMap((j) => j.stops)
const chapters = books.flatMap((b) => b.chapters)
if (
  features.length !== 1606 ||
  journeys.length !== 16 ||
  stops.length !== 172 ||
  chapters.length !== 81 ||
  landmarks.length !== 64
)
  throw Error('Incomplete catalog')
const destination = new URL('./public/', import.meta.url)
await mkdir(destination, { recursive: true })
const save = (name, content) => writeFile(new URL(name, destination), content)
const font = asset(/\/Wynn_Bold-.*:font\/woff2/)
const plate = page
  .match(/<h1[^>]*>(<svg.*?<\/svg>)<\/h1>/)[1]
  .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
  .replaceAll('var(--plate-gold)', '#1f0b00')
  .replace(
    '<defs>',
    `<defs><style>@font-face{font-family:Wynn;src:url(data:font/woff2;base64,${font.toString('base64')})}text{font-family:Wynn}</style>`,
  )
await save('plate.svg', plate)
await save('atlas.json', catalog)
await save('overview.png', Buffer.from(overview, 'base64'))
await save('detail.webp', Buffer.from(detail, 'base64'))
await save('relief.png', Buffer.from(relief, 'base64'))
await save('woods.png', Buffer.from(trees, 'base64'))
await save('paper.jpg', asset(/\/paper\.jpg:/))
for (const face of ['Wynn', 'WynnUpright'])
  for (const weight of ['Fine', 'Book', 'Bold']) {
    await save(face + weight + '.woff2', asset(new RegExp('/' + face + '_' + weight + '-.*:font/woff2')))
  }
const records = credits.split('\n')
function record(key) {
  const line = records.find((line) => line.startsWith(key + ':'))
  return JSON.parse(line.slice(key.length + 1), (_, v) =>
    typeof v === 'string' && /^\$L[0-9a-f]+$/.test(v) ? record(v.slice(2)) : v,
  )
}
const row = (key) => record(key)[3].children
const groups = row('21').map(([, , author, group]) => ({
  author,
  items: group.children[1].flatMap((r) =>
    r[3].children.map(([, , id, item]) => {
      const { href, children } = item.children[3]
      return { id, href, alt: children[0][3].children[3].alt }
    }),
  ),
}))
for (const { id } of groups.flatMap((g) => g.items))
  await save(id + '.jpg', asset(new RegExp('/colophon/' + id + '\\.jpg:')))
const reading = row('22')[1][3].children.map(([, , title, item]) => ({
  title,
  href: item.children[0][3].href,
  by: item.children[1][3].children,
}))
const plain = (node) =>
  Array.isArray(node) ? (node[0] === '$' ? plain(node[3].children) : node.map(plain).join('')) : node
const paragraphs = row('1f').map(plain)
await save('sources.json', JSON.stringify({ groups, reading, paragraphs }))
console.log(
  `Prepared ${journeys.length} journeys, ${stops.length} stops, ${chapters.length} chapters and ${landmarks.length} landmarks locally.`,
)
