import { lazy, Suspense, type ReactNode } from 'react'
import {
  CalendarDays,
  Box,
  Boxes,
  BookOpen,
  Files,
  FolderOpen,
  Layers3,
  MapPinned,
  Search,
  ChevronDown,
  ScanLine,
  Route,
  Spline,
  Trees,
  FolderX,
} from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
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

const SectionView = lazy(() => import('./section/SectionView').then((m) => ({ default: m.SectionView })))
const MethodsView = lazy(() => import('./methods/MethodsView').then((m) => ({ default: m.MethodsView })))
const BoundaryView = lazy(() => import('./boundaries/BoundaryView').then((m) => ({ default: m.BoundaryView })))

const button =
  'flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 touch:h-10'

/** Names a link can use for what opens beside the scene, over it or in its place. */
const panels = [
  { value: 'dates', label: 'Compare dates', icon: CalendarDays },
  { value: 'methods', label: 'Processing steps', icon: BookOpen },
  { value: 'section', label: 'Cross-section', icon: ScanLine },
  { value: 'boundaries', label: 'Plot boundaries', icon: Spline },
  { value: 'rasters', label: 'Raster layers', icon: Layers3 },
  { value: 'counts', label: 'Source voxels', icon: Boxes },
  { value: 'structure', label: 'Tree models', icon: Trees },
  { value: 'acquisition', label: 'Scanner path and occlusion', icon: Route },
  { value: 'catalog', label: 'Find plots', icon: MapPinned },
] as const
export type Panel = (typeof panels)[number]['value']
/** One tool at a time shares the scene with the Layers panel. */
export type SceneTool = 'section' | 'boundaries'
/** Only these take the place of the scene: each draws scenes of its own side by side. */
export type SeparateView = 'dates' | 'methods'
export const isTool = (panel: ExplorerView | null): panel is SceneTool => panel === 'section' || panel === 'boundaries'
export const isSeparate = (panel: ExplorerView | null): panel is SeparateView =>
  panel === 'dates' || panel === 'methods'
export function supportsPanel(view: Panel, cloud: Cloud, plots: readonly string[]) {
  if (view === 'counts') return !!cloud.voxels
  if (view === 'dates') return isRevelstoke(cloud.id) && hasDates(plots)
  if (view === 'boundaries' && !cloud.crs) return false
  if (['methods', 'rasters'].includes(view) && cloud.local) return false
  if (cloud.detailTile && ['dates', 'rasters', 'methods'].includes(view)) return false
  return true
}
export type ExplorerView = SceneMode | 'tiles' | Panel
export function readPanel(hash: string) {
  const panel = new URLSearchParams(hash.slice(1, 2001)).get('panel')
  return panels.find((p) => p.value === panel)?.value ?? null
}

/** Finding data, opening data and the two views with scenes of their own. What is in the scene is set beside it. */
export function ViewSwitcher({
  c,
  panel,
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
  open: (v: ExplorerView | 'scene') => void
  attach: () => void
  detach?: () => void
  onFind: () => void
  openFile: () => void
  openPotree: () => void
  closeFile: () => void
  plots: readonly string[]
}) {
  const { cloud } = c
  const current = panels.find((p) => p.value === panel)
  const available = panels.filter(
    (p) =>
      isSeparate(p.value) &&
      (cloud.detailTile ? !cloud.local : supportsPanel(p.value, cloud, plots)) &&
      (p.value !== 'dates' || isRevelstoke(cloud.id)),
  )
  const Current = current?.icon ?? Box
  const folder = <FolderOpen className="size-4" />
  return (
    <div className="lidar-views flex min-w-0 items-center gap-1 lg:mx-auto">
      <button type="button" className={button} title="Find plots on a map" onClick={() => open('catalog')}>
        <MapPinned className="size-4" aria-hidden />
        <span className="lidar-long-name max-sm:sr-only">Find plots</span>
      </button>
      <ActionMenu
        label="Open a file"
        width={246}
        trigger={
          <>
            <FolderOpen className="size-4" aria-hidden />
            <span className="lidar-long-name max-sm:sr-only">Open</span>
            <ChevronDown className="size-3.5" aria-hidden />
          </>
        }
        triggerClassName={button}
        items={[
          { id: 'file-open', label: 'LAS or LAZ…', icon: folder, onSelect: openFile },
          { id: 'potree-open', label: 'Potree 2…', icon: folder, onSelect: openPotree },
          { id: 'open', label: 'Survey file…', icon: folder, onSelect: attach },
          (cloud.local || detach) && { type: 'separator', id: 'close-line' },
          cloud.local && {
            id: 'file-close',
            label: 'Close point file',
            icon: <FolderX className="size-4" />,
            onSelect: closeFile,
          },
          detach && {
            id: 'close',
            label: 'Close attached survey',
            icon: <FolderX className="size-4" />,
            onSelect: detach,
          },
        ]}
      />
      {available.length > 0 && (
        <ActionMenu
          label="Views"
          width={246}
          trigger={
            <>
              <Current className="size-4 shrink-0" aria-hidden />
              <span className="lidar-long-name max-w-[126px] truncate max-sm:sr-only">
                {current?.label ?? '3D scene'}
              </span>
              <ChevronDown className="size-3.5" aria-hidden />
            </>
          }
          triggerClassName={button + (current ? ' bg-teal-700 text-white hover:bg-teal-800' : '')}
          items={[
            {
              id: 'scene',
              label: '3D scene',
              icon: <Box className="size-4" />,
              radio: true,
              checked: !panel,
              onSelect: () => open('scene'),
            },
            ...available.map(({ value, label, icon: Icon }) => ({
              id: value,
              label,
              icon: <Icon className="size-4" />,
              radio: true,
              checked: panel === value,
              onSelect: () => open(value),
            })),
          ]}
        />
      )}
      <button
        type="button"
        title="Find a visualization"
        aria-label="Find a visualization"
        className={button}
        onClick={onFind}
      >
        <Search className="size-4" aria-hidden />
      </button>
    </div>
  )
}

export function ExtraView({
  c,
  panel,
  open,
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
  survey?: LocalSurvey
}) {
  const { cloud } = c
  const render = () => {
    switch (panel) {
      case 'dates':
        return <DatesPanel session={sessions.dates} cloud={cloud} survey={survey} product={product} request={request} />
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
