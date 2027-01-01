import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { ImageryBasemap } from '@/components/ui/imagery-basemap'

type OnStatus = (state: 'ready' | 'failed') => void

/** Switching between working basemaps keeps the same camera. A failure belongs only to the failed choice. */
export function SurveyRequest({
  basemap,
  fallback,
  children,
}: {
  basemap: ImageryBasemap
  fallback: ReactNode
  children: (ready: boolean, onStatus: OnStatus) => ReactNode
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | { failed: ImageryBasemap }>('loading')
  const failed = typeof status === 'object' && status.failed === basemap
  const ready = status === 'ready'
  const onStatus = useCallback<OnStatus>((next) => setStatus(next === 'ready' ? next : { failed: basemap }), [basemap])
  useEffect(() => {
    if (failed || ready) return
    const timer = window.setTimeout(() => onStatus('failed'), 12000)
    return () => window.clearTimeout(timer)
  }, [failed, ready, onStatus])
  return failed ? fallback : children(ready, onStatus)
}
