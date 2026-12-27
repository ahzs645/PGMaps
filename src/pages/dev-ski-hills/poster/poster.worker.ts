/// <reference lib="webworker" />
/**
 * Paints a hill's poster in the browser (`docs/ski-hills.md`, **The poster**): finds the view, paints the ground from the
 * page's own terrain and woods, then draws the runs, names, inset and key over it.
 */
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import type { SkiHill } from '../skiHill'
import { looking } from '../trailMap'
import { coverRaster, evenly, frameOf, Land, readLand, TILE, tiledRaster, tilesNear, type Spot } from './ground'
import { POSTER_H as H, POSTER_W as W, type PosterAnswer, type PosterRequest } from './messages'
import { Page } from './page'
import { paintGround, sketch, stretchesOf, type Ink, type Scenery } from './paint'
import { FACE, Pen, type Box } from './pen'
import { drawKey, drawLines, keyHeight, takeLines, Taken, writeCallouts, writeNames, type Landmark } from './sheet'
import { chooseView, type Room } from './view'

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
  roads: Array<[number, number][]>
  buildings: Array<{ ring: [number, number][]; high: number; name: string | null }>
}
async function readBuilt({ files }: PosterRequest): Promise<Built> {
  const shape = async (url: string | null) => (url ? ((await (await read(url)).json()) as Shape).features : [])
  const [roads, buildings] = await Promise.all([shape(files.roads), shape(files.buildings)])
  return {
    roads: roads
      .filter(({ properties }) => ROADS.has(properties?.highway))
      .flatMap(({ geometry: g }) =>
        g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [],
      ) as Built['roads'],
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
  roads: roads.flatMap((line) =>
    within(
      evenly(line.map(land.frame.local), land.frame.extent / 250).map(([e, n]): Spot => [e, n, land.height(e, n)]),
      land.frame.extent * 1.6,
    ),
  ),
  buildings: buildings.map(({ ring, high }) => ({ outline: ring.map(land.frame.local), high })),
})

/** The hill's named buildings, those of one name as one, and the top of its highest lift. */
function landmarks(page: Page, hill: SkiHill, built: Built): Landmark[] {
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
  if (top)
    found.push({
      name: top.name ? `Top of ${top.name}` : 'Top of the lifts',
      at: page.frame.local(top.line[top.line.length - 1]),
    })
  const base = hill.lifts.reduce<SkiHill['lifts'][number] | null>((a, b) => (!a || b.bottomM < a.bottomM ? b : a), null)
  if (base) found.push({ name: 'Base', at: page.frame.local(base.line[0]) })
  const kept: Landmark[] = []
  for (const { name, at } of found) {
    const { x, y, seen } = page.place(at)
    if (seen && !kept.some((k) => Math.hypot(k.x - x, k.y - y) < 60)) kept.push({ name, height: at[2], x, y })
  }
  return kept
}

/** The poster prints at the dots an inch the shared sheets do: 24 by 27 inches, or 16 by 18 from a phone. */
const PRINT_DPI = 150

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

