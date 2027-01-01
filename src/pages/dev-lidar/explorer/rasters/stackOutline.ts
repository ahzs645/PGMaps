import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { pickOutline } from '../sceneAssembly'
import { indexAt } from './overlays'
import { cellCentre } from './products'
import type { RasterStack } from './useRasterStack'

const cache = new WeakMap<[number, number], { key: string; outline: SceneGeometry }>()

/** The picked cell of the selected sheet, at the height it is drawn. */
export function stackOutline(rasters: RasterStack, shift: [number, number, number]): SceneGeometry | undefined {
  const { frame, centre, active, stack, settings } = rasters
  if (!frame || !centre || !active?.visible || !stack || !settings) return undefined
  const base = stack.bases.get(active.id)
  const cell = indexAt(frame, centre, active)
  if (base === undefined || cell < 0) return undefined
  const key = [active.id, cell, base, settings.mode, settings.gain, ...shift].join()
  const last = cache.get(centre)
  if (last?.key === key) return last.outline
  const value = active.values[cell]
  const rise =
    settings.mode === 'relief' && active.metres && !active.tile && Number.isFinite(value)
      ? settings.gain * (value - (active.domain?.[0] ?? 0))
      : 0
  const [east, north] = cellCentre(frame, cell, active.grid)
  const half = (active.grid?.resolution ?? 1) / 2
  const outline = pickOutline(
    [east - frame.west + shift[0], north - frame.north + frame.height + shift[1], base + rise + 0.1 + shift[2]],
    [half, half, 0.02],
  )
  cache.set(centre, { key, outline })
  return outline
}
