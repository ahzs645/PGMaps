/// <reference lib="webworker" />
/**
 * Paints a hill's poster in the browser (`docs/ski-hills.md`, **The poster**): finds the view, paints the ground from the
 * page's own terrain and woods, then draws the runs, names, inset and key over it.
 */
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import type { SkiHill } from '../skiHill'
import { looking } from '../trailMap'
import { coverRaster, evenly, frameOf, Land, readLand, TILE, tiledRaster, tilesNear, type Spot } from './ground'
import { EDGE, FRAME, INSET, layOut } from './layout'
import { KEY_BORDER, posterSize, TITLE_MARGIN, type PosterAnswer, type PosterRequest, type SignSpace } from './messages'
import { Page } from './page'
import { paintGround, sketch, type Ink, type Scenery } from './paint'
import { FACE, Pen } from './pen'
import {
  drawKey,
  drawLines,
  keyHeight,
  takeLines,
  Taken,
  writeCallouts,
  writeNames,
  writeRoads,
  type Landmark,
} from './sheet'
import { paintSign } from './sign'
import { mountainTitle } from './signTitle'
import { chooseView } from './view'

const post = (message: PosterAnswer, transfer: Transferable[] = []) => self.postMessage(message, transfer)
const stage = (words: string) => post({ kind: 'stage', stage: words })

async function read(url: string): Promise<Response> {
  const reply = await fetch(url)
  if (!reply.ok) throw new Error(`${reply.status} for ${new URL(url, self.location.href).pathname.split('/').pop()}`)
  return reply
}
async function pixels(url: string): Promise<ImageData> {
  const image = await createImageBitmap(await (await read(url)).blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  const ink = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })
  if (!ink) throw new Error('This browser cannot paint off the page')
  ink.drawImage(image, 0, 0)
  image.close()
  return ink.getImageData(0, 0, ink.canvas.width, ink.canvas.height)
}

const tiles = new Map<string, Promise<ImageData>>()
function heights(z: number, x: number, y: number) {
  const url = MAPTERHORN_DEM.tiles[0].replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)
  let tile = tiles.get(url)
  if (!tile) tiles.set(url, (tile = pixels(url)))
  return tile
}

type Files = { land: { head: DataView; body: Uint8Array }; cover: ImageData; bounds: number[] }
async function readFiles({ files }: PosterRequest): Promise<Files> {
  const [land, cover, trees] = await Promise.all([
    read(files.land).then(async (reply) => {
      const raw = await reply.arrayBuffer()
      const plain = new Response(raw.slice(24)).body?.pipeThrough(new DecompressionStream('deflate'))
      return { head: new DataView(raw), body: new Uint8Array(await new Response(plain).arrayBuffer()) }
    }),
    pixels(files.cover),
    read(files.trees).then((reply) => reply.arrayBuffer()),
  ])
  const head = new DataView(trees)
  return { land, cover, bounds: [32, 40, 48, 56].map((at) => head.getFloat64(at, true)) }
}

/** `hill`: the runs and lifts the ground is centred on. */
async function landOf(hill: Pick<SkiHill, 'runs' | 'lifts'>, files: Files): Promise<Land> {
  const frame = frameOf(hill)
  let block = tilesNear(frame)
  for (;;) {
    const { z, x0, y0, across, down } = block
    const places = Array.from({ length: across * down }, (_, i) => [x0 + (i % across), y0 + Math.floor(i / across)])
    try {
      const all = await Promise.all(places.map(([x, y]) => heights(z, x, y)))
      const data = new Float32Array(across * TILE * down * TILE)
      all.forEach(({ data: from }, i) => {
        const at = Math.floor(i / across) * TILE * across * TILE + (i % across) * TILE
        for (let r = 0; r < TILE; r++)
          for (let c = 0; c < TILE; c++) {
            const k = (r * TILE + c) * 4
            data[at + r * across * TILE + c] = from[k] * 256 + from[k + 1] + from[k + 2] / 256 - 32768
          }
      })
      return new Land(frame, {
        near: tiledRaster(frame, data, block, TILE),
        land: readLand(frame, files.land.head, files.land.body),
        cover: coverRaster(frame, files.bounds, files.cover),
      })
    } catch (error) {
      // The finest ground is not everywhere.
      if (z <= 11 || !String(error).includes('404')) throw error
      block = tilesNear(frame, z - 1)
    }
  }
}

