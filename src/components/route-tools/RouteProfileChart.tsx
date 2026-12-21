import { useMemo } from 'react'
import { TrailProfile } from '@/components/map/TrailProfile'
import { evenElevations, type RouteProfile } from '@/lib/routeTools/profile'
import { useTheme } from '@/lib/theme/ThemeProvider'

/**
 * A route's elevation profile as the shared `TrailProfile` chart: the heights resampled at equal
 * steps (`evenElevations`), in the page's theme. A scrub reports the share of the way along the
 * route, or null when the finger leaves. Nothing is drawn with fewer than two known heights.
 * `RouteToolsPanel` and the ski page's route planner both draw their profile with it.
 */
export function RouteProfileChart({
  profile,
  color,
  onScrub,
  count = 80,
}: {
  profile: Pick<RouteProfile, 'distances' | 'elevations' | 'lengthMetres'>
  color: string
  onScrub: (fraction: number | null) => void
  count?: number
}) {
  const { resolvedTheme, forcedTheme } = useTheme()
  const heights = useMemo(() => evenElevations(profile, count), [profile, count])
  if (!heights) return null
  return (
    <TrailProfile
      samples={heights}
      distance={profile.lengthMetres}
      dark={(forcedTheme ?? resolvedTheme) === 'dark'}
      color={color}
      onScrub={async (reading) => onScrub(reading?.fraction ?? null)}
    />
  )
}
