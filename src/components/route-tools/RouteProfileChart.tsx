import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { linePath } from '@/lib/chartMarks'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { LinkedProfile } from '@/components/LinkedProfile'
import { linePanel, panelsFigure } from '@/lib/analysisFigures'
import { useMemo, useState } from 'react'
import { TrailProfile } from '@/components/map/TrailProfile'
import { evenElevations, type RouteProfile } from '@/lib/routeTools/profile'
import { useTheme } from '@/lib/theme/ThemeProvider'

function routeFigure(profile: Pick<RouteProfile, 'distances' | 'elevations'>, color: string) {
  return panelsFigure(
    'Elevation along the route',
    'Distance (m)',
    [
      linePanel('Elevation', 'm', [
        {
          label: 'Ground',
          color,
          points: profile.distances.map((x, i) => ({
            x,
            y: Number.isFinite(profile.elevations[i]) ? profile.elevations[i] : null,
          })),
        },
      ]),
    ],
    {},
    'Sampled elevation. Missing heights leave gaps.',
  )
}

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
  const [open, setOpen] = useState(false)
  const figure = useMemo(() => (open ? routeFigure(profile, color) : null), [open, profile, color])
  if (!heights) return null
  return (
    <>
      <TrailProfile
        projectLine={linePath}
        samples={heights}
        distance={profile.lengthMetres}
        dark={(forcedTheme ?? resolvedTheme) === 'dark'}
        color={color}
        onScrub={async (reading) => onScrub(reading?.fraction ?? null)}
      />
      <AnalysisFigureButton build={() => routeFigure(profile, color)} />
      {profile.lengthMetres > 0 && (
        <CollapsibleSection label="Explore and export elevation samples" open={open} onOpenChange={setOpen}>
          {figure && (
            <LinkedProfile
              figure={figure}
              onSelect={(x) => onScrub(x / profile.lengthMetres)}
              onLeave={() => onScrub(null)}
            />
          )}
        </CollapsibleSection>
      )}
    </>
  )
}