const CARD_W = 800
const INSET = { w: 760, h: 620 }
const EDGE = 44
const TITLE = { w: 1300, h: 215 }
const ROOM: Room = { left: 110, right: W - 110, top: 440, bottom: H - 190 }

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
  const measure = new Pen(sketch(1, 1), 1)
  const chosen = chooseView(land, hill, ROOM, request.bearing ?? undefined)
  // Land behind a low hill stands above it, so the hill goes down the page until the title has only sky behind it.
  const lay = (room: Room, bearing?: number) => {
    let laid = new Page(hill, bearing === undefined ? chosen : chooseView(land, hill, room, bearing), W, H, room)
    for (let tries = 0; tries < 3; tries++) {
      const over = TITLE.h + 40 - laid.horizon(TITLE.w)
      if (over <= 0) break
      room = { ...room, top: room.top + over * 1.15 }
      laid = new Page(hill, laid.view, W, H, room)
    }
    return laid
  }
  let page = lay(ROOM)
  let lines = page.lines()
  const unclear = page.unclear()
  const key = keyHeight(measure, hill)
  const cardH = key + (unclear.length ? INSET.h + 20 : 0)
  // The card goes in whichever lower corner has no run in it; with none free, the hill moves up to make room.
  const freeCorner = (): Box | null => {
    const points = [...Object.values(lines.runs).flatMap(({ parts }) => parts), ...Object.values(lines.lifts)]
      .flatMap(stretchesOf)
      .flat()
    return (
      [EDGE, W - EDGE - CARD_W]
        .map((x) => ({ x, y: H - EDGE - 40 - cardH, w: CARD_W, h: cardH }))
        .find((b) => !points.some(([x, y]) => x > b.x - 20 && x < b.x + b.w + 20 && y > b.y - 20)) ?? null
    )
  }
  let box = freeCorner()
  if (!box) {
    const room = { ...ROOM, bottom: H - EDGE - 40 - cardH - 50 }
    page = lay(room, request.bearing ?? chosen.bearing)
    lines = page.lines()
    box = freeCorner() ?? { x: EDGE, y: H - EDGE - 40 - cardH, w: CARD_W, h: cardH }
  }

  stage('Painting the snow and woods')
  const ink: Ink = sketch(W * dots, H * dots)
  const tree = Math.min(46, Math.max(17, 18 * page.scale * page.view.stretch * 0.6))
  paintGround(ink, page, sceneryFor(land, built), lines, tree, dots)
  const pen = new Pen(ink, (dots * 72) / PRINT_DPI)
  pen.picture(await inFile(ink), { x: 0, y: 0, w: W, h: H }, W * dots, H * dots)
  ink.scale(dots, dots)

  stage('Writing the names')
  const size = 19
  const taken = new Taken(W, H)
  taken.addBox({ x: 0, y: 0, ...TITLE })
  taken.addBox({ x: 0, y: H - 44, w: W - 1, h: 43 })
  taken.addBox({ x: box.x - 8, y: box.y - 8, w: box.w + 16, h: box.h + 16 })
  takeLines(taken, hill, lines)
  const elsewhere = new Set(unclear)
  const unnamed: string[] = []
  pen.layer('runs', 'Runs and lifts', () => drawLines(pen, hill, lines, W, H, size, elsewhere))
  pen.layer('heights', 'Heights', () => writeCallouts(pen, taken, landmarks(page, hill, built), size * 1.05))
  pen.layer('names', 'Names', () => unnamed.push(...writeNames(pen, taken, hill, lines, size, elsewhere)))

  pen.panel(box, 10, '#ffffff', 18)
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
    drawLines(inset, hill, drawn, INSET.w, INSET.h, size * 0.86)
    const left = writeNames(inset, claimed, hill, { ...drawn, areas: {} }, size * 0.86)
    unnamed.push(...left.filter((run) => unclear.some((id) => id === run)))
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
  pen.layer('key', 'Key', () => drawKey(pen, hill, { ...box, y: box.y + box.h - key }))

  pen.write(name, EDGE + 6, 92, Math.min(92, (92 * 1500) / pen.width(name, 92)), '#ffffff')
  pen.write(
    `Painted from terrain and OpenStreetMap, ${looking(page.view.bearing)}. Not to scale.`,
    EDGE + 8,
    168,
    28,
    '#ffffff',
  )
  pen.rect({ x: 0, y: H - 38, w: W, h: 38 }, '#ffffff', 0.86)
  pen.write(
    `Not the resort's own map, and not for finding your way. Shows no closures.   Runs, lifts, roads and buildings © OpenStreetMap contributors (ODbL), ${hill.osmDate}.  Heights © Mapterhorn.  Trees: ${request.credit}`,
    EDGE,
    H - 18,
    17,
    '#16202b',
  )
  const images = [ink.canvas.transferToImageBitmap()]
  while (images[images.length - 1].width > 1000) {
    const last = images[images.length - 1]
    images.push(await createImageBitmap(last, { resizeWidth: Math.round(last.width / 2), resizeQuality: 'high' }))
  }
  const sheet = { width: W * pen.points, height: H * pen.points, ops: pen.ops }
  post({ kind: 'done', images, picture, sheet, unnamed, seconds: (performance.now() - began) / 1000 }, images)
}

self.onmessage = ({ data }: MessageEvent<PosterRequest>) => {
  make(data).catch((error: unknown) =>
    post({ kind: 'failed', message: error instanceof Error ? error.message : String(error) }),
  )
}
