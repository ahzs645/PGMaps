import { albersToLngLat } from '@/lib/geo/bcAlbers'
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
}
export const deck =
  'https://www.cif-ifc.org/wp-content/uploads/2021/11/Craig-Robinson-LiDARForestOpertations-FPICIF-2019_v22-compressed.pdf'
export const workshop = '/dev/lidar/forsite/'
export const lessons: Lesson[] = [
  {
    id: 'search',
    pages: '30–33',
    title: 'Find missing trees',
    mode: 'review',
    note: 'Find additional peaks in the raw LiDAR where a cell predicts more stems than visible crowns. Inspect each proposed position.',
  },
  {
    id: 'drone',
    pages: '22–24',
    title: 'Check with drone imagery',
    note: 'Inspect 13 northern BC plots in visible and near-infrared light. Test new peaks against 504 reviewed crowns.',
  },
  {
    id: 'surfaces',
    pages: '7',
    title: 'Ground, surface and canopy',
    group: 'exploded',
    note: 'Separate the three elevations in the stack. Switch to Surface comparison for slope and plan views.',
  },
  {
    id: 'contours',
    pages: '8',
    title: 'Terrain detail',
    group: 'contours',
    note: 'Compare 20 m and 1 m contours derived from the same DEM. Both use the current survey.',
  },
  {
    id: 'drainage',
    pages: '9–10',
    title: 'Drainage and catchments',
    group: 'traces',
    note: 'Click the blue flow network to trace contributing terrain. These are D8 flow paths, with no surveyed diversions or stream classifications.',
  },
  {
    id: 'canopy',
    pages: '11–13',
    title: 'Canopy and crown cover',
    group: 'crownLayers',
    note: 'Compare imagery, 1 m canopy height, outlines and stand species proxies. Select a row in Inventory cells for cover above 3 m.',
  },
  {
    id: 'winter',
    pages: '14–18',
    title: 'Winter habitat screen',
    group: 'cover',
    report: 'habitat',
    note: 'Compare age, height and closure thresholds with canopy cover. This screening scenario needs local habitat rules.',
  },
  {
    id: 'inventory',
    pages: '19–21',
    title: 'Area and crown inventory',
    group: 'methods',
    note: 'Start with 20 × 20 m squares. Compare peak counts, area-only estimates, hybrid density and the expected suppressed population.',
  },
  {
    id: 'trees',
    pages: '22–24',
    title: 'Crown segmentation and species',
    group: 'trees',
    note: 'Inspect crown boundaries beside the volume and species maps. The species proxy comes from the surrounding VRI stand.',
  },
  {
    id: 'diameter',
    pages: '25',
    title: 'Diameter and height',
    mode: 'dbh',
    report: 'structure',
    note: 'Compare diameter by cell with the distribution of tree heights and predicted diameters. Open a crown from the table to check its dimensions.',
  },
  {
    id: 'bucking',
    pages: '26–27',
    title: 'Virtual tree bucking',
    mode: 'treeVolume',
    note: 'Inspect a merchantable example tree and its taper. Orange marks show log ends. Sort rules and prices are scenarios.',
  },
  {
    id: 'products',
    pages: '28–29',
    title: 'Product recovery and value',
    mode: 'gross',
    report: 'products',
    note: 'Compare products from mapped trees with the reconstructed tree list. Select a cell to inspect the cut. Actual mill recovery is unknown.',
  },
  {
    id: 'hexagons',
    pages: '34–38',
    title: 'Hybrid hexagon record',
    mode: 'net',
    note: 'Inspect a modelled cell, then open Table for the full attribute record. Each clipped cell uses its modelled hectares.',
  },
  {
    id: 'structure',
    pages: '39',
    title: 'Basal area and composition',
    group: 'structure',
    note: 'Compare provincial density, hybrid basal area, dominant stand species and the proxy used on each crown.',
  },
  {
    id: 'yield',
    pages: '40',
    title: 'Stocking and net yield',
    group: 'yield',
    note: 'Compare live stocking, merchantable stems, net piece size and net volume per hectare.',
  },
  {
    id: 'cohorts',
    pages: '41',
    title: 'Height classes and cohorts',
    mode: 'top',
    report: 'classes',
    note: 'Review the 2 m class schedule and species by height rank. Select a hexagon for its local distribution.',
  },
  {
    id: 'stands',
    pages: '42–43, 50–51',
    title: 'Stand delineation',
    group: 'delineation',
    note: 'Purple boundaries are VRI polygons. Cyan boundaries enclose clustered cells. Check road, stream and tenure constraints before using them.',
  },
  {
    id: 'composition',
    pages: '44–47',
    title: 'Species by stand',
    group: 'speciesShares',
    note: 'Compare aspen, black spruce, white spruce and lodgepole pine shares under the same cyan outlines. Hybrid spruce remains separate.',
  },
  {
    id: 'density',
    pages: '48–49',
    title: 'Stand height and density',
    group: 'standMetrics',
    note: 'Compare top height with live stems over 10 m per hectare. Select any cell for its inventory attributes.',
  },
  {
    id: 'profile',
    pages: '52–59',
    title: 'Slope and road profiles',
    mode: 'slope',
    note: 'Review a sample alignment with width, nominal footprint, terrain distance and grades. Clear it and draw your own. No engineered road grade is implied.',
  },
  {
    id: 'carbon',
    pages: '20, 34–41',
    title: 'Biomass and carbon',
    group: 'stocks',
    note: 'PGMaps extension. Compare dry biomass and carbon per crown and per hybrid hectare. The estimates overlap.',
  },
]
export const lessonUrl = (id: string, site: string) => workshop + '?example=' + id + '&site=' + site
