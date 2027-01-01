import { createScaleLegend, resolvePaletteScale, type ResolvedScaleLegend } from '@pgmaps/geo-toolkit/scales'
import { groundUse, buildingFloorCount, buildingHeightM, type BuildingChange } from '@pgmaps/geo-toolkit/planning'
import { mapStyle } from '../dev-flatten/mapStyle'
import { CITIES } from '../dev-flatten/cities'
import { initialLidarStyle } from '../dev-lidar/basemaps'
import { MAP_STYLES } from '@/components/ui/map-styles'
import { formatNumber } from '@/lib/format'
import { buildingFeatures } from './project'
import { COLOR_MODES, type ColorMode, type Study, type StudyBuilding, type UrbanScenario } from './types'

const imagery = initialLidarStyle('satellite')
export const baseStyles = {
  local: { light: mapStyle(false, CITIES.pg), dark: mapStyle(true, CITIES.pg) },
  streets: MAP_STYLES,
  imagery: { light: imagery, dark: imagery },
}
export type Basemap = keyof typeof baseStyles

export const defaultLayers = {
  buildings: true,
  streets: true,
  streetNames: true,
  parks: true,
  trees: true,
  stops: true,
  cycling: false,
  grid: false,
}
export type StudioLayers = typeof defaultLayers

const HEIGHT_RAMP = ['#9edcd3', '#48b4b9', '#2b849e', '#405097', '#35245e']
const CATEGORIES = ['#277899', '#dc834c', '#429f7f', '#8361b9', '#b5446c', '#c69822', '#4d58a6', '#607b43']
const UNKNOWN = '#94a3b8'
const CHANGES: Record<BuildingChange, string> = {
  unchanged: '#6689a5',
  added: '#068764',
  removed: '#c84a57',
  edited: '#d47a17',
}
export const MAP_COLORS = {
  site: '#137b83',
  street: '#94a3b8',
  park: '#91bf8e',
  tree: '#357a52',
  stop: '#943c80',
  cycling: '#0e9383',
  selected: '#ffb522',
}

type LegendItem = { label: string; color: string }
type Legend =
  | { type: 'numeric'; scale: ResolvedScaleLegend; missing: boolean }
  | { type: 'categories'; title: string; items: LegendItem[] }
type Row = ReturnType<typeof buildingFeatures>[number]['properties']
type Measure = Pick<StudyBuilding, 'floors' | 'heightM' | 'footprintM2' | 'year'>

/** Calendar years omit thousands separators, including fractional quantile boundaries. */
export function buildingLegendValue(value: number, title?: string) {
  return formatNumber(value, { maximumFractionDigits: 2, useGrouping: title !== COLOR_MODES.year })
}

function numeric(mode: ColorMode, b: Measure, height: number) {
  if (mode === 'height') return buildingHeightM(b, height)
  if (mode === 'floors') return buildingFloorCount(b, height)
  if (mode === 'year') return b.year ?? null
  return b.footprintM2
}

/** Both scenarios share category identity, classification domain and missing colour. */
function palette(study: Study, mode: ColorMode): { legend: Legend; color: (row: Row) => string } {
  const all = [...study.baseline, ...study.proposed]
  const title = COLOR_MODES[mode]
  if (mode === 'change') {
    const items = Object.entries(CHANGES).map(([key, color]) => ({ color, label: key[0].toUpperCase() + key.slice(1) }))
    return { legend: { type: 'categories', title: 'Proposal changes', items }, color: (row) => CHANGES[row.change] }
  }
  if (mode === 'source' || mode === 'use') {
    const category = (b: Pick<StudyBuilding, 'floorUses' | 'use' | 'source'>) =>
      mode === 'use' ? groundUse(b) : b.source
    const keys = [...new Set(all.map(category).filter((label): label is string => !!label))].sort()
    const items = keys.slice(0, CATEGORIES.length).map((label, i) => ({ label, color: CATEGORIES[i] }))
    const colors = new Map(items.map((item) => [item.label, item.color]))
    if (keys.length > items.length) items.push({ label: 'Other', color: '#685947' })
    if (all.some((b) => !category(b))) items.push({ label: 'Unknown', color: UNKNOWN })
    return {
      legend: {
        type: 'categories',
        title: mode === 'use' && all.some((b) => b.floorUses?.length) ? 'Ground use' : title,
        items,
      },
      color: (b) => {
        const label = category(b)
        return label ? (colors.get(label) ?? '#685947') : UNKNOWN
      },
    }
  }
  const value = (row: Measure) => numeric(mode, row, study.floorHeightM)
  const values = all.map(value).filter((v): v is number => v !== null)
  if (!values.length)
    return {
      legend: { type: 'categories', title, items: [{ label: 'Unknown', color: UNKNOWN }] },
      color: () => UNKNOWN,
    }
  const min = Math.min(...values),
    max = Math.max(...values)
  const scale = resolvePaletteScale({
    domain: [min, max],
    colors: HEIGHT_RAMP,
    classes: 5,
    classification: 'quantile',
    values,
    missingColor: UNKNOWN,
  })
  const unit = mode === 'height' ? 'm' : mode === 'area' ? 'm²' : undefined
  const legend = createScaleLegend(scale, {
    title: mode === 'area' ? 'Footprint in site' : title,
    unit,
    missingLabel: 'Unknown',
  })
  return {
    legend: { type: 'numeric', scale: legend, missing: values.length < all.length },
    color: (b) => scale.colorForValue(value(b)),
  }
}

export function styledBuildings(study: Study, scenario: UrbanScenario, baseline: boolean, mode: ColorMode) {
  const { legend, color } = palette(study, mode)
  const data: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: buildingFeatures(study, scenario, baseline).map(({ properties, ...feature }) => ({
      ...feature,
      properties: { ...properties, color: color(properties) },
    })),
  }
  return { data, legend }
}
