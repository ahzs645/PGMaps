// One captured release only. No requests, headers, application bundles or analytics
// are copied to the viewer. Keep all third-party data out of PGMaps' public tree.
import { prepareRivers } from './prepareRivers.mjs'
import { prepareCrossings } from './prepareCrossings.mjs'
import { prepareSettlementArt } from './prepareSettlementArt.mjs'
import { prepareLettering } from './prepareLettering.mjs'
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
        'window.catalog = {Survey:ln,marks:rH,Sheet:eG,contours:ag,styles:eK,engrave:tI,tree:o7,woods:oF,forest:oE,random:eb,hill:tM,hillSites:rW,features:eu, journeys:ep, books:hJ, drawings:eM(), picks:ec.PICKS,glossary:Object.fromEntries(aq)};return;',
      ),
    })
    await tab.addScriptTag({ content: drawingStyles })
    for (const fn of [prepareRivers, prepareCrossings, prepareSettlementArt, prepareLettering]) {
      await tab.addScriptTag({ content: 'globalThis.' + fn.name + '=' + fn.toString() })
    }
    const fonts = ['Wynn', 'WynnUpright'].flatMap((name) =>
      ['Fine', 'Book', 'Bold'].map((w, i) => [
        name,
        ['300', '400', '700'][i],
        'data:font/woff2;base64,' + asset(new RegExp('/' + name + '_' + w + '-.*:font/woff2')).toString('base64'),
      ]),
    )
    await tab.evaluate(
      async (fonts) =>
        Promise.all(
          fonts.map(async ([name, weight, url]) => {
            const face = new globalThis.FontFace(name, 'url(' + url + ')', { weight })
            globalThis.document.fonts.add(await face.load())
          }),
        ),
      fonts,
    )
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
        if (index < 0) return new Proxy({}, { get: (_target, _key, proxy) => proxy })
        // The survey's label callouts use a CommonJS table of scene anchors.
        if (id === 861193) {
          const record = {}
          modules[index + 1]({}, record)
          return { default: record.exports }
        }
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
      const landmarks = drawings.map(({ id, name, at, variants, pick, place, zMin, zMax, scale, grow }) => ({
        id,
        name,
        at,
        place,
        zMin,
        zMax,
        scale,
        grow,
        svg: (variants.find((v) => v.id === (picks[id] ?? pick)) ?? variants[0]).svg,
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
      // The unselected map lays out only permanent ink. Reserving space
      // for all journey stops here hides ordinary names such as Bagshot Row.
      const permanent = features.filter((f) => f.kind !== 'event' && f.type !== 'journey')
      const geography = new Survey(permanent, baseSheet)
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
      // Preserve the actual variants. The conifers use ink coverage, while
      // the reed pens are already coloured. Keep both in the woodland sheet.
      const gl = terrain.gl
      const upload = gl.texImage2D
      let specimens
      gl.texImage2D = function (...args) {
        const source = args.at(-1)
        if (source?.width === 4096 && source.height === 2048) specimens = source
        return upload.apply(this, args)
      }
      try {
        terrain.buildAtlas()
      } finally {
        gl.texImage2D = upload
      }
      const conifers = terrain.treeAll.slice(terrain.treeBase.conifer)
      const reeds = terrain.layers.get('marsh').sprites
      if (!specimens || conifers.length !== 16 || reeds.length !== 12) throw Error('Missing vegetation artwork')

      // Each finer survey grid retains the parent points and their birth
      // levels. Keep the finest visible set once, ordered by appearance.
      // The viewer can stop at the first unborn mark, even on a large marsh.
      const vegetation = new Map()
      for (const type of ['pines', 'marsh', 'wood', 'openwood']) {
        const layer = terrain.layers.get(type)
        const mixed = type === 'wood'
        const open = type === 'openwood'
        const tree = type !== 'marsh'
        const { px, py, ext } = globalThis.catalog.marks[type]
        // The survey checks for paths, rivers, and settlements at 24×.
        // Only the finer tree grids reach that scale.
        const siteRadius = (0.55 * ext * styles.k(24 / 1.44)) / 24
        for (const [index, area] of layer.areas.entries()) {
          // The fourth grid covers dense woods to about 18×. Widely
          // spaced trees can retain a finer grid, including the orchards
          // that only appear in the Shire at very high magnification.
          const depth = mixed ? 4 : open && area.lo < 20 ? 6 : 7
          const sx = (32 * px) / 2 ** depth,
            sy = (32 * py) / 2 ** depth
          const [left, top, right, bottom] = area.box
          const samples = []
          for (let j = Math.floor(top / sy); j <= bottom / sy; j++)
            for (let i = Math.floor(left / sx); i <= right / sx; i++) {
              const cell = terrain.chunk(layer, depth, i, j)
              for (let n = 0; n < cell.n; n++) {
                if (cell.ai[n] !== index || cell.b[n] > (depth === 6 ? 5.34 : 6.34)) continue
                const x = cell.x[n],
                  y = cell.y[n]
                const distance = geography.seaDist(x, y)
                if (!distance) continue
                // Edge, inner and conifer choices depend on the parent
                // spacing. Store the choices for each mixed-forest level.
                let variant = cell.h[n] % reeds.length
                if (mixed) {
                  const distance = area.ix.dist(x, y, 32)
                  const local = { ...cell, d: { [n]: distance } }
                  variant = 0
                  for (const [level, k] of [
                    [4, 2],
                    [3, 2],
                    [2, 2],
                    [2, 1],
                  ]) {
                    terrain.pickTree(type, area, local, n, 0, (2 * px) / 2 ** level, k)
                    variant = variant * 512 + terrain.treeIx[0] + 1
                  }
                  // A point rejected at every scale is a permanent glade.
                  if (!variant) continue
                } else if (open) {
                  // Open woodland always uses margin specimens. At a
                  // distance the survey substitutes a simpler drawing.
                  terrain.pickTree(type, area, cell, n, 0, px, 2)
                  variant = terrain.treeIx[0] + 1
                  terrain.pickTree(type, area, cell, n, 0, px, 1)
                  variant = variant * 512 + terrain.treeIx[0] + 1
                } else if (tree) {
                  terrain.pickTree(type, area, cell, n, 0, px, 1)
                  variant = terrain.treeIx[0]
                }
                // Preserve the six-field layout. A negative specimen size
                // flags trees that shrink away as site details appear.
                const blocked = tree && !mixed && terrain.blocker(x, y, siteRadius)
                samples.push([
                  Math.round(cell.b[n] * 1000),
                  Math.round(x * 1000),
                  Math.round(y * 1000),
                  variant,
                  tree ? Math.round(terrain.treeK[0] * (blocked ? -1000 : 1000)) : 1000,
                  Math.min(6400, Math.round(distance * 100)),
                ])
              }
            }
          samples.sort((a, b) => a[0] - b[0])
          // At close zoom the next three subdivisions would require
          // millions of records. Retain the survey boundaries instead.
          let forestGrid
          if (mixed) {
            const near = ({ box }) => box[0] < right && box[1] < bottom && box[2] > left && box[3] > top
            const water = []
            for (let y = Math.floor(top); y <= bottom; y++)
              for (let x = Math.floor(left); x <= right; x++)
                if (!geography.seaDist(x, y) && area.ix.inside(x + 0.5, y + 0.5)) water.push(y * 2048 + x)
            forestGrid = {
              poly: area.poly,
              box: area.box,
              holes: [...terrain.clearings, ...layer.areas.slice(0, index)].filter(near).map((a) => a.ix.p),
              pines: terrain.woodPines.filter(near).map((a) => ({ poly: a.ix.p, share: a.share })),
              water,
            }
          }
          vegetation.set(area.id, {
            forestGrid,
            openWood: open || undefined,
            minZoom: area.lo,
            maxZoom: Number.isFinite(area.hi) ? area.hi : undefined,
            samples: samples.flat(),
          })
        }
      }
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
      // Each chunk starts a new subpath. The viewer strokes
      // these paths in screen pixels at the current zoom and pixel ratio.
      const bands = contours.get(geography).lines.map(({ k, lake, chunks }) => {
        const style = styles.H.lines[k]
        const segments = chunks.map(({ p }) => Array.from(p, (v) => Math.round(v * 100) / 100))
        const coords = segments.flat()
        const xs = coords.filter((_, i) => i % 2 === 0),
          ys = coords.filter((_, i) => i % 2 === 1)
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
        return {
          path: segments.map((p) => 'M' + p.join(' ')).join(''),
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
      const treeRows = Math.ceil(terrain.treeAll.length / 16)
      sheet.height = (woods.length * 4 + treeRows + 1) * size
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
      function pack(row, marks, side) {
        marks.forEach(({ u, v }, index) =>
          brush.drawImage(specimens, 4096 * u, 2048 * v, side, side, index * size, row * size, side, side),
        )
      }
      for (let row = 0; row < treeRows; row++)
        pack(4 * woods.length + row, terrain.treeAll.slice(16 * row, 16 * row + 16), 72)
      // The survey stores ink coverage in the red channel. Composite it
      // against the paper now so the viewer only needs one draw per tree.
      const pixels = brush.getImageData(0, 0, sheet.width, sheet.height)
      const nativeTrees = sheet.width * size * (4 * woods.length) * 4
      for (let i = 0; i < pixels.data.length; i += 4) {
        const ink = Math.min(1, (pixels.data[i] / 255) * (i >= nativeTrees ? 1.25 : 1))
        pixels.data[i] = 225 - 194 * ink
        pixels.data[i + 1] = 182 - 171 * ink
        pixels.data[i + 2] = 111 - 111 * ink
      }
      brush.putImageData(pixels, 0, 0)
      pack(4 * woods.length + treeRows, reeds, 66)
      // Pre-filter the fine branches once, in place of a mipmapped
      // texture. Blend in premultiplied colour so the paper stays clear
      // around the edges. Fine pine and reed strokes need a softer pass.
      const firstRow = 4 * woods.length * size
      const stamps = brush.getImageData(0, firstRow, sheet.width, sheet.height - firstRow)
      const soft = globalThis.document.createElement('canvas')
      soft.width = stamps.width
      soft.height = stamps.height
      const pen = soft.getContext('2d')
      pen.filter = 'blur(1px)'
      pen.drawImage(sheet, 0, -firstRow)
      const blurred = pen.getImageData(0, 0, soft.width, soft.height).data
      const paperRGB = [225, 182, 111]
      const inkRGB = [31, 11, 0]
      for (let y = 0; y < soft.height; y++) {
        for (let x = 0; x < soft.width; x++) {
          const mixed = Math.floor(y / size) * 16 + Math.floor(x / size) < terrain.treeBase.conifer
          const mix = mixed ? 0.31 : 0.68
          const gain = mixed ? 1.15 : 1
          const i = 4 * (y * soft.width + x)
          const a = (1 - mix) * stamps.data[i + 3]
          const b = mix * blurred[i + 3]
          if (!a && !b) continue
          for (let c = 0; c < 3; c++) {
            const color = (a * stamps.data[i + c] + b * blurred[i + c]) / (a + b)
            stamps.data[i + c] = Math.max(inkRGB[c], paperRGB[c] + (color - paperRGB[c]) * gain)
          }
          stamps.data[i + 3] = (a + b) * gain
        }
      }
      brush.putImageData(stamps, 0, firstRow)
      // Resolve the lettering with the captured faces. This also resolves
      // duplicate names, alternates and the survey's collision decisions.
      geography.layoutText({ sans: 'Wynn', caps: 'Wynn', upright: 'WynnUpright' })
      const crossings = globalThis.prepareCrossings(geography, landmarks)
      for (let i = -7; i <= 27; i++) geography.decide(i)
      const round = (n) => Math.round(1000 * n) / 1000
      // The water test uses the survey's own distance grid, sampled at the
      // centre and eight points on the rim of each individual line of text.
      function offshore([x, y, r, b]) {
        const midX = (x + r) / 2,
          midY = (y + b) / 2
        if (geography.seaDist(midX, midY) > 0) return false
        let count = 0
        for (const u of [x, midX, r]) for (const v of [y, midY, b]) if (!geography.seaDist(u, v)) count++
        return count >= 6
      }
      function clearance(item) {
        if (item.dropped || !item.runs.length) return
        const windows = []
        if (item.alongSrc) {
          // Curved labels are typeset again on their paths every 1/32
          // octave. Save the exact box for each step that clears water.
          for (let n = 0; n <= Math.ceil(-32 * Math.log2(Survey.scale(item, 96))); n++) {
            const run = geography.alongRun(item, 2 ** (-n / 32))
            if (!offshore(run.box)) continue
            const [x, y, r, b] = run.box,
              inset = 0.2 * run.cap
            windows.push({ step: n, box: [x - inset, y - inset, r + inset, b + inset].map(round) })
          }
        } else
          for (const { box, anchor, cap } of item.runs) {
            // As the type shrinks about its anchor the result can only
            // change at integer grid crossings. Store intervals, not images.
            const [x, y, r, b] = box
            const edges = [x, y, r, b, (x + r) / 2, (y + b) / 2]
            const stops = new Set([0, 1])
            edges.forEach((v, i) => {
              const a = anchor[i % 2]
              for (let p = Math.ceil(Math.min(a, v)); p < Math.max(a, v); p++) stops.add((p - a) / (v - a))
            })
            let start
            const sorted = [...stops].sort((a, b) => a - b)
            for (let i = 1; i < sorted.length; i++) {
              const k = (sorted[i] + sorted[i - 1]) / 2
              const over = offshore(box.map((v, j) => anchor[j % 2] + k * (v - anchor[j % 2])))
              if (over) start ??= sorted[i - 1]
              if (start !== undefined && (!over || sorted[i] === 1)) {
                const end = over ? 1 : sorted[i - 1]
                windows.push({
                  range: [start, end],
                  anchor,
                  box: [x - cap * 0.2, y - cap * 0.2, r + cap * 0.2, b + cap * 0.2].map(round),
                })
                start = undefined
              }
            }
          }
        return windows.length ? windows : undefined
      }
      const textData = globalThis.prepareLettering(geography)
      const channels = globalThis.prepareRivers(geography)
      const settlements = globalThis.prepareSettlementArt(geography, terrain, globalThis.catalog)
      function lettering(f, item) {
        const run = item?.runs[0]
        if (!run) return f
        const { fam, weight, spread } = run.spec
        return {
          ...f,
          steps: [...geography.decisions].filter(([, set]) => set.has(item)).map(([n]) => n),
          ...(item.alongSrc &&
            f.kind === 'label' && {
              text: item.alongSrc.text,
              fraction: item.alongSrc.at,
              lift: (item.alongSrc.lift(1) * item.alongSrc.side) / run.cap,
            }),
          ...textData.get(f.id),
          typeface: { upright: fam === 'upright', weight, spread, ratio: round(geography.measurer.capRatio(run.spec)) },
          cap: run.cap,
          capLimit: run.cap * Survey.scale(item, 96) * 96,
          fadeOut: item.farName ? Survey.nameOut(item) : undefined,
          clearance: clearance(item),
          gloss: item.gloss && {
            text: item.gloss.text,
            ratio: item.gloss.k,
            steps: [...geography.glossOn].filter(([, set]) => set.has(item)).map(([n]) => n),
          },
          omitted: item.dropped || undefined,
        }
      }
      // Resolve the bank curves once, including the lake outlets. Keep the
      // original journey paths, road coordinates and label anchors unchanged.
      const geometry = new Map(geography.items.map((item) => [item.f.id, item]))
      const roundPoints = (points) => points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])
      // Names attached to a polygon or line follow the same typesetting
      // and zoom decisions as stand-alone labels.
      const inscriptions = geography.items.flatMap((item) => {
        const f = item.f
        if (!textData.has(f.id) || !['line', 'area'].includes(f.kind) || item.dropped) return []
        const run = item.runs[0]
        return [
          lettering(
            {
              id: f.id,
              kind: 'label',
              style: f.type,
              base: f.base,
              at: run.anchor,
              minZoom: f.minZoom,
              maxZoom: f.maxZoom,
              text: f.name ?? textData.get(f.id).display,
            },
            item,
          ),
        ]
      })
      const survey = features.map((f) => {
        if (settlements.has(f.id)) return { ...f, ...settlements.get(f.id) }
        if (f.kind === 'area' && (f.type === 'fields' || f.type === 'waste')) {
          const patch = terrain.layers.get(f.type).areas.find((a) => a.id === f.id)
          if (!patch) return { ...f, hidden: true }
          if (f.type === 'waste' && f.id !== 'south-nurn-ash')
            return { ...f, poly: patch.poly, minZoom: patch.lo, density: patch.density }
          const fieldWater = []
          const [l, t, r, b] = patch.box
          for (let y = Math.floor(t); y < b; y++)
            for (let x = Math.floor(l); x < r; x++) if (terrain.sea?.(x, y)) fieldWater.push(2048 * y + x)
          return {
            ...f,
            poly: patch.poly,
            fieldWater,
            ...(f.type === 'waste' && { minZoom: patch.lo, density: patch.density }),
          }
        }
        if (f.kind === 'area' && f.type === 'forest')
          return { ...f, wood: woods.indexOf(forest(f.id)), ...vegetation.get(f.id) }
        if (f.kind === 'area' && f.type === 'water' && geometry.get(f.id)?.area?.smooth) {
          const { inner, smooth } = geometry.get(f.id).area
          const k = Math.max(0, Math.min(1, (inner - 4) / 12))
          const width = (rule) => rule.stream + (rule.coast - rule.stream) * k * k * (3 - 2 * k)
          return { ...f, poly: smooth.map(([x, y]) => [round(x), round(y)]), shore: [width(styles.V), width(styles.y)] }
        }
        if (f.kind === 'area' && f.type === 'webs') {
          const item = geometry.get(f.id)
          geography.drawWebs(art.getContext('2d'), item, 5)
          return { ...f, webs: geography.webCache.get(item) }
        }
        if (f.kind === 'place') {
          const item = geometry.get(f.id)
          if (!item) return f
          geography.detailFade(item, 96)
          return {
            ...lettering(f, item),
            crossing: crossings.get(f.id),
            detailZ: Number.isFinite(item.detailZ) ? item.detailZ : undefined,
            ...(f.symbol === 'harbour' && { unit: item.u * (f.scale ?? 1), limit: 96 * Survey.scale(item, 96) }),
          }
        }
        if (f.kind === 'label') return lettering(f, geometry.get(f.id))
        if (f.kind === 'area' && (f.type === 'pines' || f.type === 'marsh')) {
          const layer = vegetation.get(f.id)
          return layer ? { ...f, ...layer } : { ...f, hidden: true }
        }
        if (f.kind === 'line' && ['road', 'path', 'coast', 'river', 'stream'].includes(f.type)) {
          const item = geometry.get(f.id)
          if (!item) return f
          const { pts } = geography.lineGeo(item)
          const route = f.type === 'road' || f.type === 'path'
          return {
            ...f,
            pts:
              route || channels.has(f.id)
                ? pts.map(([x, y]) => [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000])
                : roundPoints(pts),
            ...(channels.has(f.id) && { channel: channels.get(f.id), unit: item.u }),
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
            inscriptions,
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
