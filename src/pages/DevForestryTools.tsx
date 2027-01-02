import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Camera,
  Droplets,
  Eye,
  Fish,
  FileText,
  Flame,
  Layers,
  MapPinned,
  Radio,
  Route,
  Scale,
  Sprout,
  TreePine,
  Trees,
} from 'lucide-react'
import type { DevEntry } from '@/components/dev/DevCard'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { Badge } from '@/components/ui/badge'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { surveyLinks } from './dev-lidar/change/demos'
import { treeTurnover } from './dev-reports/catalogue'
import { CCISS_SHINY_APP, FOREST_DISTRICT_MAP, TIMBER_SALES_MAP } from './forestryLinks'

type ForestryTool = Pick<DevEntry, 'title' | 'description' | 'href' | 'icon' | 'relatedLink' | 'subpages'> & {
  /** Takes a block or road from the plan, or adds one to it. */
  plan?: boolean
}
const groups: { name: string; note?: string; entries: ForestryTool[] }[] = [
  {
    name: 'Find ground, sales and history',
    entries: [
      {
        title: 'Find ground to log',
        plan: true,
        description:
          'See what is left of an operating area once private land, parks, old growth, wildlife areas, water and past logging are taken out. Colour the open ground by timber or slope.',
        href: '/dev/forestry/open-ground',
        icon: Layers,
      },
      {
        title: 'BC Timber Sales',
        plan: true,
        description:
          'Explore timber sale licences by business area and quarter. Zoom to scheduled blocks, compare harvesting authority boundaries and check provincial auction results.',
        href: TIMBER_SALES_MAP,
        icon: FileText,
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
      },
      {
        title: 'Forest district map',
        description:
          'Explore B.C.’s Natural Resource District boundaries. Filter by district name or code, zoom to a district and compare it with other boundaries.',
        href: FOREST_DISTRICT_MAP,
        icon: MapPinned,
      },
      {
        title: 'Resource road radio',
        description:
          'Look up B.C. forest road channels, compare planning maps and district calling rules, or record a sign you saw.',
        href: '/dev/forestry/road-radio',
        icon: Radio,
      },
      {
        title: 'Land history',
        description:
          'Draw a polygon to check fire and harvest dates, hectares affected, projected tree height and vegetation recovery from Sentinel-2.',
        href: '/dev/sentinel',
        icon: Trees,
      },
      {
        title: 'Historic air photos',
        description:
          'BC’s historic air photo frames over a point, the best of each year, laid on the map on their estimated footprints, for dating a road, a crossing or a clearing.',
        href: '/dev/forestry/airphotos',
        icon: Camera,
      },
    ],
  },
  {
    name: 'Design blocks and roads',
    note: 'Start with either one. Both join the same plan.',
    entries: [
      {
        title: FORESTRY_PLANNERS.blocks.label,
        plan: true,
        description:
          'Draw cutblocks, compare harvest schedules, and assess versioned legal rules with evidence from the plan.',
        href: FORESTRY_PLANNERS.blocks.href,
        icon: Layers,
      },
      {
        title: 'Cutblock editor',
        plan: true,
        description:
          'Draw, reshape, split and merge blocks. Check boundary conflicts and send a selected block to the harvest plan.',
        href: '/dev/forestry/cutblock-editor',
        icon: TreePine,
      },
      {
        title: 'Standards unit builder',
        plan: true,
        description:
          'Buffer selected roads inside a cutblock, assign permanent access and productive land, then check for gaps and overlaps.',
        href: '/dev/forestry/standards-unit-builder',
        icon: Layers,
      },
      {
        title: 'Forest road design',
        plan: true,
        description:
          'Peg road alternatives on LiDAR terrain. Link plan, profile, cross-section and 3D views; design grades, landings and turnouts, compare earthworks and export a road project.',
        href: FORESTRY_PLANNERS.road.href,
        icon: Route,
      },
    ],
  },
  {
    name: 'Check a block or a road',
    note: 'Open these from your plan to keep each result with its block.',
    entries: [
      {
        title: 'Legal review',
        description:
          'Review blocks, stream crossings, views and roads against versioned BC forestry rules, case by case, on a map. Advisory screening with every citation opening the law.',
        href: '/dev/forestry/legal-review',
        icon: Scale,
      },
      {
        title: 'Timber volume',
        plan: true,
        description:
          'Estimate timber volume for any area from every source that covers it: live VRI, your own volume layers and rasters, and labelled national fallbacks. Shows the best available figure and why, compares sources on common ground, and maps m³/ha over the view.',
        href: '/dev/forestry/timber-volume',
        icon: Trees,
      },
      {
        title: 'AVAST volume',
        plan: true,
        description:
          'Run the AVAST volume procedure on candidate blocks: intersect with TimberAnalysis_Base, LiDAR factor, slope classes, and an optional VRI fill for the gaps. Exports the planning workbook, paste-ready rows and a File Geodatabase.',
        href: '/dev/forestry/avast-volume',
        icon: Layers,
      },
      {
        title: 'THLB impact',
        plan: true,
        description:
          'Measure harvestable hectares within proposed WHAs or planning areas using official and proxy THLB. Review coverage, age and deferral breakdowns; export Excel and GIS layers.',
        href: '/dev/forestry/thlb-impact',
        icon: TreePine,
      },
      {
        title: 'Watershed ECA',
        plan: true,
        description:
          'Compare harvest and fire history with proposed clearing in a drainage basin. Explore fisheries-sensitive watershed objectives and recovery over time.',
        href: '/dev/forestry/eca/',
        icon: Droplets,
      },
      {
        title: 'Upstream fish habitat',
        description:
          'Click a stream to read the network above it, bcfishpass habitat by species, barriers upstream and sub-basins. Score a culvert with the PSCIS fish passage protocol.',
        href: '/dev/forestry/fish-habitat',
        icon: Fish,
      },
      {
        title: 'Visual quality',
        plan: true,
        description:
          'Set a visual quality objective, drop in cutblock shapefiles, and get the share of each block a road can actually see over the terrain, then drive the road in 3D.',
        href: '/dev/forestry/visual-quality',
        icon: Eye,
      },
      {
        title: 'Fuel types from VRI',
        plan: true,
        description:
          'Canadian FBP fuel types for the inventory stands in view, by the BC Wildfire Service fuel typing, for the growing or dormant season, with hectares by type.',
        href: '/dev/forestry/fuel-types',
        icon: Flame,
      },
    ],
  },
  {
    name: 'Plan reforestation',
    entries: [
      {
        title: 'CCISS suitability',
        description:
          'Check historical tree species suitability at a B.C. location, or import a report from the CCISS Shiny app to compare species and climate periods.',
        href: '/dev/forestry/cciss-suitability',
        icon: Sprout,
        relatedLink: { label: 'CCISS Shiny app', href: CCISS_SHINY_APP },
      },
      {
        title: 'Forest drought risk',
        description:
          'Compare published BC drought risk across BGC units, soil regimes, tree species and climate periods. Run a separate soil-water calculation from your daily climate CSV, directly in the browser.',
        href: '/dev/forestry/drought-risk',
        icon: Droplets,
      },
    ],
  },
  {
    name: 'Research and practice',
    note: 'Samples and models to explore. They do not use your plan.',
    entries: [
      {
        title: treeTurnover.title,
        description: treeTurnover.description,
        href: treeTurnover.href,
        icon: Trees,
      },
      {
        title: 'FRESH harvest lab',
        description:
          'Replay individual tree harvests in Quesnel and Prince George. Compare landings, crew schedules, mill allocations and historical forest layers.',
        href: '/dev/forestry/fresh',
        icon: Trees,
      },
      {
        title: 'Shrub finder',
        description:
          'Find where the shrubs stand in inventory polygons that only record how much, from laser heights and satellite infrared, and see how well each rule agrees with the inventory on real BC ground.',
        href: '/dev/forestry/shrub-finder',
        icon: Sprout,
      },
      {
        title: 'Castor forest scenarios',
        description:
          'Explore harvest flows, forest growth and management constraints. Run local landscape scenarios, compare outcomes, and export harvest maps, reports and candidate landings.',
        href: '/dev/forestry/castor',
        icon: Trees,
      },
      {
        title: 'Stream evidence',
        description:
          'Overlay the DK045 harvest plan, test real Marvin Creek LiDAR and inspect road crossings. Search 1,240 map references.',
        href: '/dev/forestry/streams',
        icon: Droplets,
      },
      {
        title: 'LiDAR road restoration',
        description:
          'Process local LAS/LAZ tiles in your browser: slope, mean first-return height, vegetation strata and ground-return density. Export reusable GIS rasters and mean-height cells.',
        href: '/dev/forestry/road-restoration',
        icon: Sprout,
      },
      {
        title: 'LiDAR forestry',
        description:
          'Review openings, plot statistics and stand structure from the LiDAR sample: gaps, plots, texture, edges and vegetation proximity.',
        href: '/dev/lidar/forestry/',
        icon: Trees,
        subpages: surveyLinks,
      },
      {
        title: 'LiDAR canopy',
        description:
          'Explore canopy height, density and vertical layers from the LiDAR sample, with heatmaps and 1 m height profiles.',
        href: '/dev/lidar/canopy/',
        icon: TreePine,
      },
    ],
  },
]

