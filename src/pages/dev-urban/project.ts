import { featureCollectionBounds, guessField, metersPerDegree } from '@pgmaps/geo-toolkit/calculations'
import { buildingFloorCount, buildingHeightM, groundUse, streetBandPolygons } from '@pgmaps/geo-toolkit/planning'
import { createProjectCodec, createProjectCollectionStore, type ProjectStoragePort } from '@pgmaps/geo-toolkit/projects'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { featureName } from '../dev-forestry/shapeImport'
import type { ImportedCollection } from '@/lib/geoFileImport'
import { boundsPolygon } from './study'
import { buildingRows } from './plan/buildings'
import { readComparisonAreas, type ComparisonArea } from './scan/areas'
import { parseStreetProfile } from './street/parse'
import { streetBands, type StreetProfile } from './street/profile'
import { MAX_BUILDINGS, MAX_SIZE_M, numeric, readLabel, readScenario, readSite, readBuildings } from './validation'
import {
  COLOR_MODES,
  type ColorMode,
  type PlacedStreet,
  type SiteBuilding,
  type Study,
  type UrbanScenario,
} from './types'

export interface StudioProject {
  format: 'urban-studio-v1'
  name: string
  scenario: UrbanScenario
  street: StreetProfile
  colorMode: ColorMode
  areas?: ComparisonArea[]
}

export const studioCodec = createProjectCodec<StudioProject>(
  (input) => {
    const item = input as Partial<StudioProject> | null
    if (item?.format !== 'urban-studio-v1') throw Error('Choose an Urban studio project JSON file.')
    const areas = readComparisonAreas(item.areas)
    const colorMode = item.colorMode
    if (typeof colorMode !== 'string' || !Object.prototype.hasOwnProperty.call(COLOR_MODES, colorMode))
      throw Error('Unknown building colour mode.')
    return {
      format: item.format,
      name: readLabel(item.name, 'project name', 80),
      scenario: readScenario(item.scenario),
      street: parseStreetProfile(item.street),
      colorMode,
      ...(areas.length ? { areas } : {}),
    }
  },
  { id: (project) => project.name },
)

export const OLDER_SAVES_KEY = 'pgmaps:urban-studio:v1'

/** Saves from before the studio kept them in IndexedDB (`state/library.ts`). Only read, to copy them over. */
export function olderStudioProjects(storage: ProjectStoragePort) {
  return createProjectCollectionStore(studioCodec, storage, OLDER_SAVES_KEY, { skipInvalid: false })
}

function buildingAttributes(props: Record<string, unknown>, record: number) {
  // DBF fields often change case in transit. Preserve the precedence of exact source keys.
  const fields = Object.keys(props).filter((key) => {
    const value = props[key]
    return value != null && (typeof value !== 'string' || value.trim() !== '')
  })
  function attribute(keys: string[]) {
    const field = guessField(fields, keys)
    return field === null ? null : props[field]
  }
  function dimension(keys: string[], min: number, max: number, whole = false) {
    const raw = attribute(keys)
    if (raw === null) return null
    const value = typeof raw === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(raw) ? Number(raw) : raw
    return numeric(value, `${keys[0]} on feature ${record}`, min, max, whole)
  }
  const use = attribute(['use', 'building:use', 'landuse'])
  const floorUses = attribute(['floorUses'])
  return {
    ...(floorUses === null ? {} : { floorUses: floorUses as SiteBuilding['floorUses'] }),
    heightM: dimension(['heightM', 'height_m', 'height', 'HEIGHT'], 0.1, 1200),
    floors: dimension(['floors', 'building:levels', 'storeys', 'levels'], 1, 300, true),
    groundM: dimension(['groundM'], -12000, 10000),
    year: dimension(['year', 'year_built', 'YEAR_BUILT'], 1, 9999, true),
    use: use === null ? null : readLabel(use, `building use on feature ${record}`),
  }
}