const ROADS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service'])
type Shape = GeoJSON.FeatureCollection<
  GeoJSON.LineString | GeoJSON.MultiLineString | GeoJSON.Polygon | GeoJSON.MultiPolygon
>
type Built = {
  roads: Array<{ line: [number, number][]; name: string | null }>
  buildings: Array<{ ring: [number, number][]; high: number; name: string | null }>
}
async function readBuilt({ files }: PosterRequest): Promise<Built> {
  const shape = async (url: string | null) => (url ? ((await (await read(url)).json()) as Shape).features : [])
  const [roads, buildings] = await Promise.all([shape(files.roads), shape(files.buildings)])
  return {
    roads: roads
      .filter(({ properties }) => ROADS.has(properties?.highway))
      .flatMap(({ geometry: g, properties }) =>
        (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []).map((line) => ({
          line: line as [number, number][],
          name: properties?.name ?? null,
        })),
      ),
    buildings: buildings.flatMap(({ geometry: g, properties }) =>
      (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).map(([ring]) => ({
        ring: ring as [number, number][],
        high: properties?.heightM || 5,
        name: properties?.name ?? null,
      })),
    ),
  }
}
/** The pieces of a line no further than `reach` from the hill's middle, either way. */
function within(line: Spot[], reach: number): Spot[][] {
  const pieces: Spot[][] = [[]]
  for (const p of line)
    if (Math.max(Math.abs(p[0]), Math.abs(p[1])) < reach) pieces[pieces.length - 1].push(p)
    else if (pieces[pieces.length - 1].length) pieces.push([])
  return pieces.filter((piece) => piece.length > 1)
}
const sceneryFor = (land: Land, { roads, buildings }: Built): Scenery => ({
  // Cut to the painter's own ground, and stood on it: the map's roads have no heights.
  roads: roads.flatMap(({ line, name }) =>
    within(
      evenly(line.map(land.frame.local), land.frame.extent / 250).map(([e, n]): Spot => [e, n, land.height(e, n)]),
      land.frame.extent * 1.6,
    ).map((part) => ({ line: part, name })),
  ),
  buildings: buildings.map(({ ring, high }) => ({ outline: ring.map(land.frame.local), high })),
})

/** The hill's named buildings, those of one name as one, and the lift stations. The portrait sheet shows just the highest top. */
function landmarks(page: Page, hill: SkiHill, built: Built, sign: boolean): Landmark[] {
  const { land } = page.view
  const found: Array<{ name: string; at: Spot }> = []
  for (const { name, ring } of built.buildings) {
    const plain = name?.replace(/\s+(building|block)\s+\w+$/i, '').replace(/^the\s+/i, '')
    if (!plain || found.some((f) => f.name === plain)) continue
    const at = ring
      .map(page.frame.local)
      .reduce((m, p): Spot => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length, 0], [0, 0, 0] as Spot)
    found.push({ name: plain, at: [at[0], at[1], land.height(at[0], at[1])] })
  }
  const top = hill.lifts.reduce<SkiHill['lifts'][number] | null>((a, b) => (!a || b.topM > a.topM ? b : a), null)
  for (const lift of hill.lifts) {
    if (lift !== top && (!sign || !lift.name)) continue
    found.push({
      name: lift.name ? `Top of ${lift.name}` : 'Top of the lifts',
      at: page.frame.local(lift.line[lift.line.length - 1]),
    })
  }
  const base = hill.lifts.reduce<SkiHill['lifts'][number] | null>((a, b) => (!a || b.bottomM < a.bottomM ? b : a), null)
  if (base) found.push({ name: 'Base', at: page.frame.local(base.line[0]) })
  const kept: Landmark[] = []
  for (const { name, at } of found) {
    const { x, y, seen } = page.place(at)
    if (seen && !kept.some((k) => Math.hypot(k.x - x, k.y - y) < 60)) kept.push({ name, height: at[2], x, y })
  }
  return kept
}

/** A canvas as a data URL, for the sheet's file. */
async function inFile(ink: Ink): Promise<string> {
  const blob = await ink.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('The painted ground could not be kept'))
    reader.readAsDataURL(blob)
  })
}

