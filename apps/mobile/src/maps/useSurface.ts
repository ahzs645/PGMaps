import { useMemo, useState } from 'react'
import { defaultSurface, surfacePeriod, type SurfaceChoice } from '@/maps/pgdata/surfaceTemperature'
import { useRasterFrames } from './RasterFrames'

export function useSurface(active: boolean) {
  const [saved, change] = useState<SurfaceChoice>()
  const choice = useMemo(() => (active ? (saved ?? defaultSurface()) : undefined), [active, saved])
  const enabled = !!choice?.enabled
  const requested = useMemo(() => (choice ? { key: choice.date, value: choice.date } : null), [choice])
  const frames = useRasterFrames(enabled, requested)
  const shown = frames[0]?.value
  return useMemo(() => {
    if (!choice) return undefined
    const pending = enabled && shown !== choice.date
    return { choice, change, frames, shown: shown ? surfacePeriod(shown) : undefined, pending }
  }, [choice, frames, shown, enabled])
}
