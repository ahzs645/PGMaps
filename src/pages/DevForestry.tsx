import { surveyLinks } from './dev-lidar/change/demos'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import {
  Camera,
  Droplets,
  Eye,
  Fish,
  FileText,
  Flame,
  Layers,
  MapPinned,
  Route,
  Scale,
  Sprout,
  TreePine,
  Trees,
} from 'lucide-react'

import { DevCard, type DevEntry } from '@/components/dev/DevCard'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { CCISS_SHINY_APP, FOREST_DISTRICT_MAP, TIMBER_SALES_MAP } from './forestryLinks'

const forestryTools: DevEntry[] = [
  {
    title: FORESTRY_PLANNERS.blocks.label,
    description:
      'Draw cutblocks, compare harvest schedules, and assess versioned legal rules with evidence from the plan.',
    href: FORESTRY_PLANNERS.blocks.href,
    label: FORESTRY_PLANNERS.blocks.href,
    icon: Layers,
    color: 'bg-emerald-700',
  },
  {
    title: 'Cutblock editor',
    description:
      'Draw, reshape, split and merge blocks. Check boundary conflicts and send polygons to volume, road and visual assessments.',
    href: '/dev/forestry/cutblock-editor',
    label: '/dev/forestry/cutblock-editor',
    icon: TreePine,
    color: 'bg-emerald-700',
  },
  {
    title: 'Standards unit builder',
    description:
      'Buffer selected roads inside a cutblock, assign permanent access and productive land, then check for gaps and overlaps.',
    href: '/dev/forestry/standards-unit-builder',
    label: '/dev/forestry/standards-unit-builder',
    icon: Layers,
    color: 'bg-teal-700',
  },
  {
    title: 'Legal review',
    description:
      'Review blocks, stream crossings, views and roads against versioned BC forestry rules, case by case, on a map. Advisory screening with every citation opening the law.',
    href: '/dev/forestry/legal-review',
    label: '/dev/forestry/legal-review',
    icon: Scale,
    color: 'bg-slate-700',
  },
  {
    title: 'FRESH harvest lab',
    description:
      'Replay individual tree harvests in Quesnel and Prince George. Compare landings, crew schedules, mill allocations and historical forest layers.',
    href: '/dev/forestry/fresh',
    label: '/dev/forestry/fresh',
    icon: Trees,
    color: 'bg-teal-700',
  },
  {
    title: 'Historic air photos',
    description:
      'BC’s historic air photo frames over a point, the best of each year, laid on the map on their estimated footprints, for dating a road, a crossing or a clearing.',
    href: '/dev/forestry/airphotos',
    label: '/dev/forestry/airphotos',
    icon: Camera,
    color: 'bg-stone-700',
  },
  {
    title: 'Watershed ECA',
    description:
      'Compare harvest and fire history with proposed clearing in a drainage basin. Explore fisheries-sensitive watershed objectives and recovery over time.',
    href: '/dev/forestry/eca/',
    label: '/dev/forestry/eca/',
    icon: Droplets,
    color: 'bg-cyan-700',
  },
  {
    title: 'Castor forest scenarios',
    description:
      'Explore harvest flows, forest growth and management constraints. Run local landscape scenarios, compare outcomes, and export harvest maps, reports and candidate landings.',
    href: '/dev/forestry/castor',
    icon: Trees,
    color: 'bg-teal-700',
    label: '/dev/forestry/castor',
  },
  {
    title: 'Forest drought risk',
    description:
      'Compare published BC drought risk across BGC units, soil regimes, tree species and climate periods. Run a separate soil-water calculation from your daily climate CSV, directly in the browser.',
    href: '/dev/forestry/drought-risk',
    icon: Droplets,
    color: 'bg-emerald-700',
    label: '/dev/forestry/drought-risk',
  },
  {
    title: 'LiDAR road restoration',
    description:
      'Process local LAS/LAZ tiles in your browser: slope, mean first-return height, vegetation strata and ground-return density. Export reusable GIS rasters and mean-height cells.',
    href: '/dev/forestry/road-restoration',
    icon: Sprout,
    color: 'bg-emerald-700',
    label: '/dev/forestry/road-restoration',
  },
  {
    title: 'THLB impact',
    description:
      'Measure harvestable hectares within proposed WHAs or planning areas using official and proxy THLB. Review coverage, age and deferral breakdowns; export Excel and GIS layers.',
    href: '/dev/forestry/thlb-impact',
    icon: TreePine,
    color: 'bg-emerald-700',
    label: '/dev/forestry/thlb-impact',
  },
  {
    title: 'Upstream fish habitat',
    description:
      'Click a stream to read the network above it, bcfishpass habitat by species, barriers upstream and sub-basins. Score a culvert with the PSCIS fish passage protocol.',
    href: '/dev/forestry/fish-habitat',
    icon: Fish,
    color: 'bg-sky-700',
    label: '/dev/forestry/fish-habitat',
  },
  {
    title: 'Stream evidence',
    description:
      'Overlay the DK045 harvest plan, test real Marvin Creek LiDAR and inspect road crossings. Search 1,240 map references.',
    href: '/dev/forestry/streams',
    icon: Droplets,
    color: 'bg-teal-700',
    label: '/dev/forestry/streams',
  },
  {
    title: 'Forest road design',
    description:
      'Peg road alternatives on LiDAR terrain. Link plan, profile, cross-section and 3D views; design grades, landings and turnouts, compare earthworks and export a road project.',
    href: FORESTRY_PLANNERS.road.href,
    icon: Route,
    color: 'bg-amber-700',
    label: FORESTRY_PLANNERS.road.href,
  },
  {
    title: 'Timber volume',
    description:
      'Estimate timber volume for any area from every source that covers it: live VRI, your own volume layers and rasters, and labelled national fallbacks. Shows the best available figure and why, compares sources on common ground, and maps m³/ha over the view.',
    href: '/dev/forestry/timber-volume',
    label: '/dev/forestry/timber-volume',
    icon: Trees,
    color: 'bg-green-800',
  },
  {
    title: 'AVAST volume',
    description:
      'Run the AVAST volume procedure on candidate blocks: intersect with TimberAnalysis_Base, LiDAR factor, slope classes, and an optional VRI fill for the gaps. Exports the planning workbook, paste-ready rows and a File Geodatabase.',
    href: '/dev/forestry/avast-volume',
    icon: Layers,
    color: 'bg-emerald-700',
    label: '/dev/forestry/avast-volume',
  },
  {
    title: 'Visual quality',
    description:
      'Set a visual quality objective, drop in cutblock shapefiles, and get the share of each block a road can actually see over the terrain, then drive the road in 3D.',
    href: '/dev/forestry/visual-quality',
    icon: Eye,
    color: 'bg-emerald-700',
    label: '/dev/forestry/visual-quality',
  },
  {
    title: 'Fuel types from VRI',
    description:
      'Canadian FBP fuel types for the inventory stands in view, by the BC Wildfire Service fuel typing, for the growing or dormant season, with hectares by type.',
    href: '/dev/forestry/fuel-types',
    icon: Flame,
    color: 'bg-orange-700',
    label: '/dev/forestry/fuel-types',
  },
  {
    title: 'CCISS suitability',
    description:
      'Check historical tree species suitability at a B.C. location, or import a report from the CCISS Shiny app to compare species and climate periods.',
    href: '/dev/forestry/cciss-suitability',
    icon: Sprout,
    color: 'bg-emerald-700',
    label: '/dev/forestry/cciss-suitability',
    relatedLink: { label: 'CCISS Shiny app', href: CCISS_SHINY_APP },
  },
  {
    title: 'BC Timber Sales',
    description:
      'Explore timber sale licences by business area and quarter. Zoom to scheduled blocks, compare harvesting authority boundaries and check provincial auction results.',
    href: TIMBER_SALES_MAP,
    icon: FileText,
    color: 'bg-amber-700',
    label: TIMBER_SALES_MAP,
    relatedLink: {
      label: 'Sales schedule map',
      href: 'https://governmentofbc.maps.arcgis.com/apps/dashboards/dcb7f87d8f45434bb1801e00b6256e1e',
    },
  },
  {
    title: 'BCTS provincial sales schedule',
    description:
      'Find planned BC Timber Sales auctions, inspect blocks and compare quarterly licence counts and timber volumes.',
    href: '/dev/forestry/bcts-sales',
    icon: Trees,
    color: 'bg-teal-700',
    label: '/dev/forestry/bcts-sales',
  },
  {
    title: 'Forest district map',
    description:
      'Explore B.C.’s Natural Resource District boundaries. Filter by district name or code, zoom to a district and compare it with other boundaries.',
    href: FOREST_DISTRICT_MAP,
    icon: MapPinned,
    color: 'bg-teal-700',
    label: '/misc?tab=boundaries',
  },
  {
    title: 'LiDAR forestry',
    description:
      'Review openings, plot statistics and stand structure from the LiDAR sample: gaps, plots, texture, edges and vegetation proximity.',
    href: '/dev/lidar/forestry/',
    icon: Trees,
    color: 'bg-cyan-700',
    label: '/dev/lidar/forestry',
    subpages: surveyLinks,
  },
  {
    title: 'LiDAR canopy',
    description:
      'Explore canopy height, density and vertical layers from the LiDAR sample, with heatmaps and 1 m height profiles.',
    href: '/dev/lidar/canopy/',
    icon: TreePine,
    color: 'bg-cyan-700',
    label: '/dev/lidar/canopy',
  },
]

export default function DevForestry() {
  useDocumentTitle('Forestry tools · PGMaps')
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <ToolPageHeader
          size="lg"
          className="mb-8 sm:mb-10"
          back={<DevLibraryBackLink />}
          eyebrow="Forestry"
          eyebrowIcon={TreePine}
          eyebrowClassName="text-muted-foreground"
          title="Forestry tools"
          description="Plan forest roads, cutblocks and stands. Explore district boundaries, timber sales, climate suitability, landscape scenarios and LiDAR structure."
        />

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {forestryTools.map((entry) => (
            <DevCard key={entry.href} {...entry} />
          ))}
        </div>
      </div>
    </div>
  )
}
