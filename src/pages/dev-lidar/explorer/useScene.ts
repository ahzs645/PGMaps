import { useMemo, useState, useCallback } from 'react'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { useSketch } from '@/components/ui/use-sketch'
import type { SceneSketchShape } from '@/lib/geo/mapSketch'
import { availableAttributes, channelFor, pointColors, type Attribute } from './attributes'
import type { Orthophoto } from './overview/location/orthophoto'
import { buildBackdrop } from './overlays/backdrop'
import { pointAt, type Cloud, type Coordinates } from './cloud'
import type { DetailPick } from './detail/tiles'
import { FOUND } from './split/found'
import { useFindTrees } from './split/useFindTrees'
import { startBox } from './tools/clip'
import { sceneStats, type SceneStats } from './tools/measure'
import {
  colorPoints,
  dimmedColors,
  gridGeometry,
  instanceScores,
  sampleHull,
  guides,
  NO_FILTERS,
  pointLayout,
  selectRows,
  selectedGrid,
  surfaceValues,
  LAYER_KINDS,
  type LayerKind,
  type SceneMode,
  type Filters,
  type Bounds,
} from './sceneData'
import { assembleLayers, layerAt, pickOutline } from './sceneAssembly'
import { linkedCamera } from './rasters/rasterSettings'
import { keptLook } from './looks'
import { HOME, pointMode, tileStyle, readView, viewHash, type ViewState } from './viewState'

type Selection = ReturnType<typeof selectRows>
/** A tool whose card floats over the scene, as on the maps. One is open at a time. */
export type SceneCard = 'measure' | 'clip' | 'trees' | 'notes'
/** Cells of one grid layer. Only the layer being styled uses the chosen colour range and minimum count. */
function useGridLayer(cloud: Cloud, selection: Selection, s: ViewState, kind: 'voxels' | 'surface', alone: boolean) {
  const styled = s.mode === kind
  const on = styled || s.also.includes(kind)
  const voxels = kind === 'voxels'
  const minimum = styled ? s.minimum : 1
  const scale = styled ? s.scale : null
  // Elevations above sea level share no origin with heights above ground. Beside other layers, map them flat.
  const flat = s.flat || (!alone && (s.surface === 'elevation' || s.surface === 'terrain'))
  const grid = useMemo(
    () => (on ? selectedGrid(cloud, selection.rows, s.cell, voxels ? 3 : 2) : null),
    [cloud, selection, s.cell, on, voxels],
  )
  const values = useMemo(
    () => (grid ? (voxels ? grid.counts : surfaceValues(grid, s.surface, cloud, selection.rows)) : null),
    [grid, voxels, cloud, s.surface, selection],
  )
  const domain = useMemo(() => (values ? numericDomain(values) : null), [values])
  const cells = useMemo(
    () =>
      grid && values
        ? gridGeometry(grid, values, {
            voxels,
            minimum,
            size: s.cell,
            ramp: s.ramp,
            reverse: s.reverse,
            flat,
            field: s.surface,
            domain: scale,
          })
        : null,
    [grid, values, minimum, s.cell, s.ramp, s.reverse, flat, s.surface, voxels, scale],
  )
  return { grid, values, domain, cells }
}