/** Loads the page's own font; without it the names are in the browser's plain one. */
async function lettering(url: string) {
  try {
    self.fonts.add(await new FontFace(FACE, `url(${url})`).load())
  } catch {
    // Older browsers have no fonts off the page.
  }
}

async function make(request: PosterRequest) {
  const began = performance.now()
  const { hill, name, dots } = request
  stage('Reading the ground and woods')
  const [files, built] = await Promise.all([readFiles(request), readBuilt(request), lettering(request.files.font)])
  const land = await landOf(hill, files)

  stage('Finding the best place to look from')
  const sign = request.layout === 'sign'
  const { w: W, h: H, points } = posterSize(request.layout, dots)
  const key = keyHeight(new Pen(sketch(1, 1), 1), hill, sign)
  const { page, lines, unclear, title, box } = layOut(hill, land, request.layout, request.bearing, key)
  // Show the approximate outline only with the sign's explicit key. It never becomes a patrol boundary or a tap target.
  const drawnLines =
    sign && hill.approximateExtent && hill.boundary.length ? { ...lines, boundary: page.line(hill.boundary) } : lines

  stage('Painting the snow and woods')
  const ink: Ink = sketch(W * dots, H * dots)
  const scenery = sceneryFor(land, built)
  const rim = sign ? paintSign(ink, page, scenery, drawnLines, dots) : null
  if (!sign) paintGround(ink, page, scenery, lines, page.tree, dots)
  const pen = new Pen(ink, points)
  const ground = await inFile(ink)
  pen.layer('ground', 'Painted ground', () => pen.picture(ground, { x: 0, y: 0, w: W, h: H }, W * dots, H * dots))
  ink.scale(dots, dots)

  stage('Writing the names')
  const size = sign ? 22 : 19
  const taken = new Taken(W, H)
  taken.addBox(title)
  if (sign) {
    const trim = FRAME + 20
    taken.addBox({ x: 0, y: 0, w: W - 1, h: trim })
    taken.addBox({ x: 0, y: H - 275, w: W - 1, h: 274 })
    taken.addBox({ x: 0, y: 0, w: trim, h: H - 1 })
    taken.addBox({ x: W - trim, y: 0, w: trim - 1, h: H - 1 })
  } else taken.addBox({ x: 0, y: H - 44, w: W - 1, h: 43 })
  taken.addBox({ x: box.x - 8, y: box.y - 8, w: box.w + 16, h: box.h + 16 })
  takeLines(taken, hill, lines)
  const elsewhere = new Set(unclear)
  const unnamed: string[] = []
  pen.layer('runs', 'Runs and lifts', () => drawLines(pen, hill, drawnLines, W, H, size, elsewhere, sign))
  pen.layer('heights', 'Heights', () => writeCallouts(pen, taken, landmarks(page, hill, built, sign), size * 1.05))
  pen.layer('names', 'Names', () => unnamed.push(...writeNames(pen, taken, hill, lines, size, elsewhere, sign)))
  if (rim) pen.layer('roads', 'Road names', () => writeRoads(pen, taken, scenery.roads, page, rim, size * 0.88))

  if (sign) pen.rect({ x: box.x - 7, y: box.y - 7, w: box.w + 14, h: box.h + 14 }, KEY_BORDER)
  pen.panel(box, sign ? 0 : 10, '#ffffff', sign ? 0 : 18)
  const picture = { w: W, h: H, bearing: page.view.bearing, ...lines }
  if (unclear.length) {
    stage('Painting the inset')
    const only = new Set(unclear)
    const some = { runs: hill.runs.filter(({ id }) => only.has(id)), lifts: [] }
    const near = await landOf(some, files)
    const room = { left: 60, right: INSET.w - 60, top: 130, bottom: INSET.h - 60 }
    const inner = new Page(hill, chooseView(near, some, room), INSET.w, INSET.h, room, only)
    const drawn = inner.lines()
    const at = { x: box.x + 20, y: box.y + 20 }
    const small = sketch(INSET.w * dots, INSET.h * dots)
    paintGround(
      small,
      inner,
      sceneryFor(near, built),
      drawn,
      Math.min(30, Math.max(13, 18 * inner.scale * inner.view.stretch * 0.55)),
      dots,
    )
    const inset = new Pen(small, pen.points, pen.ops, [at.x, at.y])
    inset.picture(await inFile(small), { x: 0, y: 0, ...INSET }, INSET.w * dots, INSET.h * dots)
    small.scale(dots, dots)
    const frame = [
      [at.x, at.y],
      [at.x + INSET.w, at.y],
      [at.x + INSET.w, at.y + INSET.h],
      [at.x, at.y + INSET.h],
    ].map(([x, y]): [number, number] => [x * pen.points, y * pen.points])
    pen.ops.push({ op: 'clip', parts: [frame] })
    const claimed = new Taken(INSET.w, INSET.h)
    claimed.addBox({ x: 0, y: 0, w: 420, h: 60 })
    takeLines(claimed, hill, drawn)
    drawLines(inset, hill, drawn, INSET.w, INSET.h, size * 0.86, undefined, sign)
    const left = writeNames(inset, claimed, hill, { ...drawn, areas: {} }, size * 0.86, undefined, sign)
    unnamed.push(...left.filter((name) => some.runs.some((run) => run.name === name)))
    inset.write(`Closer look, ${looking(inner.view.bearing)}`, 18, 32, 24, '#16202b', 6)
    pen.ops.push({ op: 'restore' })
    ink.drawImage(small.canvas, at.x, at.y, INSET.w, INSET.h)
    // A run the whole picture hides is chosen and framed where the inset shows it.
    for (const id of unclear) {
      const run = drawn.runs[id]
      if (!run) continue
      const moved = (line: (typeof run.parts)[number]) => ({
        ...line,
        xy: line.xy.map((v, i) => Math.round(v + (i % 2 ? at.y : at.x) * 10)),
      })
      picture.runs[id] = { parts: run.parts.map(moved), ...(run.profile && { profile: moved(run.profile) }) }
    }
  }
  pen.layer('key', 'Key', () => drawKey(pen, hill, { ...box, y: box.y + box.h - key }, sign))

  const credits = `Runs, lifts, roads and buildings © OpenStreetMap contributors (ODbL), ${hill.osmDate}.  Heights © Mapterhorn.  Trees: ${request.credit}`
  const disclaimer = "Not the resort's own map, and not for finding your way. Shows no closures."
  let signSpace: SignSpace | undefined
  if (sign) {
    pen.layer('credits', 'Map information', () => {
      pen.write(
        `${name} · Winter trail map, ${looking(page.view.bearing)}. Not to scale.  ${disclaimer}`,
        W / 2,
        H - FRAME - 55,
        19,
        '#153442',
        2,
        'center',
      )
      pen.write(credits, W / 2, H - FRAME - 29, 17, '#153442', 2, 'center')
    })
    const m = TITLE_MARGIN
    signSpace = {
      title,
      key: box,
      background: ink.getImageData(title.x - m, title.y - m, title.w + m * 2, title.h + m * 2),
    }
    pen.layer('title', 'Hill name', () => mountainTitle(pen, name, title))
  } else {
    pen.write(name, EDGE + 6, 92, Math.min(92, (92 * 1500) / pen.width(name, 92)), '#ffffff')
    pen.write(
      `Painted from terrain and OpenStreetMap, ${looking(page.view.bearing)}. Not to scale.`,
      EDGE + 8,
      168,
      28,
      '#ffffff',
    )
    pen.rect({ x: 0, y: H - 38, w: W, h: 38 }, '#ffffff', 0.86)
    pen.write(`${disclaimer}   ${credits}`, EDGE, H - 18, 17, '#16202b')
  }
  const images = [ink.canvas.transferToImageBitmap()]
  while (images[images.length - 1].width > 1000) {
    const last = images[images.length - 1]
    images.push(await createImageBitmap(last, { resizeWidth: Math.round(last.width / 2), resizeQuality: 'high' }))
  }
  const sheet = { width: W * pen.points, height: H * pen.points, ops: pen.ops }
  post(
    { kind: 'done', images, picture, sheet, signSpace, unnamed, seconds: (performance.now() - began) / 1000 },
    images,
  )
}

self.onmessage = ({ data }: MessageEvent<PosterRequest>) => {
  make(data).catch((error: unknown) =>
    post({ kind: 'failed', message: error instanceof Error ? error.message : String(error) }),
  )
}
