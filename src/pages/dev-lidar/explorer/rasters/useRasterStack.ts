import { useCallback, useEffect, useMemo, useState } from 'react'
import { NAZKO, type Cloud } from '../cloud'
import { columnTriangles, joinTriangles, shiftBy } from '../sceneAssembly'
import { HOME } from '../viewState'
import type { ReturnStyle } from './OverlayControls'
import { indexAt, tileCell, tileNumber, tileProduct } from './overlays'
import { cellCentre, pointProducts, surveyProducts, terrainProduct, type Frame, type Product } from './products'
import { nativeCode, nativeIds, readRasterSettings, restoreLayers, tilesFromLink } from './rasterSettings'
import { stackRenderer, toSheet, type Sheet, type StackSettings } from './stack'

/** Raster grids need the published plot frame. A local file is gridded as the Surface layer instead. */
export const supportsRasters = (cloud: Cloud) =>
  cloud.ids.length > 0 && !cloud.local && cloud.id !== 'local' && !cloud.detailTile

/** What a menu can switch without knowing which of a plot's grids stands for it. */
export type RasterKind = 'terrain' | 'surface' | 'canopy' | 'tiles'
/** The sheets that can stand for each kind, the survey's own first. */
const KINDS: Record<RasterKind, readonly string[]> = {
  terrain: ['dtm'],
  surface: ['dsm', 'height'],
  canopy: ['chm-source', 'chm'],
  tiles: ['tiles'],
}
const isKind = (id: string): id is RasterKind => id in KINDS
const sheetFor = (id: string, has: (id: string) => boolean) => (isKind(id) ? KINDS[id].find(has) : id)

const showSheet = (sheets: Sheet[], name: string, visible: boolean) => {
  const id = sheetFor(name, (id) => sheets.some((s) => s.id === id))
  return { id, sheets: sheets.map((s) => (s.id === id && s.visible !== visible ? { ...s, visible } : s)) }
}

/** Pick numbers of raster cells start here, far above any return, voxel or sheet of the same scene. */
export const STACK_PICKS = 1 << 29

async function readTerrain(url: string, frame: Frame, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw Error('The local Nazko terrain grid is unavailable.')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return terrainProduct(await new Response(stream).json(), frame)
}

interface Layers {
  /** The order and styles a view code leaves out. */
  initial: Sheet[]
  sheets: Sheet[]
  active: string
  settings: StackSettings
}

function startLayers(
  cloud: Cloud,
  products: ReturnType<typeof pointProducts>,
  ground: Product | null,
  hash: string,
  reveal: boolean,
) {
  const { dsm, canopies, frame } = products
  const { layers } = surveyProducts(cloud.rasters, cloud.id, frame)
  const metrics = cloud.tiles?.length ? [{ ...toSheet(tileProduct(cloud)), visible: false }] : []
  const sheets = (list: (Product | false | null | undefined)[], visible = true) =>
    list.flatMap((p) => (p ? [{ ...toSheet(p), visible }] : []))
  let initial: Sheet[]
  if (layers.dtm || layers.dsm || layers.chm) {
    // Prefer the source products and keep the sample-based alternatives available for comparison.
    initial = [
      ...sheets([layers.chm ?? canopies[0], layers.dsm ?? dsm, layers.dtm ?? ground]),
      ...metrics,
      ...sheets([layers.dsm && { ...dsm, id: 'height', label: 'Height · maximum' }, layers.chm && canopies[0]], false),
    ]
  } else {
    initial = [...sheets(dsm.id === 'height' ? [dsm, canopies[0]] : [canopies[0], dsm, ground]), ...metrics]
  }
  const restored = restoreLayers(cloud, initial, canopies, readRasterSettings(cloud, hash), (key, mode) =>
    tileProduct(cloud, key, mode),
  )
  return {
    initial,
    active: restored.active,
    settings: restored.settings,
    tile: restored.tile,
    // A plot opens with its returns alone. A raster link opens with the sheets it names.
    sheets: reveal ? restored.sheets : restored.sheets.map((sheet) => ({ ...sheet, visible: false })),
  }
}

const linkedRasters = (hash: string) => new URLSearchParams(hash.slice(1, 2001)).get('panel') === 'rasters'

/**
 * The raster sheets of one plot, drawn below its returns. Nothing is gridded until a sheet can be listed: `wanted`
 * turns on when the Layers panel opens. Sheets, local files and the picked position last as long as the plot is open.
 */
