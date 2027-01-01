import { useMemo, useState, useCallback } from 'react'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { availableAttributes, channelFor, pointColors, type Attribute } from './attributes'
import type { Orthophoto } from './overview/location/orthophoto'
import { buildBackdrop } from './overlays/backdrop'
import { pointAt, type Cloud } from './cloud'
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
  type SceneMode,
  type Filters,
  type Bounds,
} from './sceneData'
import { HOME, tileStyle, readView, viewHash, type ViewState } from './viewState'

export function useScene(cloud: Cloud, hash: string, onAttribute?: () => void) {
  const [initial] = useState(() => readView(cloud, hash))
  const [s, setState] = useState(initial.state)
  const [photo, setPhoto] = useState<Orthophoto | null>(null)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [boundary, setBoundary] = useState<Uint8Array | null>(null)
  const [camera, setCamera] = useState<SceneCamera>(initial.camera)
  const [picked, setPicked] = useState<number | null>(initial.picked)
  const [bucket, setBucket] = useState<{ grid: ReturnType<typeof selectedGrid>; index: number } | null>(null)
  const [sourceView, setSourceView] = useState<{ state: ViewState; camera: SceneCamera; picked: number } | null>(null)
  const [ruler, setRuler] = useState<number[] | null>(null)
  const patch = useCallback(
    (changes: Partial<ViewState>) =>
      setState((old) => {
        const next = { ...old, ...changes }
        if (
          next.dimLowScores &&
          (changes.dimLowScores || changes.mode || changes.model || changes.attribute) &&
          !instanceScores(cloud, next.mode, next.model, next.attribute)
        )
          next.dimLowScores = false
        return next
      }),
    [cloud],
  )
  const filter = (changes: Partial<Filters>) => patch({ filters: { ...s.filters, ...changes } })
  const model = cloud.models.find((m) => m.id === s.model)!
  const height = useMemo(() => channelFor(cloud, cloud.models[0], 'height'), [cloud])
  const channel = useMemo(
    () => (s.attribute === 'height' ? height : channelFor(cloud, model, s.attribute)),
    [cloud, height, model, s.attribute],
  )
  // Changing colour does not affect row membership unless a field or category
  // filter depends on that colour channel. Likewise, only assignment and segment
  // filters read the model directly. Avoid invalidating grids and point buffers.
  const { height: range, field, assigned, section, segment, tile } = s.filters
  const hidden = s.filters.hidden.length ? s.filters.hidden : null
  const filterChannel = field || hidden ? channel : height
  const filterModel = assigned || segment !== null ? model : cloud.models[0]
  const selection = useMemo(
    () =>
      selectRows(
        cloud,
        filterChannel,
        filterModel,
        { height: range, field, assigned, section, segment, tile, hidden: hidden ?? [] },
        boundary,
      ),
    [cloud, filterChannel, filterModel, range, field, assigned, section, segment, tile, hidden, boundary],
  )
  const isPoints = s.mode === 'points',
    voxels = s.mode === 'voxels',
    isGrid = voxels || s.mode === 'surface'
  const scores = useMemo(
    () => instanceScores(cloud, s.mode, s.model, s.attribute),
    [cloud, s.mode, s.model, s.attribute],
  )
  const baseColors = useMemo(
    () => (isPoints ? pointColors(cloud, channel, s.ramp, s.reverse, s.scale ?? channel.domain) : null),
    [cloud, channel, isPoints, s.ramp, s.reverse, s.scale],
  )
  const colors = useMemo(
    () => (baseColors && scores && s.dimLowScores ? dimmedColors(baseColors, scores) : baseColors),
    [baseColors, scores, s.dimLowScores],
  )
  const pinned = s.budget < (s.ghost ? cloud.ids.length : selection.rows.length) ? picked : null
  const layout = useMemo(
    () => (isPoints ? pointLayout(cloud, selection, s.ghost, s.budget, pinned) : null),
    [isPoints, cloud, selection, s.ghost, s.budget, pinned],
  )
  const points = useMemo(
    () => (layout && colors ? colorPoints(layout, colors, selection.visible) : null),
    [layout, colors, selection.visible],
  )
  const grid = useMemo(
    () => (isGrid ? selectedGrid(cloud, selection.rows, s.cell, voxels ? 3 : 2) : null),
    [cloud, selection, s.cell, isGrid, voxels],
  )
  const values = useMemo(
    () => (grid ? (voxels ? grid.counts : surfaceValues(grid, s.surface, cloud, selection.rows)) : null),
    [grid, voxels, cloud, s.surface, selection],
  )
  const gridDomain = useMemo(() => (values ? numericDomain(values) : null), [values])
  const cells = useMemo(
    () =>
      grid && values
        ? gridGeometry(grid, values, {
            voxels,
            minimum: s.minimum,
            size: s.cell,
            ramp: s.ramp,
            reverse: s.reverse,
            flat: s.flat,
            field: s.surface,
            domain: s.scale,
          })
        : null,
    [grid, values, s.minimum, s.cell, s.ramp, s.reverse, s.flat, s.surface, voxels, s.scale],
  )
  const geometry = points ?? cells
  const selectedCell = grid && bucket?.grid === grid && grid.counts[bucket.index] >= s.minimum ? bucket.index : null
  const active = isPoints ? picked : selectedCell
  const drawn = geometry?.indices
  const displayIndex = useMemo(() => (active !== null && drawn ? drawn.indexOf(active) : -1), [active, drawn])
  const endpoints = useMemo(() => ruler?.map((i) => pointAt(cloud, i)) ?? [], [cloud, ruler])
  const hull = useMemo(() => (s.hull ? sampleHull(cloud) : undefined), [s.hull, cloud])
  const flatLayer = useMemo(
    () =>
      isPoints && s.sheet
        ? buildBackdrop(cloud, s.sheet, {
            metric: s.metric,
            compare: s.compare,
            ramp: s.ramp,
            reverse: s.reverse,
            photo,
          })
        : null,
    [isPoints, cloud, s.sheet, s.metric, s.compare, s.ramp, s.reverse, photo],
  )
  // Never place an opaque reference sheet between the camera and the scene.
  const backdrop = camera.elevation > 0 ? flatLayer : null
  const base = cells?.lower ?? 0
  const lines = useMemo(() => {
    const cell = tile !== null ? cloud.tiles?.[tile - 1].fm : null
    const tileOrigin: [number, number] | undefined = cell
      ? [cell.tile_xmin - cloud.origin[0], cell.tile_ymin - cloud.origin[1]]
      : undefined
    return guides(cloud.size, s.grid, { section, tile }, endpoints, base, s.light, tileOrigin, hull)
  }, [cloud, s.grid, section, tile, endpoints, base, s.light, hull])
  const bounds = useMemo<Bounds>(() => {
    const box = selection.bounds
    const low = cells?.lower ?? Math.min(flatLayer?.lower ?? cloud.heightRange[0], 0),
      high = cells?.upper ?? cloud.heightRange[1]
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
        cells ? low : Math.min(box[2] - 0.5, flatLayer?.lower ?? Infinity),
        box[3] + margin,
        box[4] + margin,
        cells ? high : box[5] + 0.5,
      ]
    }
    return [0, 0, low, cloud.size, cloud.size, high]
  }, [cloud, selection, cells, s.fit, isPoints, s.ghost, flatLayer])

  function updateMode(mode: SceneMode) {
    if (mode === s.mode) return
    setBucket(null)
    setRuler(null)
    patch({ mode, scale: mode === 'points' ? s.filters.field : null, minimum: 1 })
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
    setRuler(null)
    patch({
      mode: 'points',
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
  function pick(index: number | null) {
    if (index === null || !geometry) {
      setPicked(null)
      setBucket(null)
      if (ruler) setRuler([])
      return
    }
    const id = geometry.indices[index]
    if (grid) {
      setBucket({ grid, index: id })
    } else {
      setPicked(id)
      if (ruler) setRuler(ruler.length === 2 ? [id] : [...ruler, id])
      if (cloud.tileIds && s.filters.tile === null) patch({ tile: cloud.tileIds[id] })
    }
  }
  function isolate(index: number) {
    const id = model.instance[index]
    if (id < 0 || !selection.visible[index]) return
    if (s.filters.segment === null) setSourceView({ state: s, camera, picked: index })
    setPicked(index)
    setRuler(null)
    patch({
      mode: 'points',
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
    setPicked(sourceView.picked)
    setRuler(null)
    setBucket(null)
    setSourceView(null)
  }
  function showTile(tile: number) {
    setSourceView(null)
    setBoundary(null)
    setPicked(null)
    setRuler(null)
    patch({
      ...tileStyle(s),
      mode: 'points',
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
    setRuler(null)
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
    s,
    patch,
    channel,
    model,
    canDimScores: !!scores,
    selection,
    filter,
    height,
    colors,
    geometry,
    grid,
    values,
    gridDomain,
    selectedCell,
    chooseCell: (index: number) => {
      if (grid && Number.isInteger(index) && grid.counts[index] >= s.minimum) setBucket({ grid, index })
    },
    displayIndex,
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
    ruler,
    setRuler,
    endpoints,
    updateMode,
    attribute,
    changeModel,
    goToAttribute,
    pick,
    isolate,
    leaveIsolation,
    canReturn: s.filters.segment !== null && sourceView !== null,
    showTile,
    resetFilters,
    changeSection,
    share: () => viewHash(cloud, s, camera, picked),
  }
}
export type SceneController = ReturnType<typeof useScene>
