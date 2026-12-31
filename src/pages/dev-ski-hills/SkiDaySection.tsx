import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { InlineAlert, SidebarSection, StatGrid } from '@/components/ui/map-panels'
import { formatClock, formatSpeed } from '@/lib/activity/format'
import { readSkiDay, type SkiDay } from './skiDay'
import { metres, rise, type SkiHill } from './skiHill'

/** A day's track, read from a file in the browser: what it was, and the way to replay it on the map. */
export function SkiDaySection({
  hill,
  name,
  day,
  titleOf,
  onDay,
  onReplay,
  onSelect,
}: {
  hill: SkiHill
  name: string
  day: SkiDay | null
  titleOf: (id: string) => string
  onDay: (day: SkiDay | null) => void
  onReplay: () => void
  onSelect: (id: string) => void
}) {
  const [error, setError] = useState<string | null>(null)
  const open = async ([file]: File[]) => {
    setError(null)
    try {
      const [text, { gpxFixes }] = await Promise.all([file.text(), import('@/lib/fieldNotes/gpx')])
      const { points, fixes } = gpxFixes(text)
      onDay(readSkiDay(points, fixes, hill, name))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This file could not be read.')
    }
  }
  const lifts = day?.legs.filter(({ kind }) => kind === 'lift').length ?? 0
  const runs = day?.legs.filter(({ kind }) => kind === 'run').length ?? 0
  return (
    <SidebarSection
      title="Your ski day"
      actions={
        <FileButton label="Open a GPX track of your day" accept=".gpx,application/gpx+xml" onFiles={open}>
          {day ? 'Open another' : 'Open a track'}
        </FileButton>
      }
    >
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {day ? (
        <div className="space-y-3" data-testid="ski-day">
          <StatGrid
            stats={[
              ...(hill.lifts.length ? [{ label: 'Lifts', value: String(lifts) }] : []),
              { label: hill.nordic ? 'Trail sections' : 'Runs', value: String(runs) },
              ...(day.stats.elevation.source
                ? [{ label: 'Descended', value: rise(day.stats.elevation.descentM) }]
                : []),
              { label: 'Distance', value: metres(day.stats.distanceM) },
              { label: 'Top speed', value: formatSpeed(day.stats.maxSpeed, 'metric') },
              { label: 'Moving', value: formatClock(day.stats.movingMs) },
            ]}
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={onReplay}>
              Replay on the map
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onDay(null)}>
              Remove
            </Button>
          </div>
          <ol className="max-h-56 overflow-y-auto text-xs">
            {day.legs.map((leg) => (
              <li key={leg.from}>
                <button
                  type="button"
                  className="flex w-full items-baseline gap-2 rounded px-1 py-1 text-left hover:bg-muted"
                  onClick={() => onSelect(leg.id)}
                >
                  <span className="w-16 shrink-0 tabular-nums text-muted-foreground">
                    {new Date(leg.from).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {leg.kind === 'lift' ? `Up ${titleOf(leg.id)}` : titleOf(leg.id)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            Lifts and runs are worked out from where the track goes, so one beside another can be mistaken for it.
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Replay a GPX track from a watch or phone. It is read here and not uploaded or kept.
        </p>
      )}
    </SidebarSection>
  )
}