/** Import a new, paired inventory. Skip non-building layers in a Studio feature export. */
export function footprintImport({ name, collection, skipped }: ImportedCollection, floorHeightM: number) {
  const buildings: SiteBuilding[] = []
  for (const [row, { geometry, properties }] of collection.features.entries()) {
    const p = properties ?? {}
    if (
      (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') ||
      (p.studioLayer && p.studioLayer !== 'building')
    ) {
      skipped++
      continue
    }
    if (buildings.length >= MAX_BUILDINGS) throw Error('Choose up to 1,000 building footprints.')
    const index = buildings.length
    buildings.push({
      id: `import-${index + 1}`,
      name: featureName(p, index, 'Building'),
      source: `Imported · ${name.slice(0, 100)}`,
      geometry,
      ...buildingAttributes(p, row + 1),
    })
  }
  if (!buildings.length) throw Error('Choose a file with building polygons.')
  // Validate each geometry before computing the bounds of its coordinate arrays.
  const inventory = readBuildings(buildings)
  const bounds = featureCollectionBounds({
    type: 'FeatureCollection',
    features: inventory.map((b) => ({ type: 'Feature', properties: {}, geometry: b.geometry })),
  })!
  const [w, s, e, n] = bounds
  // Optional framing space must never invalidate an otherwise admissible site.
  const scale = metersPerDegree((s + n) / 2)
  const padding = (span: number, factor: number) =>
    Math.max(0, Math.min(Math.max(span * 0.05, 5 / factor), (MAX_SIZE_M / factor - span) / 2))
  const dx = padding(e - w, scale.lng)
  const dy = padding(n - s, scale.lat)
  const padded = boundsPolygon([
    Math.max(-180, w - dx),
    Math.max(-85, s - dy),
    Math.min(180, e + dx),
    Math.min(85, n + dy),
  ])
  const scenario: UrbanScenario = {
    site: readSite(padded),
    baseline: inventory,
    proposed: inventory,
    corridor: null,
    floorHeightM,
  }
  return { scenario, skipped }
}

/** Fixed segments keep their profiles. The last, live segment follows the street editor. */
export function planStreets(scenario: UrbanScenario, street: StreetProfile): PlacedStreet[] {
  const fixed = scenario.fixedStreets ?? []
  return scenario.corridor ? [...fixed, { corridor: scenario.corridor, profile: street }] : fixed
}

export function streetFeatures(
  scenario: UrbanScenario,
  street: StreetProfile,
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  return {
    type: 'FeatureCollection',
    features: planStreets(scenario, street).flatMap(({ corridor, profile }, index) => {
      const bands = streetBands(profile)
      return streetBandPolygons(...corridor, bands).map((geometry, i) => ({
        type: 'Feature' as const,
        geometry,
        properties: {
          ...bands[i],
          studioLayer: 'street-band',
          id: index ? 'street-' + (index + 1) + '-band-' + i : 'band-' + i,
          segment: index + 1,
          name: profile.name,
          profile: profile.name,
          widthM: bands[i].width,
        },
      }))
    }),
  }
}

export function buildingFeatures(study: Study, scenario: UrbanScenario, baseline: boolean) {
  return buildingRows(scenario, study, baseline)
    .filter((row) => baseline || row.change !== 'removed')
    .map(({ building: { geometry, ...b }, change, footprintM2 }) => ({
      type: 'Feature' as const,
      geometry,
      properties: {
        ...b,
        footprintM2,
        studioLayer: 'building' as const,
        scenario: baseline ? 'Existing' : 'Proposed',
        change,
        groundUse: groundUse(b),
        displayHeightM: buildingHeightM(b, study.floorHeightM),
        displayFloors: buildingFloorCount(b, study.floorHeightM),
        floorHeightM: study.floorHeightM,
      },
    }))
}

export function studioFeatures(
  study: Study,
  scenario: UrbanScenario,
  street: StreetProfile,
  baseline: boolean,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: study.site, properties: { studioLayer: 'study', areaM2: study.areaM2 } },
      ...buildingFeatures(study, scenario, baseline),
      ...(baseline ? [] : streetFeatures(scenario, street).features),
    ],
  }
}

export function inventoryCsv(study: Study, scenario: UrbanScenario, baseline: boolean) {
  return toCsv(
    [
      'id',
      'name',
      'scenario',
      'change',
      'source',
      'use',
      'year',
      'groundUse',
      { header: 'floorUses', value: (row) => row.floorUses && JSON.stringify(row.floorUses) },
      'footprintM2',
      'heightM',
      'floors',
      'groundM',
      'displayHeightM',
      'displayFloors',
      'floorHeightM',
    ],
    buildingFeatures(study, scenario, baseline).map((row) => row.properties),
    { bom: true },
  )
}