export function useScene(opened: Cloud, hash: string, onAttribute?: () => void) {
  const [initial] = useState(() => readView(opened, hash))
  const [s, setState] = useState<ViewState>(() => ({ ...initial.state, ...keptLook(hash) }))
  const [photo, setPhoto] = useState<Orthophoto | null>(null)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [boundary, setBoundary] = useState<Uint8Array | null>(null)
  const [camera, setCamera] = useState<SceneCamera>(() => linkedCamera(opened, hash) ?? initial.camera)
  const [picked, setPickedRow] = useState<number | null>(initial.picked)
  const [nearPick, setNear] = useState<DetailPick | null>(null)
  const [bucket, setBucket] = useState<{ grid: ReturnType<typeof selectedGrid>; index: number } | null>(null)
  const [sourceView, setSourceView] = useState<{
    state: ViewState
    camera: SceneCamera
    picked: number | null
    near: DetailPick | null
  } | null>(null)
  const [card, setCard] = useState<SceneCard | null>(null)
  const measure = useSketch<Coordinates, SceneSketchShape, SceneStats>(sceneStats, 'line')
  /** Pick a return of the overview, or nothing. */
  const setPicked = useCallback((row: number | null) => {
    setPickedRow(row)
    setNear(null)
  }, [])
  // Styles of layers that stay in the scene while another one is being styled.
  const [looks, setLooks] = useState<Partial<Record<SceneMode, Pick<ViewState, 'scale' | 'minimum'>>>>({})
  /** Colour the trees that were found, or go back to a model that is still there. */
  const trees = useFindTrees(opened, hash, (found) => {
    setSourceView(null)
    setNear(null)
    setState((old) => {
      if (!found && old.model !== FOUND) return old
      const [first] = opened.models
      const keep = found || availableAttributes(opened, first).includes(old.attribute)
      return {
        ...old,
        model: found ? FOUND : first.id,
        attribute: found ? 'instance' : keep ? old.attribute : 'height',
        dimLowScores: false,
        scale: null,
        filters: { ...old.filters, segment: null, field: null, hidden: [] },
      }
    })
  })
  const { cloud } = trees
  const patch = useCallback(
    (changes: Partial<ViewState>) =>
      setState((old) => {
        const next = { ...old, ...changes }
        if (
          next.dimLowScores &&
          (changes.dimLowScores || changes.mode || changes.also || changes.model || changes.attribute) &&
          !instanceScores(cloud, pointMode(next), next.model, next.attribute)
        )
          next.dimLowScores = false
        return next
      }),
    [cloud],
  )
  const filter = (changes: Partial<Filters>) => patch({ filters: { ...s.filters, ...changes } })
  const model = cloud.models.find((m) => m.id === s.model) ?? cloud.models[0]
  const height = useMemo(() => channelFor(cloud, cloud.models[0], 'height'), [cloud])
  const channel = useMemo(
    () => (s.attribute === 'height' ? height : channelFor(cloud, model, s.attribute)),
    [cloud, height, model, s.attribute],
  )
  // Changing colour does not affect row membership unless a field or category
  // filter depends on that colour channel. Likewise, only assignment and segment
  // filters read the model directly. Avoid invalidating grids and point buffers.
  const { height: range, field, assigned, section, segment, tile, box: clip } = s.filters
  const hidden = s.filters.hidden.length ? s.filters.hidden : null
  const filterChannel = field || hidden ? channel : height
  const filterModel = assigned || segment !== null ? model : cloud.models[0]
  const selection = useMemo(
    () =>
      selectRows(
        cloud,
        filterChannel,
        filterModel,
        { height: range, field, assigned, section, segment, tile, hidden: hidden ?? [], box: clip },
        boundary,
      ),
    [cloud, filterChannel, filterModel, range, field, assigned, section, segment, tile, hidden, clip, boundary],
  )
  const isPoints = s.mode === 'points'
  const near = isPoints ? nearPick : null
  const hasPoints = isPoints || s.also.includes('points')
  // The colour range belongs to the styled layer. Beside another layer, returns keep the range of their filter.
  const pointScale = isPoints ? s.scale : field
  const alone = !s.also.length
  const pointsMode = pointMode(s)
  const scores = useMemo(
    () => instanceScores(cloud, pointsMode, s.model, s.attribute),
    [cloud, pointsMode, s.model, s.attribute],
  )
  const baseColors = useMemo(
    () => (hasPoints ? pointColors(cloud, channel, s.ramp, s.reverse, pointScale ?? channel.domain) : null),
    [cloud, channel, hasPoints, s.ramp, s.reverse, pointScale],
  )
  const colors = useMemo(
    () => (baseColors && scores && s.dimLowScores ? dimmedColors(baseColors, scores) : baseColors),
    [baseColors, scores, s.dimLowScores],
  )
  const pinned = s.budget < (s.ghost ? cloud.ids.length : selection.rows.length) ? picked : null
  const layout = useMemo(
    () => (hasPoints ? pointLayout(cloud, selection, s.ghost, s.budget, pinned) : null),
    [hasPoints, cloud, selection, s.ghost, s.budget, pinned],
  )
  const points = useMemo(
    () => (layout && colors ? colorPoints(layout, colors, selection.visible) : null),
    [layout, colors, selection.visible],
  )
  const voxelLayer = useGridLayer(cloud, selection, s, 'voxels', alone)
  const surfaceLayer = useGridLayer(cloud, selection, s, 'surface', alone)
  const { grid, values, domain: gridDomain, cells } = s.mode === 'voxels' ? voxelLayer : surfaceLayer
  // Exports and legends describe the styled layer, whichever others are drawn with it.
  const geometry = isPoints ? points : cells
  const pointsShown = hasPoints && !(isPoints && s.hidePoints)
  const assembled = useMemo(
    () => assembleLayers(pointsShown ? points : null, voxelLayer.cells, surfaceLayer.cells),
    [pointsShown, points, voxelLayer.cells, surfaceLayer.cells],
  )
  const selectedCell = grid && bucket?.grid === grid && grid.counts[bucket.index] >= s.minimum ? bucket.index : null
  const active = isPoints ? picked : selectedCell
  const drawn = geometry?.indices
  const displayIndex = useMemo(() => (active !== null && drawn ? drawn.indexOf(active) : -1), [active, drawn])
  const first = assembled.layers.length > 0 && assembled.layers[0].kind === s.mode
  const highlight = useMemo(() => {
    if (near) return pickOutline(pointAt(near.cloud, near.row), [0.25, 0.25, 0.25])
    if (first || active === null || displayIndex < 0) return undefined
    if (isPoints) return pickOutline(pointAt(cloud, active), [0.25, 0.25, 0.25])
    if (!cells) return undefined
    const k = displayIndex * 3
    const half = s.cell / 2
    const [x, y, z] = cells.positions.subarray(k, k + 3)
    const tall = (cells.columnHeights?.[displayIndex] ?? s.cell) / 2
    return pickOutline([x, y, z + tall], [half, half, 0.02])
  }, [near, first, active, displayIndex, isPoints, cloud, cells, s.cell])
  const hull = useMemo(() => (s.hull ? sampleHull(cloud) : undefined), [s.hull, cloud])
  const flatLayer = useMemo(
    () =>
      s.sheet
        ? buildBackdrop(cloud, s.sheet, {
            metric: s.metric,
            compare: s.compare,
            ramp: s.ramp,
            reverse: s.reverse,
            photo,
          })
        : null,
    [cloud, s.sheet, s.metric, s.compare, s.ramp, s.reverse, photo],
  )
  // Never place an opaque reference sheet between the camera and the scene.
  const backdrop = camera.elevation > 0 ? flatLayer : null
  const shown = useMemo(
    () => [voxelLayer.cells, surfaceLayer.cells].filter((layer) => layer !== null),
    [voxelLayer.cells, surfaceLayer.cells],
  )
  const base = shown.length ? Math.min(...shown.map((layer) => layer.lower)) : 0
  // An elevation surface on its own sits hundreds of metres above the plot frame. Take the sheet along.
  const sheetLift = shown.length && base > cloud.heightRange[1] ? base : 0
  const lines = useMemo(() => {
    const cell = tile !== null ? cloud.tiles?.[tile - 1].fm : null
    const tileOrigin: [number, number] | undefined = cell
      ? [cell.tile_xmin - cloud.origin[0], cell.tile_ymin - cloud.origin[1]]
      : undefined
    return guides(cloud.size, s.grid, { section, tile, box: clip }, base, s.light, tileOrigin, hull)
  }, [cloud, s.grid, section, tile, clip, base, s.light, hull])
  const bounds = useMemo<Bounds>(() => {
    const box = selection.bounds
    const grids = shown.length > 0
    const sheetLow = flatLayer ? flatLayer.lower + sheetLift : Infinity
    const low = grids ? Math.min(base, sheetLow) : Math.min(flatLayer?.lower ?? cloud.heightRange[0], 0),
      high = grids
        ? Math.max(...shown.map((layer) => layer.upper), pointsShown ? cloud.heightRange[1] : -Infinity)
        : cloud.heightRange[1]
    if (cloud.detailTile && (!s.fit || !box || s.ghost || selection.rows.length === cloud.ids.length)) {
      const x = ((cloud.detailTile - 1) % 5) * 20,
        y = Math.floor((cloud.detailTile - 1) / 5) * 20
      return [x, y, low, x + 20, y + 20, high]
    }
    if (s.fit && box && (!isPoints || !s.ghost)) {
      const margin = Math.max(0.75, (box[3] - box[0] + box[4] - box[1]) * 0.025)
      return [
        box[0] - margin,
        box[1] - margin,
        grids ? low : Math.min(box[2] - 0.5, flatLayer?.lower ?? Infinity),
        box[3] + margin,
        box[4] + margin,
        grids ? high : box[5] + 0.5,
      ]
    }
    return [0, 0, low, cloud.size, cloud.size, high]
  }, [cloud, selection, shown, base, sheetLift, pointsShown, s.fit, isPoints, s.ghost, flatLayer])

  function updateMode(mode: SceneMode) {
    if (mode === s.mode && !s.also.length) return
    setBucket(null)
    if (mode !== 'points') stopMeasuring()
    patch({ also: [], ...(mode === s.mode ? {} : styleFor(mode)) })
  }
  function styleFor(mode: SceneMode, keep = false): Partial<ViewState> {
    const last = keep ? looks[mode] : undefined
    return last ? { mode, ...last } : { mode, scale: mode === 'points' ? s.filters.field : null, minimum: 1 }
  }
  /** Open one tool's card, or close the one that is open. Only returns can be measured, so they come back. */
  function openCard(next: SceneCard | null) {
    if (next === card) return
    measure.clear()
    setCard(next)
    if (next) showPoints()
    if (next === 'measure') measure.start(measure.state.shape)
    if (next === 'clip' && !clip) {
      const at = near ? pointAt(near.cloud, near.row) : picked !== null ? pointAt(cloud, picked) : null
      filter({ box: startBox(cloud, at) })
    }
  }
  const stopMeasuring = () => {
    if (card === 'measure') openCard(null)
  }
  /** The layers drawn now, without the returns hidden above a sheet. */
  const shownKinds: LayerKind[] = LAYER_KINDS.filter((kind) =>
    kind === 'points' ? pointsShown : s.mode === kind || s.also.includes(kind),
  )
  const others = (kinds: LayerKind[], mode: SceneMode) => LAYER_KINDS.filter((k) => k !== mode && kinds.includes(k))
  function showPoints() {
    if (pointsShown) return
    if (isPoints || !shownKinds.length) patch({ ...(isPoints ? {} : styleFor('points')), hidePoints: false })
    else patch({ also: others([...shownKinds, 'points'], s.mode) })
  }
  function hideAll() {
    setBucket(null)
    setPicked(null)
    if (card !== 'clip') openCard(null)
    patch({ ...(isPoints ? {} : styleFor('points')), also: [], hidePoints: true, sheet: null })
  }
  /** Make one of the shown layers the styled one. The others stay in the scene. */
  function styleLayer(kind: LayerKind) {
    if (kind === s.mode) return
    setLooks({ ...looks, [s.mode]: { scale: s.scale, minimum: s.minimum } })
    patch({ ...styleFor(kind, true), also: others([...shownKinds, kind], kind), hidePoints: false })
  }
  function toggleLayer(kind: LayerKind) {
    setBucket(null)
    if (!shownKinds.includes(kind)) {
      // Returns hidden above a sheet have no other layer to style. Otherwise the styled layer stays put.
      if (!shownKinds.length && kind !== s.mode) patch({ ...styleFor(kind), also: [], hidePoints: false })
      else patch({ also: others([...shownKinds, kind], s.mode), hidePoints: false })
      return
    }
    if (kind === 'points') stopMeasuring()
    const rest = shownKinds.filter((k) => k !== kind)
    if (kind !== s.mode) patch({ also: others(rest, s.mode) })
    else if (rest.length) patch({ ...styleFor(rest[0], true), also: others(rest, rest[0]) })
    else {
      // An empty scene keeps the points as its styled layer, so their colours are ready when they return.
      setPicked(null)
      patch({ ...(kind === 'points' ? {} : styleFor('points')), also: [], hidePoints: true })
    }
  }
  function attribute(next: Attribute) {
    patch({ attribute: next, hidePoints: false, scale: null, filters: { ...s.filters, hidden: [], field: null } })
  }
  function goToAttribute(next: Attribute, modelId?: string) {
    const target = modelId ? cloud.models.find((m) => m.id === modelId) : model
    if (!target || !availableAttributes(cloud, target).includes(next)) return
    const id = picked === null ? -1 : target.instance[picked]
    const segment = target === model ? s.filters.segment : s.filters.segment !== null && id >= 0 ? id : null
    setBucket(null)
    patch({
      mode: 'points',
      // Colouring returns that are already in the scene leaves the layers beside them alone.
      also: pointsShown ? others(shownKinds, 'points') : [],
      attribute: next,
      hidePoints: false,
      model: target.id,
      scale: null,
      minimum: 1,
      fit: s.fit && (s.filters.segment === null || segment !== null),
      filters: { ...s.filters, segment, field: null, hidden: [] },
    })
    onAttribute?.()
  }
  function changeModel(id: string) {
    const next = cloud.models.find((m) => m.id === id)!
    const instance = picked === null ? -1 : next.instance[picked]
    const segment = s.filters.segment !== null && instance >= 0 ? instance : null
    patch({
      model: id,
      attribute: availableAttributes(cloud, next).includes(s.attribute) ? s.attribute : 'instance',
      scale: null,
      fit: s.fit && (s.filters.segment === null || segment !== null),
      filters: { ...s.filters, segment, field: null, hidden: [] },
    })
  }
  const segmentOf = ({ cloud: piece, row }: DetailPick) =>
    piece.models.find((m) => m.id === s.model)?.instance[row] ?? -1
  /** Selecting an item also makes its layer the styled one, so the toolbar and legend describe what was picked. */
  function pick(index: number | null) {
    const hit = index === null ? null : layerAt(assembled.layers, index)
    if (!hit) {
      setPicked(null)
      setBucket(null)
      return
    }
    styleLayer(hit.kind)
    if (hit.kind !== 'points') {
      const layer = (hit.kind === 'voxels' ? voxelLayer : surfaceLayer).grid
      if (layer) setBucket({ grid: layer, index: hit.item })
      return
    }
    setBucket(null)
    setPicked(hit.item)
    if (cloud.tileIds && s.filters.tile === null) patch({ tile: cloud.tileIds[hit.item] })
  }
  /** Show only the segment of the picked return. */
  function isolate(index = picked) {
    const id = index === null ? near && segmentOf(near) : selection.visible[index] ? model.instance[index] : null
    if (id === null || id < 0) return
    if (s.filters.segment === null) setSourceView({ state: s, camera, picked: index, near })
    if (index !== picked) setPicked(index)
    patch({
      mode: 'points',
      also: [],
      attribute: 'instance',
      hidePoints: false,
      scale: null,
      filters: { ...NO_FILTERS, segment: id },
      fit: true,
      ghost: false,
    })
    setCamera({ ...camera, zoom: 1, panX: 0, panY: 0 })
  }
  function leaveIsolation() {
    if (!sourceView) return resetFilters()
    const restored = sourceView.state
    setState(restored.sheet === 'orthophoto' && !photo ? { ...restored, sheet: null, hidePoints: false } : restored)
    setCamera(sourceView.camera)
    setPickedRow(sourceView.picked)
    setNear(sourceView.near)
    setBucket(null)
    setSourceView(null)
  }
  function showTile(tile: number) {
    setSourceView(null)
    setBoundary(null)
    setPicked(null)
    stopMeasuring()
    patch({
      ...tileStyle(s),
      mode: 'points',
      also: [],
      tile,
      hidePoints: false,
      scale: null,
      filters: { ...NO_FILTERS, tile },
      fit: true,
      ghost: false,
    })
    setCamera(HOME)
  }
  function resetFilters() {
    setSourceView(null)
    setBoundary(null)
    patch({ filters: NO_FILTERS, fit: !!cloud.detailTile, minimum: 1, ghost: false })
    setCamera(HOME)
    setBucket(null)
  }
  function changeSection(axis: 'x' | 'y' | null) {
    const old = s.filters.section
    const k = axis === 'x' ? 0 : 1
    const box = selection.bounds
    const center =
      old?.axis === axis
        ? old.center
        : box && (boundary || s.filters.tile !== null || s.filters.segment !== null || cloud.detailTile)
          ? (box[k] + box[k + 3]) / 2
          : cloud.size / 2
    filter({ section: axis ? { axis, center, width: old?.width ?? Math.min(10, cloud.size) } : null })
    if (axis) patch({ ghost: false })
  }
  return {
    cloud,
    /** The plot as it was opened, without trees that were found here. Files and workers are bound to it. */
    opened,
    trees,
    s,
    patch,
    channel,
    model,
    canDimScores: !!scores,
    selection,
    filter,
    height,
    colors,
    /** The colour range of the returns, whichever layer is being styled. */
    pointRange: pointScale ?? channel.domain,
    geometry,
    grid,
    values,
    gridDomain,
    selectedCell,
    chooseCell: (index: number) => {
      if (grid && Number.isInteger(index) && grid.counts[index] >= s.minimum) setBucket({ grid, index })
    },
    displayIndex,
    /** Every visible layer, ready for one PointScene. */
    layers: assembled,
    highlight,
    shownKinds,
    pointsShown,
    styleLayer,
    toggleLayer,
    showPoints,
    hideAll,
    sheetLift,
    grids: { voxels: voxelLayer, surface: surfaceLayer },
    bounds,
    lines,
    hull,
    backdrop,
    photo,
    photoOpen,
    setPhotoOpen,
    attachPhoto: (next: Orthophoto | null) => {
      setPhoto(next)
      setPhotoOpen(false)
      if (next) {
        if (camera.elevation <= 0) setCamera({ ...camera, elevation: 28 })
        patch({ sheet: 'orthophoto', hidePoints: false })
      } else if (s.sheet === 'orthophoto') patch({ sheet: null, hidePoints: false })
    },
    points,
    picked,
    setPicked,
    boundary,
    setBoundary,
    camera,
    setCamera,
    /** A return of a piece that loaded for the view, when that is what was picked. */
    near,
    pickNear: (pick: DetailPick) => {
      setPickedRow(null)
      setBucket(null)
      styleLayer('points')
      setNear(pick)
    },
    /** The picked return's place, whichever piece it is in. */
    pickedAt: near ? pointAt(near.cloud, near.row) : isPoints && picked !== null ? pointAt(cloud, picked) : null,
    card,
    openCard,
    measure,
    updateMode,
    attribute,
    changeModel,
    goToAttribute,
    pick,
    /** Where a pick is, for a tool that only needs the place. Null for a cell. */
    returnAt: (index: number) => {
      const hit = layerAt(assembled.layers, index)
      return hit?.kind === 'points' ? pointAt(cloud, hit.item) : null
    },
    /** Drop a pick, when something outside these layers is selected. */
    clearPick: () => {
      setPicked(null)
      setBucket(null)
    },
    isolate,
    leaveIsolation,
    canReturn: s.filters.segment !== null && sourceView !== null,
    showTile,
    resetFilters,
    changeSection,
    // Trees that were found here travel as the search that found them: another browser opens the plot without them.
    share: () => {
      if (s.model !== FOUND) return viewHash(cloud, s, camera, picked)
      const [first] = opened.models
      const shared: ViewState = {
        ...s,
        model: first.id,
        attribute: availableAttributes(opened, first).includes(s.attribute) ? s.attribute : 'height',
        scale: null,
        filters: { ...s.filters, segment: null, field: null, hidden: [] },
      }
      return viewHash(opened, shared, camera, picked) + (s.attribute === 'instance' ? trees.code : '')
    },
  }
}
export type SceneController = ReturnType<typeof useScene>