/** Every forestry tool by task, apart from the plan (`/dev/forestry`), whose *All tools* button leads here. */
export default function DevForestryTools() {
  useDocumentTitle('All forestry tools · PGMaps')
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const catalogue = groups
    .map(({ name, note, entries }) => ({
      name,
      note,
      entries: entries.filter((entry) =>
        (name + ' ' + entry.title + ' ' + entry.description).toLowerCase().includes(term),
      ),
    }))
    .filter((g) => g.entries.length)
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <ToolPageHeader
          className="mb-5"
          back={<ForestryBackLink />}
          icon={TreePine}
          title="All tools"
          aside={
            <input
              type="search"
              aria-label="Search forestry tools"
              placeholder="Search tools or tasks"
              className={FORM_INPUT_CLASS + ' sm:max-w-xs'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          }
        />
        {catalogue.length === 0 && <p role="status">No matches. Try a task like “volume” or “roads”.</p>}
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {catalogue.map(({ name, note, entries }) => (
            <section key={name} className="min-w-0 rounded-lg border bg-card p-4">
              <h2 className="mb-1 font-semibold">{name}</h2>
              {note && <p className="text-xs text-muted-foreground">{note}</p>}
              <ul className="divide-y">
                {entries.map(({ href, icon: Icon, title, description, relatedLink, subpages, plan }) => (
                  <li key={href} className="py-3">
                    <Link to={href} aria-label={'Open ' + title} className="group flex gap-3">
                      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span className="flex-1 text-sm font-medium group-hover:underline">
                        {title}
                        {plan && (
                          <Badge tone="neutral" size="sm" className="ml-2 align-middle">
                            Uses your plan
                          </Badge>
                        )}
                        <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">
                          {description}
                        </span>
                      </span>
                      <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Link>
                    {relatedLink && (
                      <a
                        className="ml-7 text-xs text-primary underline"
                        href={relatedLink.href}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {relatedLink.label}
                      </a>
                    )}
                    {subpages && (
                      <div className="ml-7 mt-1 flex flex-wrap gap-2">
                        {subpages.map((link) => (
                          <Link className="text-xs text-primary underline" key={link.href} to={link.href}>
                            {link.label}
                          </Link>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
