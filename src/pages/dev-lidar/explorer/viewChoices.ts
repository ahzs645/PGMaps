import { supportsOrthophoto } from './overview/location/orthophoto'
import { attributeLabel, availableAttributes, type Attribute } from './attributes'
import type { Cloud } from './cloud'
import type { ExplorerView } from './ExplorerViews'
import { hasBackdrop, type BackdropKey } from './overlays/backdrop'
import { hasDates, isRevelstoke } from './overview/related/surveys'
import { SURFACES, type SurfaceField } from './sceneData'
import { TILE_METRICS, type TileMetric } from './tileMetrics'

export const comparisons = {
  surveys: ['Linked point clouds', 'Compare RGB and height with a shared camera.'],
  tiles: ['Tile metrics by date', 'Compare the 27 structural measurements and the two models.'],
  rasters: ['Raster grids by date', 'Inspect changes in terrain, surface and canopy height.'],
  profiles: ['Voxel profiles by date', 'Compare occupied cubes and returns in vertical bands.'],
} as const
export type ComparisonProduct = keyof typeof comparisons
export function comparisonProduct(hash: string): ComparisonProduct {
  const product = new URLSearchParams(hash.slice(1, 2001)).get('product')
  return Object.keys(comparisons).find((key): key is ComparisonProduct => key === product) ?? 'surveys'
}

export const viewGroups = [
  'Explore',
  'Compare dates',
  'Point attributes',
  'Prediction layers',
  'Grids and surfaces',
  'Structural metrics',
  'Local products and examples',
] as const
export type ViewGroup = (typeof viewGroups)[number]
export interface ViewChoice {
  group: ViewGroup
  label: string
  description: string
  view: ExplorerView
  attribute?: Attribute
  model?: string
  field?: SurfaceField
  sheet?: BackdropKey
  metric?: TileMetric
  photo?: boolean
  preset?: 'canopy'
  product?: ComparisonProduct
  keywords?: string
}

const modelFields = new Set<Attribute>(['instance', 'semantic', 'score', 'species', 'probability', 'colorId'])
const fieldHelp: Partial<Record<Attribute, string>> = {
  height: 'See the vertical structure of the plot in metres.',
  east: 'Position along the east–west axis in metres.',
  north: 'Position along the north–south axis in metres.',
  rgb: 'Display the colours recorded with each return.',
  intensity: 'Compare signal strength within this survey.',
  class: 'Show the class recorded in the source data.',
  return: 'Distinguish the first and later echoes of a pulse.',
  returns: 'Count the echoes recorded for each pulse.',
  elevation: 'Use the original elevation in the file’s vertical reference.',
  agreement: 'Assigned by either, both or neither of the first two models.',
  gps: 'Inspect the recorded acquisition time in GPS seconds.',
  scan: 'Compare beam angles across the survey.',
  nearIR: 'Inspect the recorded near-infrared channel.',
  sourceId: 'Separate returns by their recorded point source.',
  userData: 'Inspect the user data field in the source file.',
  flags: 'Check the classification flags of each return.',
  extra: 'Inspect the selected numeric field from the file.',
}

function pointHelp(cloud: Cloud, attribute: Attribute) {
  const data =
    attribute === 'sourceId'
      ? cloud.pointSource
      : attribute === 'userData'
        ? cloud.userData
        : attribute === 'flags'
          ? cloud.classificationFlags
          : undefined
  if (data?.length && !data.some((value) => value !== data[0])) return 'Constant in this sample · ' + data[0]
  if (attribute === 'height' && cloud.local && !cloud.local.normalized)
    return 'Height relative to the lowest loaded source elevation.'
  return fieldHelp[attribute] ?? 'Colour the loaded points.'
}
const modelAttributes: Partial<Record<Attribute, string>> = {
  instance: 'PredInstance',
  semantic: 'PredSemantic',
  score: 'PredScore',
  species: 'species_id',
  probability: 'species_prob',
  colorId: 'coloring_id',
}
function sourceNames(attribute: Attribute, model: string) {
  const name = modelAttributes[attribute]
  if (!name || (model !== 'fm' && model !== 'sat')) return ''
  return name + '_' + model + (model === 'fm' ? ' ' + name + '_FoMa' : '')
}

const sheets = [
  ['rgb', 'Survey RGB', 'Colour of the highest loaded return per cell.'],
  ['ground', 'Core terrain', 'Shaded ground elevations in CGVD2013.'],
  ['dtm', 'Terrain model · DTM', 'Residuals on the normalized survey grid.'],
  ['dsm', 'Surface model · DSM', 'Normalized surface heights at 0.5 m.'],
  ['chm', 'Canopy height model · CHM', 'Canopy height cells at 0.5 m.'],
  ['tiles', 'Structural tiles', 'The current 20 m measurement beneath the point cloud.'],
] as const

