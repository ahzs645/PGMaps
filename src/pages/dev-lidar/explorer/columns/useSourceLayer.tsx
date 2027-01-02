import { useMemo, useState } from 'react'
import type { Cloud } from '../cloud'
import type { ExtraStart, SceneExtra } from '../extras/sceneExtra'
import { ScaleBar } from '../DisplayControls'
import { pickOutline } from '../sceneAssembly'
import { num } from '../viewState'
import { sourcePng } from './sourceExport'
import { SourceInspection } from './SourceInspection'
import { addressIndex, sourceGeometry, sourceRanges } from './sourceScene'
import { placeCentres, sourcePlacement } from './sourcePlacement'
import { encodeSourceSettings, readSourceSettings, type SourceSettings } from './sourceSettings'
import { sourceScale } from './sourceScale'
import { GAP_LIMIT, GAP_SCALE, useCubes } from './useCubes'

export interface SourceLayer extends SceneExtra {
  settings: SourceSettings
  change: (patch: Partial<SourceSettings>) => void
  /** The voxels that pass the layer's own filters. Null while the layer is hidden. */
  view: {
    indices: Uint32Array
    points: number
    /** Cell address of the voxel with the most points. */
    peak: number | null
    /** True when the cubes stand on the terrain the returns use. */
    aligned: boolean
    /** Smaller cubes were asked for, but so many would be drawn that their centres are shown. */
    tooMany: boolean
    drawing: boolean
  } | null
  /** Writes the scale, filters and credit of this layer under a picture of the scene. */
  annotate: (snapshot: Blob) => Promise<Blob>
}

/** The published 0.5 m voxel counts of a survey, as cubes or as their centres. Filters on the returns never reach it. */
export function useSourceLayer(cloud: Cloud, { hash, start }: ExtraStart): SourceLayer {
  const [visible, setVisible] = useState(start)
  const [settings, setSettings] = useState(() => readSourceSettings(cloud, hash))
  const { filter, mode, custom, ramp, reverse, shading, rendering, small, cell } = settings
  const change = (patch: Partial<SourceSettings>) => setSettings((now) => ({ ...now, ...patch }))
  const clear = () => setSettings((now) => (now.cell === null ? now : { ...now, cell: null }))
  const show = (visible: boolean) => {
    setVisible(visible)
    if (!visible) clear()
  }
  const data = visible ? cloud.voxels : undefined
  const ranges = data && sourceRanges(data)
  const scale = useMemo(() => {
    if (!ranges) return null
    return sourceScale(mode === 'custom' ? (custom ?? ranges.full) : ranges[mode], ramp, reverse, shading, mode)
  }, [ranges, mode, custom, ramp, reverse, shading])
  const placement = useMemo(() => (data ? sourcePlacement(cloud, data) : null), [cloud, data])
  const voxels = useMemo(() => {
    if (!data || !scale || !placement) return null
    const { positions, colors, indices, points: total, peak, voxelSize: size } = sourceGeometry(data, filter, scale)
    return { ...placeCentres(positions, indices, data, placement), colors, indices, total, peak, size }
  }, [data, filter, scale, placement])
  const tooMany = small && rendering === 'cubes' && (voxels?.indices.length ?? 0) > GAP_LIMIT
  const cubes = rendering === 'cubes' && !tooMany
  const { made, ready } = useCubes(cubes ? voxels : null, small ? GAP_SCALE : 1)
  const shown = made?.source ?? voxels
  const display = data && voxels && cell !== null ? addressIndex(data.ids, cell, voxels.indices) : -1
  const centres = useMemo(
    () =>
      voxels && {
        positions: voxels.points,
        colors: voxels.colors,
        pickIndices: new Int32Array(voxels.indices.length).map((_, i) => i),
      },
    [voxels],
  )
  const outline = useMemo(() => {
    if (!voxels || display < 0) return undefined
    const [x, y, z] = voxels.points.subarray(3 * display)
    // A little outside the cube, or its own faces would hide the lines.
    const half = voxels.size * 0.52
    return pickOutline([x, y, z], [half, half, half])
  }, [voxels, display])
  const mesh = made?.mesh
  const geometry = useMemo(
    () => centres && { ...(mesh ? { triangles: mesh } : { points: centres }), lines: outline },
    [centres, mesh, outline],
  )
  const size = cloud.voxels?.summary.voxel_size_m[0] ?? 0
  const drawing = cubes && !ready
  const picked = data && display >= 0 ? data.counts[voxels!.indices[display]] : null
  return {
    key: 'source',
    visible,
    show,
    geometry,
    bounds: placement?.bounds,
    settings,
    change,
    view:
      data && voxels
        ? {
            indices: voxels.indices,
            points: voxels.total,
            peak: voxels.peak < 0 ? null : data.ids[voxels.indices[voxels.peak]],
            aligned: !!placement?.columns,
            tooMany,
            drawing,
          }
        : null,
    summary: voxels ? num(voxels.indices.length) + ' source voxels' + (drawing ? ' (drawing cubes…)' : '') : undefined,
    pick(item) {
      if (data && shown && item < shown.indices.length) change({ cell: data.ids[shown.indices[item]] })
    },
    clear,
    inspection:
      data && voxels && display >= 0 ? (
        <SourceInspection
          data={data}
          display={display}
          indices={voxels.indices}
          pick={(index) => change({ cell: index === null ? null : data.ids[voxels.indices[index]] })}
          sliced={!!filter.starts && filter.starts[0] === filter.starts[1]}
          slice={(start) => change({ filter: { ...filter, starts: start === null ? null : [start, start] } })}
        />
      ) : null,
    legend: scale ? (
      <>
        <p className="mb-1.5 font-medium">Points per {num(size, 2)} m source voxel</p>
        <ScaleBar gradient={scale.gradient} domain={scale.domain as [number, number]} picked={picked} />
        <p className="mt-1 text-muted-foreground">{scale.caption} · full survey</p>
      </>
    ) : undefined,
    annotate: async (snapshot) => {
      if (!voxels || !scale || !ranges) return snapshot
      const [min, max] = filter.counts ?? ranges.full
      const [low, high] = filter.starts ?? ranges.height
      const scope =
        num(voxels.indices.length) +
        ' of ' +
        num(cloud.voxels!.ids.length) +
        ' occupied voxels · ' +
        num(voxels.total) +
        ' points in the full survey'
      const limits = [
        num(size, 2) + ' m voxels drawn as ' + (made ? 'cubes' : 'centres'),
        num(min) + '–' + num(max) + ' points per voxel',
        num(low, 2) + ' to <' + num(high + size, 2) + ' m above DTM',
      ]
      return sourcePng(snapshot, cloud, scale, scope, limits.join(' · '))
    },
    code: encodeSourceSettings(cloud, { ...settings, cell: voxels && display < 0 ? null : cell }),
  }
}
