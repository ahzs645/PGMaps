import { streetStyles } from '@/lib/mapApps/controls'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { MapExtras } from '@/components/ui/map-extras'
import { appAtPath } from '@/lib/mapApps/catalogue'
import { useMiniDisplay } from './display'

const MiniMapTools = lazy(() => import('./MiniMapTools'))
const tools = (controls: ReactNode, hidden: boolean) => (
  <Suspense fallback={controls}>
    <MiniMapTools controls={controls} hidden={hidden} />
  </Suspense>
)

export function MiniMapProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  const enabled =
    pathname.replace(/\/+$/, '') === '/mini-maps' || !!appAtPath(pathname, search) || pathname.startsWith('/projects/')
  const { mapTheme } = useMiniDisplay()
  // Coalesce rapid changes to both pickers. Interrupting a style diff with
  // the original style can leave the persistent map waiting for styledata.
  const [applied, apply] = useState(mapTheme)
  useEffect(() => {
    if (applied === mapTheme) return
    const timer = setTimeout(() => apply(mapTheme), 250)
    return () => clearTimeout(timer)
  }, [mapTheme, applied])
  return <MapExtras value={enabled ? { mapTheme: applied, streetStyles, tools } : null}>{children}</MapExtras>
}