/** Enumerate only the products available in this plot or independently loadable from a file. */
export function viewChoices(cloud: Cloud, plots: readonly string[]): ViewChoice[] {
  const entries: ViewChoice[] = []
  const panel = (view: ExplorerView, label: string, description: string, keywords = '') =>
    entries.push({ group: 'Explore', view, label, description, keywords })
  panel('points', '3D point cloud', 'Orbit, measure distances and inspect individual returns.', 'distance ruler')
  entries.push({
    group: 'Explore',
    view: 'points',
    preset: 'canopy',
    label: 'Canopy perspective',
    description: 'View height through a 60° lens with depth shading.',
    keywords: 'camera forest eye dome lighting viridis',
  })
  panel('section', 'Cross-section', 'Position a transect in plan and inspect its vertical profile.', 'slice')
  if (!cloud.local)
    panel('catalog', 'Plot catalogue', 'Search the map of available plots and open a survey.', 'location')
  if (cloud.crs)
    panel('boundaries', 'Plot boundaries', 'Clip loaded returns with inclusion and exclusion areas.', 'polygon GeoJSON')
  if (!cloud.local)
    panel(
      'methods',
      'Processing steps',
      'Follow one return through the available model outputs.',
      'workflow comparison',
    )
  if (isRevelstoke(cloud.id) && hasDates(plots)) {
    for (const product of Object.keys(comparisons) as ComparisonProduct[]) {
      if (
        (product === 'tiles' && !cloud.tiles) ||
        (product === 'rasters' && !cloud.rasters) ||
        (product === 'profiles' && !cloud.voxels)
      )
        continue
      const [label, description] = comparisons[product]
      entries.push({
        group: 'Compare dates',
        view: 'dates',
        label,
        description,
        product,
        keywords: 'pre post thinning difference',
      })
    }
  }
  for (const [index, model] of cloud.models.entries()) {
    for (const attribute of availableAttributes(cloud, model)) {
      const dependent = modelFields.has(attribute)
      if (index > 0 && !dependent) continue
      const group =
        dependent && model.id !== 'source' && (!cloud.local || cloud.local.potree)
          ? 'Prediction layers'
          : 'Point attributes'
      const description = dependent ? model.label : pointHelp(cloud, attribute)
      entries.push({
        group,
        view: 'points',
        label: attributeLabel(cloud, attribute),
        description,
        attribute,
        model: dependent || attribute === 'agreement' ? model.id : undefined,
        keywords: dependent ? [model.id, attribute, sourceNames(attribute, model.id)].join(' ') : attribute,
      })
    }
  }
  const group = 'Grids and surfaces'
  if (cloud.voxels)
    entries.push({
      group,
      view: 'counts',
      label: 'Source voxels',
      description: 'Full survey · occupied 0.5 m cubes and column profiles.',
      keywords: 'point count density',
    })
  entries.push({
    group,
    view: 'voxels',
    label: 'Voxels from loaded returns',
    description: 'Group the current selection into 3D cells.',
    keywords: 'density',
  })
  if (!cloud.local)
    entries.push({
      group,
      view: 'rasters',
      label: 'Raster layers',
      description: 'Stack and reorder surfaces, points and available products.',
      keywords: 'relief GeoTIFF DEM canopy DTM CHM DSM',
    })
  for (const [sheet, label, description] of sheets)
    if (hasBackdrop(cloud, sheet))
      entries.push({ group, view: 'points', label: label + ' · 3D sheet', description, sheet })
  for (const field of Object.keys(SURFACES) as SurfaceField[]) {
    if ((field === 'terrain' && cloud.local) || ((field === 'elevation' || field === 'terrain') && !cloud.elevation))
      continue
    entries.push({
      group,
      view: 'surface',
      label: SURFACES[field],
      description: 'Cell grid from filtered returns.',
      field,
      keywords: 'relief 2D 3D surface',
    })
  }
  if (cloud.tiles)
    for (const metric of TILE_METRICS)
      entries.push({
        group: 'Structural metrics',
        view: 'tiles',
        label: metric.label,
        description: metric.group + ' · 20 m tiles' + (metric.unit ? ' · ' + metric.unit : ''),
        metric: metric.key,
        keywords: metric.key + ' ' + metric.description,
      })
  if (supportsOrthophoto(cloud))
    entries.push({
      group: 'Local products and examples',
      view: 'points',
      photo: true,
      label: 'Local orthophoto',
      description: 'Open a dated RGB GeoTIFF below the points.',
      keywords: 'aerial photograph map imagery camera orthomosaic',
    })
  entries.push(
    {
      group: 'Local products and examples',
      view: 'structure',
      label: 'Branch models',
      description: 'Load tree cylinders, axes and meshes, or try the example.',
      keywords: 'QSM JSON',
    },
    {
      group: 'Local products and examples',
      view: 'acquisition',
      label: 'Scanner and occlusion',
      description: 'Load scanner positions, paths and visibility, or try the example.',
      keywords: 'trajectory stations pulse JSON',
    },
  )
  return entries
}

export function searchViews(choices: readonly ViewChoice[], query: string) {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/colour/g, 'color')
      .replace(/3-d/g, '3d')
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean)
  return choices.filter(({ label, group, description, keywords }) => {
    const text = normalize([label, group, description, keywords].join(' '))
    return terms.every((term) => text.includes(term))
  })
}
