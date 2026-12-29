import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { storeyName } from '../mapFloors'
import { feedKinds, feedOf, type FeedKind } from './feed'
import { alarm, feedColour, feedName } from './liveColours'
import type { LiveIcon } from './liveIcons'
import type { LiveMark } from './livePaint'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { clockText, DAY } from './simulate'
import { useDoorPlaces } from './useDoorPlaces'

const icons: Record<FeedKind, LiveIcon> = { lock: 'door', sensor: 'sensor', people: 'person', alarm: 'alarm' }
/** Minutes that a message stays on the map. */
const FRESH = 10
const MOST = 80

/** The day as a stream of messages from locks, sensors and room counters, up to the time on the page. */
export function useFeed({ active, stats, building, story, at, lookAt }: LiveContext): LiveMode {
  const { doors, error } = useDoorPlaces(active, stats, building)
  const [only, setOnly] = useState<FeedKind>()
  const [chosen, setChosen] = useState<string>()
  const day = useMemo(
    () => (active && doors ? feedOf(stats, building, doors, story) : []),
    [active, stats, building, doors, story],
  )
  const past = useMemo(() => day.filter(({ time }) => time >= DAY.from && time <= at), [day, at])
  const shown = past.filter(({ kind }) => !only || kind === only)
  const fresh = useMemo(() => {
    // One mark for a place, with its latest word.
    const places = new Map<string, LiveMark>()
    for (const { id, kind, time, storey, at: point, bad, what } of past) {
      if ((only && kind !== only) || (time <= at - FRESH && id !== chosen)) continue
      const key = storey + point.join()
      if (places.has(key) && id !== chosen) continue
      places.set(key, {
        id,
        storey,
        at: point,
        icon: icons[kind],
        colour: bad ? alarm : feedColour[kind],
        chosen: id === chosen,
        label: id === chosen || kind === 'alarm' ? what : undefined,
        small: !bad && id !== chosen,
      })
    }
    return { marks: [...places.values()] }
  }, [past, only, at, chosen])
  return {
    picture: active ? fresh : nothing,
    legend: {
      title: 'Last 10 minutes (simulated)',
      entries: [
        ...feedKinds
          .filter((kind) => kind !== 'alarm')
          .map((kind) => ({
            id: 'feed-' + kind,
            label: feedName[kind],
            colour: feedColour[kind],
            symbol: 'point' as const,
          })),
        { id: 'feed-bad', label: 'Needs a look', colour: alarm, symbol: 'point' as const },
      ],
    },
    onPress: (press) => setChosen('mark' in press ? press.mark : undefined),
    panel: (
      <>
        <SidebarSection>
          {error ? (
            <InlineAlert tone="warning">{error}</InlineAlert>
          ) : (
            <StatGroup
              aria-label="Messages so far"
              variant="tiles"
              columns={4}
              size="sm"
              items={feedKinds.map((kind) => ({
                key: kind,
                label: feedName[kind],
                value: doors ? past.filter((e) => e.kind === kind).length : '',
                loading: !doors,
                onToggle: () => setOnly(only === kind ? undefined : kind),
                pressed: only === kind,
                toggleLabel: `Show only ${feedName[kind].toLowerCase()}`,
              }))}
            />
          )}
        </SidebarSection>
        <ListHeader count={shown.length} noun={['message today', 'messages today']} />
        {shown.slice(0, MOST).map((event) => (
          <ResultRow
            key={event.id}
            title={event.what}
            subtitle={`${event.where} · ${storeyName(event.storey)}`}
            trailing={clockText(event.time)}
            dotColor={event.bad ? alarm : feedColour[event.kind]}
            selected={event.id === chosen}
            onClick={() => {
              setChosen(event.id)
              lookAt({ storey: event.storey, points: [event.at] })
            }}
          />
        ))}
        {shown.length > MOST && (
          <p className="px-4 py-3 text-xs text-muted-foreground">The latest {MOST} are listed.</p>
        )}
      </>
    ),
  }
}
