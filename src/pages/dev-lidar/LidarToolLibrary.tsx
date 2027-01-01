import { surveyLinks } from './change/demos'
import { Layers3, Sprout } from 'lucide-react'
import { DevCard, type DevEntry } from '@/components/dev/DevCard'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { LIDAR_TOOL_ICONS } from './LidarToolPicker'
import { STAND_VIEWS, TOOL_ENTRIES } from './stand/views'
import { toolPath, type LidarToolId } from './workspaceTools'

/** Each tool's tile colour: data and coverage slate, forest emerald, terrain cyan, buildings amber. */
const TOOL_COLORS: Record<LidarToolId, string> = {
  explorer: 'bg-teal-700',
  stand: 'bg-emerald-700',
  coverage: 'bg-slate-700',
  catalogue: 'bg-slate-700',
  data: 'bg-slate-700',
  inventory: 'bg-emerald-700',
  forsite: 'bg-teal-700',
  volume: 'bg-green-800',
  compare: 'bg-teal-700',
  canopy: 'bg-emerald-700',
  maps: 'bg-teal-700',
  tiles: 'bg-emerald-700',
  occlusion: 'bg-teal-700',
  terrain: 'bg-cyan-700',
  trees: 'bg-emerald-700',
  forestry: 'bg-green-800',
  species: 'bg-emerald-700',
  buildings: 'bg-amber-700',
  transects: 'bg-cyan-700',
}

const explorerPath = toolPath('explorer')
const explorerFiles = [
  { label: 'Open local LAS / LAZ in the 3D explorer', href: explorerPath + '#file=1' },
  { label: 'Open local Potree 2 in the 3D explorer', href: explorerPath + '#file=potree' },
]
/** The stand map's views keep their own addresses. */
const standViews = STAND_VIEWS.filter((view) => view.id !== 'stand').map((view) => ({
  label: view.label,
  href: toolPath(view.id),
}))
const SUBPAGES: Partial<Record<LidarToolId, { label: string; href: string }[]>> = {
  explorer: explorerFiles,
  stand: standViews,
  compare: surveyLinks,
}
const RESTORATION_PATH = '/dev/lidar/restoration'

/** The LiDAR hub: every LiDAR page as a card, on the same frame as /dev and /dev/forestry. */
const LIDAR_ENTRIES: DevEntry[] = [
  ...TOOL_ENTRIES.map((tool) => ({
    subpages: SUBPAGES[tool.id],
    title: tool.title,
    description: tool.description,
    detail:
      tool.id === 'explorer'
        ? 'Files stay in this tab. For a .pgmaps survey, choose Open survey file… in the plot menu.'
        : tool.outputs,
    href: toolPath(tool.id),
    icon: LIDAR_TOOL_ICONS[tool.id],
    color: TOOL_COLORS[tool.id],
    label: toolPath(tool.id),
  })),
  {
    title: 'LiDAR road restoration',
    description:
      'Build a DEM and slope in one pass, or add vegetation, structure and density metrics. Send the ground grid to Terrain & watersheds.',
    detail: 'LAS/LAZ · terrain confidence · GeoTIFF rasters · mean-height cells',
    href: RESTORATION_PATH,
    icon: Sprout,
    color: 'bg-emerald-700',
    label: RESTORATION_PATH,
  },
]

export function LidarToolLibrary({ valid = true }: { valid?: boolean }) {
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-gradient-to-b from-background to-muted/30"
      aria-label="LiDAR tool library"
    >
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <ToolPageHeader
          size="lg"
          className="mb-8 sm:mb-10"
          back={<DevLibraryBackLink />}
          eyebrow="LiDAR"
          eyebrowIcon={Layers3}
          eyebrowClassName="text-muted-foreground"
          title="LiDAR tools"
          description="BC's LiDAR coverage, your own point clouds and the processed BC 093G086 tile: canopy, trees, volume, buildings and terrain. View local scans in the 3D explorer. Use Import & data for projects and point streams. Each tool explains its example and limits."
        />
        {!valid && (
          <div role="alert" className="-mt-4 mb-6">
            <InlineAlert tone="warning">That LiDAR tool was not found. Choose a tool below.</InlineAlert>
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {LIDAR_ENTRIES.map((entry) => (
            <DevCard key={entry.href} {...entry} />
          ))}
        </div>
      </div>
    </div>
  )
}
