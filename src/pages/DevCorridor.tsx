import { lazy, Suspense, type ComponentType } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ToolState } from '@/lib/state/web/ToolState'
import { corridorView, type CorridorView } from './dev-corridor/shell/views'

const LineViews = lazy(() => import('./dev-corridor/LineViews'))
const Twin = lazy(() => import('./dev-corridor/twin/Twin'))
const LiveCity = lazy(() => import('./dev-corridor/city/LiveCity'))
const SiteDiagram = lazy(() => import('./dev-corridor/diagram/SiteDiagram'))
const Resources = lazy(() => import('./dev-corridor/resources/Resources'))
const Tabletop = lazy(() => import('./dev-corridor/tabletop/Tabletop'))
const Screening = lazy(() => import('./dev-corridor/screening/Screening'))

const pages: Record<CorridorView, ComponentType> = {
  replay: Twin,
  'prince-george': LineViews,
  mcbride: LineViews,
  lidar: LineViews,
  fire: LineViews,
  city: LiveCity,
  diagram: SiteDiagram,
  mining: Resources,
  forests: Resources,
  energy: Resources,
  screening: Screening,
  tabletop: Tabletop,
}

export default function DevCorridor({ entry }: { entry?: 'diagram' }) {
  const [params] = useSearchParams()
  // Keep the replay at the root and the original Prince George fallback for unknown line views.
  const { id, title } = corridorView(entry ?? params.get('view')) ?? {
    id: 'prince-george',
    title: 'Prince George transmission line',
  }
  const View = pages[id]
  useDocumentTitle(title + ' · PGMaps')
  // Replay and line work live for this visit. Each scene still unmounts when its view closes.
  return (
    <ToolState>
      <Suspense
        fallback={
          <div className="grid h-full place-items-center bg-background text-sm text-muted-foreground" role="status">
            Loading the corridor…
          </div>
        }
      >
        <View />
      </Suspense>
    </ToolState>
  )
}
