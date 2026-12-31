import { scenePlaces, type SceneLayer, type Chapter, type sceneCamera } from '@/lib/mapApps/projectScene'
import { WALKABILITY_MI_BANDS } from '@/maps/pgdata/walkabilityMiBands'
import { foodRiskCounts, foodRiskLegend } from '@/maps/scorebuilder/lib/foodRiskPoints'
import { monitorLegend } from '@/maps/scorebuilder/lib/indexMonitors'
import type { Book } from './book'
import type { Frame, PaintedLayer } from './sources'
import type { ProjectPortalMapDef } from '@/lib/projectTypes'
import type { View } from '../offline/area'
import { withStoryKey } from './legend'
import { factorMap, scoreMap, type Results } from './model'

/** Repaint only the selected climate surfaces. Rivers, labels and hospitals retain their authored opacity. */
export function portalFrame(frame: Frame, portal: ProjectPortalMapDef, percent: number): Frame {
  const opacity = percent / 100
  const layers = frame.layers.map((entry) => {
    if (!portal.rasterLayers.some((r) => r.id === entry.style.layer.id)) return entry
    return entry.raster
      ? { ...entry, raster: { ...entry.raster, opacity } }
      : { ...entry, style: { ...entry.style, fillOpacity: opacity * (entry.sourceOpacity ?? 1) } }
  })
  return { ...frame, layers }
}

export function projectArea(styles: SceneLayer[], target: ReturnType<typeof sceneCamera>): View | undefined {
  const arc = styles.some((s) => s.layer.webMap)
  const dx = arc ? 0.006 : 0.55,
    dy = arc ? 0.004 : 0.35
  return target
    ? {
        camera: target,
        bounds: [target.lng - dx, target.lat - dy, target.lng + dx, target.lat + dy] as View['bounds'],
      }
    : undefined
}

export function projectFrame(
  book: Book,
  scene: Chapter,
  layers: PaintedLayer[],
  results?: Results,
  variable?: Parameters<typeof scoreMap>[4],
  bins?: number,
) {
  const display = layers.map((l) => {
    if (book.editorial?.properties[l.style.layer.id])
      return { ...l, legend: book.editorial.categories.map(({ label, color }) => ({ label, color })) }
    if (!book.model || !results || !l.source) return l
    if (l.style.layer.id === 'air-monitors')
      return {
        ...l,
        legendColumns: monitorLegend.columns,
        legend: l.source.features.length ? [...monitorLegend.entries] : [],
      }
    if (l.style.layer.id === 'food-facilities')
      return { ...l, legend: l.source.features.length ? [...foodRiskLegend(foodRiskCounts(l.source)).entries] : [] }
    if (l.style.layer.id === 'mobility-grid')
      return {
        ...l,
        legend: WALKABILITY_MI_BANDS.map(({ color, label }) => ({ color, label: 'Mobility Index · ' + label })),
      }
    if (l.style.layer.measure?.property !== 'indexScore') return factorMap(book.model, l)
    const { fillColor, readings, legend } = scoreMap(
      results,
      l.source,
      l.style.layer.idProperty,
      book.model,
      variable,
      bins,
    )
    const grid = layers.some((item) => item.style.layer.id === 'mobility-grid')
    return {
      ...l,
      style: { ...l.style, fillColor, fillOpacity: grid ? 0 : l.style.fillOpacity },
      readings,
      legend: grid ? [] : legend,
    }
  })

  return { ...withStoryKey(scene, book.workspace.accent, display), pins: scenePlaces(book, scene) }
}
