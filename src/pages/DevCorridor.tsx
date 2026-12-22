import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'

const LineViews = lazy(() => import('./dev-corridor/LineViews'))
const Twin = lazy(() => import('./dev-corridor/twin/Twin'))

/** The corridor twin, or one of the earlier single-line views when `?view=` names one. */
export default function DevCorridor() {
  const [params] = useSearchParams()
  const View = params.has('view') ? LineViews : Twin
  return (
    <Suspense
      fallback={
        <div className="grid h-full place-items-center bg-[#070707] text-sm text-white/70" role="status">
          Loading the corridor…
        </div>
      }
    >
      <View />
    </Suspense>
  )
}
