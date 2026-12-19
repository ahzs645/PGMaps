import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { exampleSorts } from '@/lib/forestry/timberVolume/taper/bucking'
import type { Settings } from './inventory'
import type { Example, XY } from './grid'

// Drawn paths and the map use longitude and latitude. Only the profile sampler
// projects the line back into the survey's metre grid.
export const workshopPath = ({ x, y }: Example): XY[] => [
  albersToLngLat(x - 125, y - 70),
  albersToLngLat(x - 25, y + 20),
  albersToLngLat(x + 98, y + 88),
]

export interface Lesson {
  id: string
  title: string
  note: string
  pages: string
  group?: string
  mode?: string
  report?: string
  trial: {
    label: string
    group?: string
    mode?: string
    settings?: Partial<Settings>
    width?: number
    layer?: 'refs'
  }
}
export const deck =
  'https://www.cif-ifc.org/wp-content/uploads/2021/11/Craig-Robinson-LiDARForestOpertations-FPICIF-2019_v22-compressed.pdf'
export const workshop = '/dev/lidar/forsite/'
export const lessons: Lesson[] = [
  {
    id: 'search',
    trial: { label: 'Review dots on canopy', mode: 'reviewHeight' },
    pages: '30–33',
    title: 'Find missing trees',
    mode: 'review',
    note: 'Find additional peaks in the raw LiDAR where a cell predicts more stems than visible crowns. Inspect each proposed position.',
  },
  {
    id: 'drone',
    trial: { label: 'Reference apices', layer: 'refs' },
    pages: '22–24',
    title: 'Check with drone imagery',
    note: 'Inspect 13 northern BC plots in visible and near-infrared light. Test new peaks against 504 reviewed crowns.',
  },
  {
    id: 'surfaces',
    trial: { label: 'Compare four surfaces', group: 'stack' },
    pages: '7',
    title: 'Ground, surface and canopy',
    group: 'exploded',
    note: 'Open any layer below the stack, or compare all four maps. Select a location to read the elevations and slope.',
  },
  {
    id: 'contours',
    trial: { label: 'Show slope', mode: 'slope' },
    pages: '8',
    title: 'Terrain detail',
    group: 'contours',
    note: 'Compare 20 m and 1 m contours derived from the same DEM. Both use the current survey.',
  },
  {
    id: 'drainage',
    trial: { label: 'Focus on flow paths', mode: 'flow' },
    pages: '9–10',
    title: 'Drainage and catchments',
    group: 'traces',
    note: 'Click the blue flow network to trace contributing terrain. These are D8 flow paths, with no surveyed diversions or stream classifications.',
  },
  {
    id: 'canopy',
    trial: { label: 'Show cover above 3 m', mode: 'cover' },
    pages: '11–13',
    title: 'Canopy and crown cover',
    group: 'crownLayers',
    note: 'Compare imagery, 1 m canopy height, outlines and stand species proxies. Select a row in Inventory cells for cover above 3 m.',
  },
  {
    id: 'winter',
    trial: { label: 'Screen at 60% closure', settings: { closure: 60 } },
    pages: '14–18',
    title: 'Winter habitat screen',
    group: 'cover',
    report: 'habitat',
    note: 'Compare age, height and closure thresholds with canopy cover. This screening scenario needs local habitat rules.',
  },
  {
    id: 'inventory',
    trial: { label: 'Use 400 m² hexagons', settings: { squares: false } },
    pages: '19–21',
    title: 'Area and crown inventory',
    group: 'methods',
    note: 'Start with 20 × 20 m squares. Compare peak counts, area-only estimates, hybrid density and the expected suppressed population.',
  },
  {
    id: 'trees',
    trial: { label: 'Test 0.8 m smoothing', settings: { sigma: 0.8 } },
    pages: '22–24',
    title: 'Crown segmentation and species',
    group: 'trees',
    note: 'Inspect crown boundaries beside the volume and species maps. The species proxy comes from the surrounding VRI stand.',
  },
  {
    id: 'diameter',
    trial: { label: 'Show top height', mode: 'top' },
    pages: '25',
    title: 'Diameter and height',
    mode: 'dbh',
    report: 'structure',
    note: 'Compare diameter by cell with the distribution of tree heights and predicted diameters. Open a crown from the table to check its dimensions.',
  },
  {
    id: 'bucking',
    trial: { label: 'Cut saw and pulp only', settings: { sorts: exampleSorts.filter((s) => s.sort !== 'Long') } },
    pages: '26–27',
    title: 'Virtual tree bucking',
    mode: 'treeVolume',
    note: 'Inspect a merchantable example tree and its taper. Orange marks show log ends. Sort rules and prices are scenarios.',
  },
  {
    id: 'products',
    trial: {
      label: 'Raise log prices by 10%',
      settings: { sorts: exampleSorts.map((s) => ({ ...s, cadPerM3: s.cadPerM3 * 1.1 })) },
    },
    pages: '28–29',
    title: 'Product recovery and value',
    mode: 'gross',
    report: 'products',
    note: 'Compare products from mapped trees with the reconstructed tree list. Select a cell to inspect the cut. Actual mill recovery is unknown.',
  },
  {
    id: 'hexagons',
    trial: { label: 'Show calibration limits', mode: 'coverage' },
    pages: '34–38',
    title: 'Hybrid hexagon record',
    mode: 'net',
    note: 'Inspect a modelled cell, then open Table for the full attribute record. Each clipped cell uses its modelled hectares.',
  },
  {
    id: 'structure',
    trial: { label: 'Show mean diameter', mode: 'dbh' },
    pages: '39',
    title: 'Basal area and composition',
    group: 'structure',
    note: 'Compare provincial density, hybrid basal area, dominant stand species and the proxy used on each crown.',
  },
  {
    id: 'yield',
    trial: { label: 'Show gross volume', mode: 'gross' },
    pages: '40',
    title: 'Stocking and net yield',
    group: 'yield',
    note: 'Compare live stocking, merchantable stems, net piece size and net volume per hectare.',
  },
  {
    id: 'cohorts',
    trial: { label: 'Show suppressed stems', mode: 'suppressed' },
    pages: '41',
    title: 'Height classes and cohorts',
    mode: 'top',
    report: 'classes',
    note: 'Review the 2 m class schedule and species by height rank. Select a hexagon for its local distribution.',
  },
  {
    id: 'stands',
    trial: { label: 'Limit stands to 1 ha', settings: { maxStand: 1 } },
    pages: '42–43, 50–51',
    title: 'Stand delineation',
    group: 'delineation',
    note: 'Purple boundaries are VRI polygons. Cyan boundaries enclose clustered cells. Check road, stream and tenure constraints before using them.',
  },
  {
    id: 'composition',
    trial: { label: 'Show hybrid spruce', mode: 'spruce' },
    pages: '44–47',
    title: 'Species by stand',
    group: 'speciesShares',
    note: 'Compare aspen, black spruce, white spruce and lodgepole pine shares under the same cyan outlines. Hybrid spruce remains separate.',
  },
  {
    id: 'density',
    trial: { label: 'Show crown peaks per ha', mode: 'itc' },
    pages: '48–49',
    title: 'Stand height and density',
    group: 'standMetrics',
    note: 'Compare top height with live stems over 10 m per hectare. Select any cell for its inventory attributes.',
  },
  {
    id: 'profile',
    trial: { label: 'Test a 10 m road width', width: 10 },
    pages: '52–59',
    title: 'Slope and road profiles',
    mode: 'slope',
    note: 'Review a sample alignment with width, nominal footprint, terrain distance and grades. Clear it and draw your own. No engineered road grade is implied.',
  },
  {
    id: 'carbon',
    trial: { label: 'Test 50% carbon', settings: { carbon: 0.5 } },
    pages: '20, 34–41',
    title: 'Biomass and carbon',
    group: 'stocks',
    note: 'PGMaps extension. Compare dry biomass and carbon per crown and per hybrid hectare. The estimates overlap.',
  },
]
export const lessonUrl = (id: string, site: string, trial = false) =>
  workshop + '?example=' + id + '&site=' + site + (trial ? '&variant=test' : '')
