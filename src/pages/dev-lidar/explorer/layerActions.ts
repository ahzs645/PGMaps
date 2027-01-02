import type { MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { hasBackdrop, type BackdropKey } from './overlays/backdrop'
import type { Sheet } from './rasters/stack'
import type { RasterStack } from './rasters/useRasterStack'
import { SHEETS } from './SceneLayers'
import { TILE_METRICS } from './tileMetrics'
import type { SceneController } from './useScene'
import { HOME } from './viewState'

/** The same survey grid can be the flat sheet under the scene or part of the raster stack. List it once. */
export const STACKED: Partial<Record<BackdropKey, string>> = {
  dtm: 'dtm',
  dsm: 'dsm',
  chm: 'chm-source',
  tiles: 'tiles',
}

export const rasterShown = (c: SceneController, sheet: Sheet) =>
  sheet.visible || (!!c.s.sheet && STACKED[c.s.sheet] === sheet.id)

export function clearStackedSheet(c: SceneController) {
  if (c.s.sheet && STACKED[c.s.sheet]) c.patch({ sheet: null })
}

/** Sheets below the plot cannot be seen from the side or from underneath. */
export function aboveHorizon(c: SceneController) {
  if (c.camera.elevation <= 0) c.setCamera({ ...c.camera, elevation: HOME.elevation })
}

export function showRaster(c: SceneController, rasters: RasterStack, sheet: Sheet, visible: boolean) {
  if (visible) {
    aboveHorizon(c)
    rasters.select(sheet.id)
  } else if (c.s.sheet && STACKED[c.s.sheet] === sheet.id) c.patch({ sheet: null })
  rasters.update(sheet.id, { visible })
}

/** Flat sheets directly below the scene, without the grids that the raster stack already lists. */
export function referenceSheets(c: SceneController, rasters?: RasterStack): MapLayerSwitch[] {
  const metric = TILE_METRICS.find((m) => m.key === c.s.metric)
  return SHEETS.filter(([key]) => hasBackdrop(c.cloud, key, c.photo) && !(rasters?.sheets.length && STACKED[key])).map(
    ([key, label]) => ({
      key,
      name: key === 'tiles' ? 'Tiles · ' + metric?.label : label,
      description: 'A flat reference sheet directly below the scene. One is shown at a time.',
      visible: c.s.sheet === key,
      alone: true,
      onVisibleChange: (visible) => {
        if (visible) aboveHorizon(c)
        c.patch({ sheet: visible ? key : null })
      },
    }),
  )
}

/** Start or stop measuring between two returns. Only returns can be measured, so they come back into the scene. */
export function toggleRuler(c: SceneController) {
  if (c.ruler) return c.setRuler(null)
  c.showPoints()
  c.setRuler([])
}
