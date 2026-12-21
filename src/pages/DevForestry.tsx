import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Droplets, Eye, Layers, Route, Sprout, TreePine, Trees } from 'lucide-react'

import { DevCard, type DevEntry } from '@/components/dev/DevCard'

const forestryTools: DevEntry[] = [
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
    title: 'Castor forest scenarios',
    description:
      'Explore harvest flows, forest growth and management constraints. Run local landscape scenarios, compare outcomes, and export harvest maps, reports and candidate landings.',
    href: '/dev/forestry/castor',
    icon: Trees,
    color: 'bg-teal-700',
    label: '/dev/forestry/castor',
  },
  {
    title: 'Drought risk',
    description:
      'Compare published BC drought risk across BGC units, soil regimes, tree species and climate periods. Run a separate soil-water calculation from your daily climate CSV, directly in the browser.',
    href: '/dev/forestry/drought-risk',
    icon: Droplets,
    color: 'bg-emerald-700',
    label: '/dev/forestry/drought-risk',
  },
  {
    title: 'Road restoration',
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
    title: 'Road design',
    description:
      'Peg road alternatives on LiDAR terrain. Link plan, profile, cross-section and 3D views; design grades, landings and turnouts, compare earthworks and export a road project.',
    href: '/dev/forestry/road-design',
    icon: Route,
    color: 'bg-amber-700',
    label: '/dev/forestry/road-design',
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
    title: 'CCISS suitability',
    description:
      'Inspect CCISS historical suitability tiles and exact numeric GeoTIFF cells for a selected BC location.',
    href: '/dev/forestry/cciss-suitability',
    icon: Sprout,
    color: 'bg-emerald-700',
    label: '/dev/forestry/cciss-suitability',
  },
  {
    title: 'LiDAR forestry',
    description:
      'Review openings, plot statistics and stand structure from the LiDAR sample: gaps, plots, texture, edges and vegetation proximity.',
    href: '/dev/lidar/forestry/',
    icon: Trees,
    color: 'bg-cyan-700',
    label: '/dev/lidar/forestry',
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
  useEffect(() => {
    const previous = document.title
    document.title = 'Forestry tools · PGMaps Dev'
    return () => {
      document.title = previous
    }
  }, [])
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto px-4 pb-8 pt-24 sm:px-6 sm:pb-12 sm:pt-28 md:py-12">
        <div className="mb-8 sm:mb-10">
          <Link
            to="/dev"
            className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Dev library
          </Link>
          <div className="mb-3 flex w-fit items-center gap-2 rounded-md border bg-background px-3 py-1 text-sm font-medium text-muted-foreground">
            <TreePine className="h-4 w-4" />
            Forestry
          </div>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Forestry tools</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
            Planning utilities for forest roads, cutblocks and stands: terrain, volume, visual quality, climate
            suitability, landscape scenarios and LiDAR structure.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {forestryTools.map((entry) => (
            <DevCard key={entry.href} {...entry} />
          ))}
        </div>
      </div>
    </div>
  )
}
