import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ToolState } from '@/lib/state/web/ToolState'

const LineViews = lazy(() => import('./dev-corridor/LineViews'))
const Twin = lazy(() => import('./dev-corridor/twin/Twin'))
const LiveCity = lazy(() => import('./dev-corridor/city/LiveCity'))
const Resources = lazy(() => import('./dev-corridor/resources/Resources'))
const Tabletop = lazy(() => import('./dev-corridor/tabletop/Tabletop'))
const Screening = lazy(() => import('./dev-corridor/screening/Screening'))

const replay = { View: Twin, title: 'Corridor watch' }
const princeGeorge = { View: LineViews, title: 'Prince George transmission line' }
const views = new Map([
  ['prince-george', princeGeorge],
  ['mcbride', { View: LineViews, title: 'McBride transmission line' }],
  ['lidar', { View: LineViews, title: 'LiDAR spans' }],
  ['fire', { View: LineViews, title: 'Fire history' }],
  ['city', { View: LiveCity, title: 'Live city · Prince George' }],
  ['mining', { View: Resources, title: 'BC mining' }],
  ['forests', { View: Resources, title: 'BC forests' }],
  ['energy', { View: Resources, title: 'BC energy' }],
  ['screening', { View: Screening, title: 'Wind & solar screening' }],
  ['tabletop', { View: Tabletop, title: 'Tabletop models' }],
])

export default function DevCorridor() {
  const [params] = useSearchParams()
  const view = params.get('view')
  // Keep the replay at the root and the original Prince George fallback for unknown line views.
  const { View, title } = view === null ? replay : (views.get(view) ?? princeGeorge)
  useDocumentTitle(title + ' · PGMaps')
  // Replay and line work live for this visit. Each scene still unmounts when its view closes.
  return (
    <ToolState>
      <Suspense
        fallback={
          <div className="grid h-full place-items-center bg-[#070707] text-sm text-white/70" role="status">
            Loading the corridor…
          </div>
        }
      >
        <View />
      </Suspense>
    </ToolState>
  )
}
