import { useIsMobile } from '@/hooks/useIsMobile'
import { lazy, Suspense, type ReactNode } from 'react'
import {
  CalendarDays,
  Box,
  Boxes,
  BookOpen,
  Files,
  FolderOpen,
  Grid2X2,
  Layers3,
  MapPinned,
  ListFilter,
  Search,
  ChevronDown,
  ScanLine,
  Route,
  Spline,
  Trees,
  FolderX,
} from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { TabBar } from '@/components/ui/tab-bar'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { isRevelstoke, hasDates } from './overview/related/surveys'
import type { Cloud } from './cloud'
import type { PanelSession, PlotSessions } from './panelSession'
import type { LocalSurvey } from './surveyFile'
import { usePlot } from './usePlot'
import type { SceneMode } from './sceneData'
import type { ComparisonProduct } from './viewChoices'
import type { SceneController } from './useScene'
import { NO_FILTERS } from './sceneData'

const DatesView = lazy(() => import('./overview/related/DatesView').then((m) => ({ default: m.DatesView })))
function DatesPanel({
  cloud,
  survey,
  product,
  request,
  session,
}: {
  session: PanelSession
  cloud: Cloud
  survey?: LocalSurvey
  product: ComparisonProduct
  request: number
}) {
  const { cloud: other, error, retry } = usePlot(cloud.id === '3792' ? '3793' : '3792', survey)
  if (other) return <DatesView session={session} cloud={cloud} other={other} initial={product} request={request} />
  return (
    <div role="status" className="m-auto space-y-2 p-4 text-sm">
      {error || 'Reading the matching survey…'}{' '}
      {error && (
        <button type="button" className="underline" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  )
}

const SourceVoxels = lazy(() => import('./columns/SourceVoxels').then((m) => ({ default: m.SourceVoxels })))
const AcquisitionView = lazy(() =>
  import('./acquisition/AcquisitionView').then((m) => ({ default: m.AcquisitionView })),
)
const StructureView = lazy(() => import('./structure/StructureView').then((m) => ({ default: m.StructureView })))
const PlotCatalog = lazy(() => import('./catalog/PlotCatalog').then((m) => ({ default: m.PlotCatalog })))
const SectionView = lazy(() => import('./section/SectionView').then((m) => ({ default: m.SectionView })))
const MethodsView = lazy(() => import('./methods/MethodsView').then((m) => ({ default: m.MethodsView })))
const BoundaryView = lazy(() => import('./boundaries/BoundaryView').then((m) => ({ default: m.BoundaryView })))

const sceneTab = { value: 'scene', label: '3D scene', icon: Box } as const
const tilesTab = { value: 'tiles', label: 'Tiles', icon: Grid2X2 } as const
const panels = [
  { value: 'dates', label: 'Compare dates', icon: CalendarDays },
  { value: 'section', label: 'Cross-section', icon: ScanLine },
  { value: 'counts', label: 'Source voxels', icon: Boxes },
  { value: 'rasters', label: 'Raster layers', icon: Layers3 },
  { value: 'boundaries', label: 'Plot boundaries', icon: Spline },
  { value: 'methods', label: 'Processing steps', icon: BookOpen },
  { value: 'catalog', label: 'Plot catalogue', icon: MapPinned },
  { value: 'structure', label: 'Branch models', icon: Trees },
  { value: 'acquisition', label: 'Scanner & occlusion', icon: Route },
] as const
export type Panel = (typeof panels)[number]['value']
/** Shown beside the 3D scene. Every other panel is a view of its own, because its task or data differs. */
export type ScenePanelName = 'rasters' | 'section' | 'boundaries'
/** One tool at a time shares the scene with the Layers panel. */
export type SceneTool = Exclude<ScenePanelName, 'rasters'>
export type SeparateView = Exclude<Panel, ScenePanelName>
export const isScenePanel = (panel: Panel): panel is ScenePanelName =>
  panel === 'rasters' || panel === 'section' || panel === 'boundaries'
export function supportsPanel(view: Panel, cloud: Cloud, plots: readonly string[]) {
  if (view === 'counts') return !!cloud.voxels
  if (view === 'dates') return isRevelstoke(cloud.id) && hasDates(plots)
  if (view === 'boundaries' && !cloud.crs) return false
  if (['methods', 'rasters', 'catalog'].includes(view) && cloud.local) return false
  if (cloud.detailTile && ['dates', 'rasters', 'methods', 'catalog'].includes(view)) return false
  return true
}
export type ExplorerView = SceneMode | Panel
export function readPanel(hash: string) {
  const panel = new URLSearchParams(hash.slice(1, 2001)).get('panel')
  return panels.find((p) => p.value === panel)?.value ?? null
}
export function ViewSwitcher({
  c,
  panel,
  tool,
  open,
  attach,
  detach,
  openFile,
  onFind,
  openPotree,
  closeFile,
  plots,
}: {
  c: SceneController
  /** The separate view in place of the scene, if any. */
  panel: SeparateView | null
  tool: SceneTool | null
  open: (v: ExplorerView | 'scene') => void
  attach: () => void
  detach?: () => void
  onFind: () => void
  openFile: () => void
  openPotree: () => void
  closeFile: () => void
  plots: readonly string[]
}) {
  const mobile = useIsMobile()
  const current = panels.find((p) => p.value === panel)
  const tiles = !!c.cloud.tiles
  const value = panel ?? (c.s.mode === 'tiles' ? 'tiles' : 'scene')
  const available = panels.filter(
    (p) =>
      (c.cloud.detailTile || supportsPanel(p.value, c.cloud, plots)) &&
      (p.value !== 'dates' || isRevelstoke(c.cloud.id)),
  )
  const item = ({ value, label, icon: Icon }: (typeof panels)[number]) => ({
    id: value,
    label,
    icon: <Icon className="size-4" />,
    onSelect: () => open(value),
    checked: panel === value || tool === value ? true : undefined,
    radio: !isScenePanel(value),
  })
  return (
    <div className="lidar-views flex min-w-0 items-center gap-1 lg:mx-auto">
      {/* With one scene and nothing else open there is no choice to make. */}
      {(tiles || panel) && (
        <TabBar<ExplorerView | 'scene'>
          variant="pill"
          label="Visualization"
          value={value}
          options={tiles ? [sceneTab, tilesTab] : [sceneTab]}
          onChange={open}
          stretch={mobile}
          activeClassName="bg-teal-700 text-white dark:bg-teal-700 dark:text-white"
          className="min-w-0 max-sm:[&_svg]:hidden"
        />
      )}
      <button
        type="button"
        title="Find a visualization"
        aria-label="Find a visualization"
        className="hidden size-8 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:ring-2 md:flex"
        onClick={onFind}
      >
        <Search className="size-4" aria-hidden />
      </button>
      <ActionMenu
        label="More views"
        width={246}
        trigger={
          <>
            {current ? (
              <current.icon className="hidden size-4 shrink-0 sm:block" />
            ) : (
              <ListFilter className="hidden size-4 shrink-0 sm:block" />
            )}
            <span className="lidar-long-name max-w-[116px] truncate max-sm:hidden">
              {current?.label ?? 'More views'}
            </span>
            <span className="lidar-compact-name sm:hidden">More</span>
            <ChevronDown className="size-3.5" />
          </>
        }
        triggerClassName={
          'flex h-8 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium ' +
          (current ? 'bg-teal-700 text-white' : 'bg-muted hover:bg-accent')
        }
        items={[
          { id: 'find', label: 'Find a visualization…', icon: <Search className="size-4" />, onSelect: onFind },
          { type: 'label', id: 'scene', label: 'Beside the 3D scene' },
          ...available.filter((p) => isScenePanel(p.value)).map(item),
          { type: 'separator', id: 'separate' },
          { type: 'label', id: 'view', label: 'Separate views' },
          ...available
            .filter((p) => !isScenePanel(p.value) && p.value !== 'acquisition' && p.value !== 'structure')
            .map(item),
          { type: 'separator', id: 'products' },
          { type: 'label', id: 'file', label: 'Local products & examples' },
          ...available.filter((p) => p.value === 'acquisition' || p.value === 'structure').map(item),
          { type: 'separator', id: 'sources' },
          { id: 'file-open', label: 'Open LAS or LAZ…', icon: <FolderOpen className="size-4" />, onSelect: openFile },
          { id: 'potree-open', label: 'Open Potree 2…', icon: <FolderOpen className="size-4" />, onSelect: openPotree },
          c.cloud.local && {
            id: 'file-close',
            label: 'Close point file',
            icon: <FolderX className="size-4" />,
            onSelect: closeFile,
          },
          { id: 'open', label: 'Open survey file…', icon: <FolderOpen className="size-4" />, onSelect: attach },
          detach && {
            id: 'close',
            label: 'Close attached survey',
            icon: <FolderX className="size-4" />,
            onSelect: detach,
          },
        ]}
      />
    </div>
  )
}

export function ExtraView({
  c,
  panel,
  open,
  plots,
  select,
  survey,
  product,
  request,
  sessions,
}: {
  c: SceneController
  request: number
  sessions: PlotSessions
  product: ComparisonProduct
  panel: SeparateView
  open: (view: ExplorerView) => void
  plots: readonly string[]
  select: (id: string) => void
  survey?: LocalSurvey
}) {
  const { cloud } = c
  const render = () => {
    switch (panel) {
      case 'dates':
        return <DatesPanel session={sessions.dates} cloud={cloud} survey={survey} product={product} request={request} />
      case 'counts':
        return <SourceVoxels session={sessions.counts} cloud={cloud} onSample={() => open('voxels')} />
      case 'methods':
        return (
          <MethodsView
            cloud={cloud}
            onOpen={(view, row?: number) => {
              open(view)
              if (
                (view !== 'points' && view !== 'section') ||
                row === undefined ||
                !Number.isInteger(row) ||
                row < 0 ||
                row >= cloud.ids.length
              )
                return
              c.setPicked(row)
              const previous = c.s.filters.section
              const axis = previous?.axis ?? 'y'
              const centre = cloud.positions[3 * row + (axis === 'x' ? 0 : 1)]
              const section =
                view === 'section'
                  ? {
                      axis,
                      center: Math.max(0, Math.min(cloud.size, centre)),
                      width: previous?.width ?? Math.min(cloud.size, 10),
                    }
                  : null
              if (!c.selection.visible[row]) c.resetFilters()
              if (section || !c.selection.visible[row])
                c.filter({ ...(!c.selection.visible[row] ? NO_FILTERS : {}), section })
              c.patch({ hidePoints: false, ...(cloud.tileIds ? { tile: cloud.tileIds[row] } : {}) })
            }}
          />
        )
      case 'catalog':
        return (
          <PlotCatalog cloud={cloud} survey={survey} plots={plots.filter((id) => id !== 'local')} select={select} />
        )
      case 'structure':
        return <StructureView />
      case 'acquisition':
        return <AcquisitionView />
    }
  }
  return (
    <ErrorBoundary key={panel}>
      <Suspense
        fallback={
          <div role="status" className="m-auto flex items-center gap-2 text-sm">
            <Files className="size-4" /> Loading view…
          </div>
        }
      >
        {render()}
      </Suspense>
    </ErrorBoundary>
  )
}

/** A tool that works on the returns in the scene. Its edits show there at once. */
export function SceneToolPanel({ c, tool, close }: { c: SceneController; tool: SceneTool; close: ReactNode }) {
  const { label, icon: Icon } = panels.find((p) => p.value === tool)!
  return (
    <section
      aria-label={label + ' panel'}
      className="lidar-tool flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background text-foreground shadow-lg"
    >
      <header className="flex min-h-9 shrink-0 items-center gap-1.5 border-b py-0.5 pl-3 pr-1">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <h2 className="mr-auto text-xs font-semibold">{label}</h2>
        {close}
      </header>
      <ErrorBoundary key={tool}>
        <Suspense
          fallback={
            <div role="status" className="m-auto p-3 text-sm">
              Loading {label.toLowerCase()}…
            </div>
          }
        >
          {tool === 'section' ? (
            <SectionView c={c} />
          ) : (
            <BoundaryView cloud={c.cloud} mask={c.boundary} onApply={c.setBoundary} />
          )}
        </Suspense>
      </ErrorBoundary>
    </section>
  )
}