export function useRasterStack(cloud: Cloud, link: string, wanted: boolean, terrainUrl?: string) {
  const [hash] = useState(() => tilesFromLink(cloud, link) ?? link)
  const supported = supportsRasters(cloud)
  const [started, setStarted] = useState(supported && (wanted || linkedRasters(hash)))
  if (supported && wanted && !started) setStarted(true)
  const products = useMemo(() => (started ? pointProducts(cloud) : null), [cloud, started])
  const survey = useMemo(
    () => (products ? surveyProducts(cloud.rasters, cloud.id, products.frame) : null),
    [cloud, products],
  )
  const local = products && cloud.id === NAZKO && !survey?.layers.dtm ? terrainUrl : undefined
  const [terrain, setTerrain] = useState<{ url: string; layer: Product | null; warning?: string } | null>(null)
  const frame = products?.frame
  useEffect(() => {
    if (!local || !frame) return
    const request = new AbortController()
    readTerrain(local, frame, request.signal)
      .then((layer) => {
        if (!request.signal.aborted) setTerrain({ url: local, layer })
      })
      .catch(() => {
        if (!request.signal.aborted)
          setTerrain({
            url: local,
            layer: null,
            warning: 'The local DTM could not be read or aligned. Sampled layers remain available.',
          })
      })
    return () => request.abort()
  }, [local, frame])
  const reading = !!local && terrain?.url !== local
  const ground = (local ? terrain?.layer : null) ?? products?.dtm ?? null
  const [layers, setLayers] = useState<Layers | null>(null)
  const [revealed, setRevealed] = useState(linkedRasters(hash))
  const [centre, setCentre] = useState<[number, number] | null>(null)
  // Sheets switched before the grids are ready.
  const [asked, setAsked] = useState<Readonly<Record<string, boolean>>>({})
  if (products && !reading && !layers) {
    const { tile, ...start } = startLayers(cloud, products, ground, hash, revealed)
    for (const [name, visible] of Object.entries(asked)) {
      const next = showSheet(start.sheets, name, visible)
      start.sheets = next.sheets
      if (visible && next.id) start.active = next.id
    }
    setLayers(start)
    const grid = tile && start.sheets.find((s) => s.tile)?.grid
    if (grid) setCentre(cellCentre(products.frame, tileCell(tile, grid.width), grid))
  }

  const edit = (change: (current: Layers) => Partial<Layers>) =>
    setLayers((current) => (current ? { ...current, ...change(current) } : current))
  const update = (id: string, patch: Partial<Sheet>) =>
    edit(({ sheets }) => ({ sheets: sheets.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))

  const visible = layers?.sheets.some((s) => s.visible) ?? false
  const render = useMemo(() => (frame ? stackRenderer(frame) : null), [frame])
  const sheets = layers?.sheets
  const settings = layers?.settings
  const stack = useMemo(
    () => (render && visible && sheets && settings ? render(sheets, settings) : null),
    [render, visible, sheets, settings],
  )
  const mesh = useMemo(() => {
    if (!stack) return null
    const { geometry, count } = stack
    const columns = geometry.positions.length / 3
    const layerOf = (i: number) => stack.pick(i)?.layer
    const starts = Array.from({ length: columns }, (_, i) => i).filter((i) => !i || layerOf(i) !== layerOf(i - 1))
    return joinTriangles(
      columns ? columnTriangles({ ...geometry, indices: [] }, 0, true, starts) : undefined,
      count > columns ? geometry.triangles : undefined,
    )
  }, [stack])
  const depth = stack?.geometry.bounds[5] ?? 0
  const offset = useMemo<[number, number]>(
    () => (frame ? [frame.west - cloud.origin[0], frame.north - frame.height - cloud.origin[1]] : [0, 0]),
    [frame, cloud],
  )
  /** Put the stack directly below `top`, in the local metres of the main scene. Copies the mesh, so memoize it. */
  const place = useCallback(
    (top: number) => {
      const shift: [number, number, number] = [offset[0], offset[1], top - depth]
      return {
        shift,
        lower: top - depth,
        triangles: mesh ? shiftBy(mesh, shift, STACK_PICKS) : undefined,
        lines: stack ? shiftBy(stack.geometry.lines, shift) : undefined,
      }
    },
    [mesh, stack, offset, depth],
  )

  const active = sheets?.find((s) => s.id === layers?.active) ?? sheets?.[0] ?? null
  const tileSheet = sheets?.find((s) => s.tile)
  const tileIndex = frame && centre && tileSheet ? indexAt(frame, centre, tileSheet) : -1
  const tile = tileSheet?.grid && tileIndex >= 0 ? tileNumber(tileIndex, tileSheet.grid.width) : null
  const ids = nativeIds(cloud)
  if (terrainUrl) ids.add('dtm')
  const listed = (id: string) => (sheets ? sheets.some((s) => s.id === id) : ids.has(id))
  const isShown = (name: string) => {
    const id = sheetFor(name, listed)
    return layers ? !!sheets?.find((s) => s.id === id)?.visible : (asked[name] ?? false)
  }

  return {
    supported,
    /** What `toggle` can switch on this plot, known before the grids are made. */
    kinds: supported ? (Object.keys(KINDS) as RasterKind[]).filter((kind) => KINDS[kind].some(listed)) : [],
    isShown,
    /**
     * Show or hide one sheet, by its id or its kind, and leave the others alone. A shown sheet becomes the active
     * one. Called before the grids are ready, it starts them and applies once they are.
     */
    toggle(name: string, visible = !isShown(name)) {
      if (!supported) return
      setStarted(true)
      if (!layers) return setAsked((now) => ({ ...now, [name]: visible }))
      edit((now) => {
        const { id, sheets } = showSheet(now.sheets, name, visible)
        return visible && id ? { sheets, active: id } : { sheets }
      })
    },
    /** The sheets can be listed. False while a terrain file is read. */
    ready: !!layers,
    reading,
    products,
    frame,
    sheets: sheets ?? [],
    settings,
    active,
    warning:
      terrain?.warning ??
      (cloud.id === NAZKO && !local && !cloud.rasters?.dtm ? 'This build contains no Nazko DTM.' : undefined),
    gridWarning: survey?.warning,
    visible,
    stack,
    place,
    centre,
    setCentre,
    /** Both models' metrics for every tile, in the order of their numbers from 1. */
    tiles: cloud.tiles,
    /** The tile at the picked position, whichever sheet was picked. */
    tile,
    selectTile(next: number | null) {
      if (next === null) return setCentre(null)
      if (!frame || !tileSheet?.grid) return
      setCentre(cellCentre(frame, tileCell(next, tileSheet.grid.width), tileSheet.grid))
      edit(() => ({ active: tileSheet.id }))
    },
    update,
    select: (id: string) => edit(() => ({ active: id })),
    /** Show these sheets and hide the rest. */
    showOnly: (ids: readonly string[]) =>
      edit((now) => ({ sheets: now.sheets.map((s) => ({ ...s, visible: ids.includes(s.id) })) })),
    /** Show the sheets a plot starts with. Called before the grids are ready, it applies once they are. */
    showDefaults: () => {
      setRevealed(true)
      edit((now) => ({
        sheets: now.sheets.map((s) => ({
          ...s,
          visible: now.initial.find((i) => i.id === s.id)?.visible ?? true,
        })),
      }))
    },
    setSheets: (change: (sheets: Sheet[]) => Sheet[]) => edit((now) => ({ sheets: change(now.sheets) })),
    configure: (patch: Partial<StackSettings>) => edit((now) => ({ settings: { ...now.settings, ...patch } })),
    add: (sheet: Sheet) => edit((now) => ({ sheets: [sheet, ...now.sheets], active: sheet.id })),
    remove: (id: string) =>
      edit((now) => {
        const sheets = now.sheets.filter((s) => s.id !== id)
        return { sheets, active: now.active === id ? sheets[0].id : now.active }
      }),
    /** Record the position of a raster pick. Returns false when the number belongs to another layer. */
    pick(index: number) {
      if (!stack || !frame || !sheets || index < STACK_PICKS) return false
      const hit = stack.pick(index - STACK_PICKS)
      if (!hit) return false
      const sheet = sheets[hit.layer]
      const k = 3 * (index - STACK_PICKS)
      setCentre(
        sheet.tile
          ? cellCentre(frame, hit.cell, sheet.grid)
          : [frame.west + stack.geometry.positions[k], frame.north - frame.height + stack.geometry.positions[k + 1]],
      )
      edit(() => ({ active: sheet.id }))
      return true
    },
    /** Native settings for a shared link. Imported files never appear in it. */
    code: (points: ReturnStyle) =>
      layers
        ? nativeCode(cloud, layers.initial, { ...layers, points, camera: HOME, tile: active?.tile ? tile : null })
        : '',
  }
}
export type RasterStack = ReturnType<typeof useRasterStack>
