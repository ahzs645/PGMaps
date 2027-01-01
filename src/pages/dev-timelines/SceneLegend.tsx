import { DROUGHT_LEVELS } from '@/maps/drought/constants'
import { MapOverlay } from '@/components/ui/map-panels'
import { colors } from '@/pages/dev-corridor/scenario'
import type { DataKind } from './catalogue'
import { BURN_STOPS } from './MapScenes'
import { HOT } from './kit'

type Key = { label: string; color: string; faint?: boolean }

function keysOf(kind: DataKind, seasons: boolean, dark: boolean): Key[] {
  const hot = HOT[dark ? 'dark' : 'light']
  const ink = 'hsl(var(--foreground))'
  if (kind === 'year')
    return [
      { label: 'That day', color: hot },
      { label: 'The four weeks before', color: ink },
      { label: 'Rest of the year', color: ink, faint: true },
    ]
  if (kind === 'months')
    return [
      { label: seasons ? 'Inspected that month' : 'Inspected in the window', color: hot },
      { label: seasons ? 'Other months' : 'Other times', color: ink, faint: true },
    ]
  if (kind === 'corridor')
    return [
      { label: 'High', color: colors.High },
      { label: 'Medium', color: colors.Medium },
      { label: 'Low risk', color: colors.Low },
    ]
  if (kind === 'zoning')
    return [
      { label: 'Rezoned that day', color: hot },
      { label: 'Already rezoned', color: ink },
      { label: 'Still to come', color: ink, faint: true },
    ]
  return []
}

/** What the colours on the map mean, one line, top left. */
export function SceneLegend({ kind, seasons, dark }: { kind: DataKind; seasons: boolean; dark: boolean }) {
  if (kind === 'imagery') return null
  return (
    <MapOverlay
      position="top-left"
      clearChrome
      className="flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-x-2 gap-y-1 px-2.5 workspace-desktop:gap-x-3 py-1.5 text-xs text-foreground"
    >
      {kind === 'burn' ? (
        <>
          <span>Burned</span>
          <span
            className="h-2.5 w-28 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${BURN_STOPS.map(([, rgb]) => `rgb(${rgb.join(' ')})`).join(', ')})`,
            }}
          />
          <span>Green</span>
        </>
      ) : kind === 'drought' ? (
        <>
          <span>Drought level</span>
          {DROUGHT_LEVELS.map(({ level, color }) => (
            <span key={level} className="flex items-center gap-1 tabular-nums">
              <span className="size-3 rounded-sm border border-foreground/20" style={{ background: color }} />
              {level}
            </span>
          ))}
        </>
      ) : (
        keysOf(kind, seasons, dark).map(({ label, color, faint }) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: color, opacity: faint ? 0.3 : 1 }} />
            {label}
          </span>
        ))
      )}
    </MapOverlay>
  )
}
