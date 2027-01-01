import { CAMERA_PARAM } from './mapCamera'
import { COVERAGE_LINK_PARAMS } from '@/lib/lidar/coverageLink'
import { ANALYSIS_MODES, type AnalysisMode } from './analysisWorkflows'

export const LIDAR_BASE = '/dev/lidar/'
export const isTerrainHandoff = (source: string | null) => source === 'restoration' || source === 'import'
export type LidarToolId =
  | 'stand'
  | 'coverage'
  | 'canopy'
  | 'maps'
  | 'tiles'
  | 'occlusion'
  | 'terrain'
  | 'trees'
  | 'forestry'
  | 'species'
  | 'buildings'
  | 'transects'
  | 'compare'
  | 'volume'
  | 'inventory'
  | 'forsite'
  | 'data'
  | 'catalogue'
  | 'explorer'
export interface LidarTool {
  id: LidarToolId
  title: string
  description: string
  outputs: string
  modes: AnalysisMode[]
  defaultMode: AnalysisMode | null
}
export const EXPLORER_TOOL: LidarTool = {
  id: 'explorer',
  title: '3D explorer',
  description: 'Start with a built-in Prince George plot. Orbit the canopy, inspect points and compare tree segments.',
  outputs: 'Point attributes · voxels · surfaces · cross-sections',
  modes: [],
  defaultMode: null,
}
export const LIDAR_TOOLS: LidarTool[] = [
  EXPLORER_TOOL,
  {
    id: 'stand',
    title: 'Stand map',
    description:
      'One map of the processed BC 093G086 tile. Combine canopy, trees, openings, species and buildings, and open a plot in 3D.',
    outputs: 'Canopy · trees · forestry · species · buildings · transects',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'coverage',
    title: 'BC coverage',
    description: "Where BC has LiDAR, which products and grids cover a place, and each tile's download.",
    outputs: 'LidarBC index · point clouds · DEM · DSM · 1:2,500–1:20,000 grids',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'catalogue',
    title: 'LiDAR catalogue (STAC)',
    description:
      'Every LidarBC flight over an area with file sizes, DSMs and streamable COPC copies, and UAV imagery, from a STAC search.',
    outputs: 'DEM · DSM · LAZ · COPC · UAV orthophotos · file lists',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'data',
    title: 'Import & data',
    description: 'Inspect survey metadata and processing options. Save grids and vector layers as a project.',
    outputs: 'LAS/LAZ · regional COPC indexes · EPT · GeoTIFF · GeoJSON · project restore',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'inventory',
    title: 'Tree inventory',
    description: 'Run a property inventory from a boundary and canopy heights or inspect individual crowns.',
    outputs: 'Hybrid inventory · stand polygons · tree and log tables',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'forsite',
    title: 'Forest inventory',
    description: 'Explore the LiDAR workshop with live BC examples and the full slide index.',
    outputs: 'Tree search · inventory · terrain · planning',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'volume',
    title: 'Forest volume',
    description: 'See BC inventory volume with LiDAR context and adjustable harvest assumptions.',
    outputs: 'BC VRI baseline · utilization & dead volume · harvest scenarios · Québec example',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'compare',
    title: 'Compare models',
    description: 'Compare executed model variants on linked maps and review their performance.',
    outputs: 'Neural models · LiDAR labels · RGB masks · 3D shape review',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'canopy',
    title: 'Canopy',
    description: 'Explore canopy height, density and vertical layers.',
    outputs: 'Heatmaps · 1 m detail · height profiles',
    modes: ['canopy-height', 'canopy-density', 'strata'],
    defaultMode: 'canopy-height',
  },
  {
    id: 'occlusion',
    title: 'Canopy occlusion',
    description: 'Trace airborne laser pulses through a forest plot to see where the scan may have missed vegetation.',
    outputs: 'LAS/LAZ · sensor track · pulse paths · 3D voxel slices',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'maps',
    title: 'Canopy vs maps',
    description:
      "Set the tile's own LiDAR canopy height beside Meta CHM v2 and ETH 2020, read live over the same ground.",
    outputs: 'Linked maps · 10 m differences · bias, MAE and r by height',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'tiles',
    title: 'Canopy from your tiles',
    description:
      'Choose a folder of LidarBC point cloud tiles and make a 1 m canopy height model of each in this browser, by FAIB’s method.',
    outputs: 'GeoTIFF a tile · VRT mosaic · edges joined across tiles · resumes',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'terrain',
    title: 'Terrain & watersheds',
    description:
      'Analyse a bare-earth GeoTIFF with Whitebox in this browser. Check drainage at an outlet and inspect the terrain.',
    outputs: 'Slope · aspect · curvature · hillshade · D8 streams · watershed · profiles',
    modes: [],
    defaultMode: null,
  },
  {
    id: 'trees',
    title: 'Trees',
    description: 'Isolate crown candidates and inspect the original returns.',
    outputs: 'Side profiles · point editing · method comparisons',
    modes: ['trees'],
    defaultMode: 'trees',
  },
  {
    id: 'forestry',
    title: 'Forestry',
    description: 'Review openings, plot statistics and stand structure.',
    outputs: 'Gaps · plots · texture · edges · vegetation proximity',
    modes: ['gaps', 'plots', 'texture', 'edges', 'clearance'],
    defaultMode: 'gaps',
  },
  {
    id: 'species',
    title: 'Species',
    description: 'Compare recorded species composition and experimental models.',
    outputs: 'Inventory · held-out estimates · field review',
    modes: ANALYSIS_MODES.filter((m) => m.id.startsWith('species')).map((m) => m.id),
    defaultMode: 'species',
  },
  {
    id: 'buildings',
    title: 'Buildings',
    description: 'Inspect roof candidates and reconstructed building models.',
    outputs: 'Roof sections · LoD2.2 models · Blender GLB · 3D Tiles · review exports',
    modes: ['models'],
    defaultMode: 'models',
  },
  {
    id: 'transects',
    title: 'Transects',
    description: 'Draw cross-sections through the original point cloud.',
    outputs: 'Terrain-normalized sections · point CSV · cut lines',
    modes: [],
    defaultMode: null,
  },
]
export const toolForMode = (mode: string) => LIDAR_TOOLS.find((tool) => tool.modes.includes(mode as AnalysisMode))
export const toolPath = (id?: LidarToolId, mode?: AnalysisMode | null) => {
  const tool = LIDAR_TOOLS.find((t) => t.id === id)
  return `${LIDAR_BASE}${tool ? `${tool.id}/` : ''}${mode && mode !== tool?.defaultMode ? `?view=${mode}` : ''}`
}
export function resolveLidarRoute(pathname: string, search: string) {
  const params = new URLSearchParams(search),
    legacy = params.get('view')
  const atRoot = pathname === '/' || pathname.replace(/\/$/, '') === '/dev/lidar'
  const segment = pathname.startsWith(LIDAR_BASE) ? pathname.slice(LIDAR_BASE.length).replace(/\/$/, '') : ''
  let tool = atRoot ? undefined : LIDAR_TOOLS.find((t) => t.id === segment)
  if (atRoot && legacy)
    tool =
      toolForMode(legacy) ??
      LIDAR_TOOLS.find(
        (t) =>
          t.id ===
          ({ inspection: 'buildings', context: 'canopy', analysis: 'forestry' } as Record<string, string>)[legacy],
      )
  const mode = tool?.modes.includes(legacy as AnalysisMode) ? (legacy as AnalysisMode) : (tool?.defaultMode ?? null)
  const panel = legacy === 'inspection' || params.get('panel') === 'roofs' ? 'buildings' : null
  const valid = atRoot || !!tool
  const family =
    tool?.id === 'compare' && ['lidar', 'neural', 'rgb', 'shapes'].includes(params.get('family') ?? '')
      ? params.get('family')
      : null
  const inspect = family === 'neural' && params.get('inspect') === 'trees' ? '&inspect=trees' : ''
  let canonical = `${toolPath(tool?.id, mode)}${panel && tool?.id === 'buildings' ? `${mode !== tool.defaultMode ? '&' : '?'}panel=roofs` : ''}${family ? `?family=${family}` : ''}${inspect}`
  if (tool?.id === 'inventory' && params.get('property') === '1') {
    canonical += '?property=1'
    const stock = params.get('stock')
    if (stock === 'biomass' || stock === 'carbon') canonical += '&stock=' + stock
  }
  const source = params.get('source')
  if (tool?.id === 'terrain' && isTerrainHandoff(source)) canonical += '?source=' + source
  if (tool?.id === 'inventory' && params.get('stems') === '1' && !canonical.includes('stock='))
    canonical += (canonical.includes('?') ? '&' : '?') + 'stems=1'
  if (tool?.id === 'forsite') {
    const lesson = params.get('example')
    const site = params.get('site')
    const q = new URLSearchParams()
    if (lesson && /^[a-z]{1,24}$/.test(lesson)) q.set('example', lesson)
    if (site && ['quesnel', 'thompson', 'omineca'].includes(site)) q.set('site', site)
    if (q.has('example') && params.get('variant') === 'test') q.set('variant', 'test')
    const peak = params.get('peak')
    if (lesson === 'search' && peak && /^RP\d{1,7}$/.test(peak)) q.set('peak', peak)
    const crown = params.get('crown')
    if (lesson === 'search' && site === 'quesnel' && !q.has('peak') && crown && /^\d{7}\.5,\d{6}\.5$/.test(crown))
      q.set('crown', crown)
    const plot = params.get('plot')
    if (lesson === 'drone' && plot && /^EN\d{5}_\d{2}$/.test(plot)) q.set('plot', plot)
    if (params.get('guide') === 'hybrid') q.set('guide', 'hybrid')
    if (q.toString()) canonical += '?' + q.toString()
  }
  // A shared map view survives normalising the rest of the address.
  const camera = params.get(CAMERA_PARAM)
  if (camera)
    canonical = `${canonical}${canonical.includes('?') ? '&' : '?'}${CAMERA_PARAM}=${encodeURIComponent(camera)}`
  // A link into the coverage tool with an area chosen (`coverageLink.ts`) keeps its area.
  if (tool?.id === 'coverage')
    for (const name of COVERAGE_LINK_PARAMS) {
      const value = params.get(name)
      if (value) canonical = `${canonical}${canonical.includes('?') ? '&' : '?'}${name}=${encodeURIComponent(value)}`
    }
  // The catalogue's links keep what they carry: a COPC address into Import & data, an area into the catalogue.
  const carried = tool?.id === 'data' ? 'copc' : tool?.id === 'catalogue' ? 'area' : null
  const value = carried && params.get(carried)
  if (value) canonical = `${canonical}${canonical.includes('?') ? '&' : '?'}${carried}=${encodeURIComponent(value)}`
  return { tool, mode, panel, valid, canonical }
}
