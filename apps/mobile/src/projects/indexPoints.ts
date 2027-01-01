import { monitorsFromRows } from '@/maps/airquality/monitorRows'
import { staticMonitorRows } from '@/maps/airquality/staticMonitors'
import { HAZARD_HEX_COLORS } from '@/maps/foodmap/hazard'
import { loadRestaurants, RESTAURANT_SOURCE_PATHS } from '@/maps/foodmap/restaurantData'
import {
  indexMonitorStyle,
  monitorLegend,
  monitorPoints,
  monitorsInNetworks,
  showsIndexMonitors,
} from '@/maps/scorebuilder/lib/indexMonitors'
import { foodRiskLegendTitle, foodRiskPoints } from '@/maps/scorebuilder/lib/foodRiskPoints'
import { showsFoodRisk } from '@/maps/scorebuilder/lib/foodRiskTerm'
import type { LayerDefinition } from '@/lib/mapApps/projectScene'
import type { Reader } from '../maps/source'
import { editedWeights, type Model, type Edits } from './model'

const monitors = '/data/monitors.csv'
const food = RESTAURANT_SOURCE_PATHS.restaurants
const colors = HAZARD_HEX_COLORS.light

export function indexPointLayers(model: Model) {
  const networks = model.recipe?.selectedNetworks
  const layers: { label: string; layer: LayerDefinition }[] = []
  const marker = {
    geometry: 'point' as const,
    idProperty: 'id',
    labelProperty: 'name',
    lineColor: '#ffffff',
    lineWidth: 1.2,
    lineOpacity: 1,
    fillOpacity: 0.94,
  }
  // Include a toggle even if a saved edit has temporarily muted the term.
  if (model.weights.foodRiskScore && model.settings.aggregation !== 'bcEnviroScreenProduct') {
    layers.push({
      label: foodRiskLegendTitle,
      layer: {
        ...marker,
        id: 'food-facilities',
        data: food,
        circleRadius: 4.5,
        fillColor: colors.Low,
        category: {
          property: 'rating',
          colors: { Low: colors.Low, Moderate: colors.Moderate, High: colors.High },
          fallback: colors.Unknown,
        },
        attribution: 'Northern Health',
      },
    })
  }
  if (networks?.length && showsIndexMonitors(model.weights)) {
    layers.push({
      label: monitorLegend.title,
      layer: {
        ...marker,
        id: 'air-monitors',
        data: monitors,
        circleRadius: 6,
        fillColor: indexMonitorStyle.pointColor,
        lineWidth: indexMonitorStyle.circleStrokeWidth,
        fillOpacity: indexMonitorStyle.circleOpacity,
        selectionDetailProperty: 'network',
        attribution: 'Air monitoring networks',
      },
    })
  }
  return layers
}

export function foodTermVisible(model: Model, edits: Edits) {
  return showsFoodRisk(
    edits.weights.foodRiskScore ?? model.weights.foodRiskScore ?? 0,
    edits.additive ? 'additive' : model.settings.aggregation,
  )
}

export function airTermVisible(model: Model, edits: Edits) {
  return showsIndexMonitors(editedWeights(model, edits))
}

export async function foodPremises(r: Reader) {
  return foodRiskPoints(await loadRestaurants(r.raw, RESTAURANT_SOURCE_PATHS, r.signal)).collection
}

export async function indexPointData(
  r: Reader,
  layer: LayerDefinition,
  model: Model,
): Promise<GeoJSON.FeatureCollection> {
  if (layer.data === food) return foodPremises(r)
  if (layer.data !== monitors) throw Error('Unknown index point source.')
  const selected = model.recipe?.selectedNetworks
  const rows = await staticMonitorRows({ csv: async (path) => (await r.get(path)).text(), json: r.json })
  return monitorPoints(monitorsInNetworks(monitorsFromRows(rows, false), selected))
}
