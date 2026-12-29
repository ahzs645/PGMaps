import { useMemo, useState } from 'react'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { metresText, placeUse, timeText } from '../campusStatsView'
import { storeyName } from '../mapFloors'
import { planRound } from './incident'
import { priorityColour, priorityName, youColour } from './liveColours'
import { LiveDetail } from './LiveDetail'
import type { LiveMark } from './livePaint'
import type { LiveContext, LiveMode } from './modes'
import { nothing } from './modes'
import { priorities, workOrders } from './simulate'

const orders = [
  { value: 'short', label: 'Closest next' },
  { value: 'urgent', label: 'Urgent first' },
] as const

/** Made-up repairs, and one walk that visits them all. */
export function useWork({ active, stats, building, story, lookAt }: LiveContext): LiveMode {
  const [order, setOrder] = useState<(typeof orders)[number]['value']>('urgent')
  const [chosen, setChosen] = useState<string>()
  const [wanted, setWanted] = useState(active)
  if (active && !wanted) setWanted(true)
  const start = useMemo(
    () =>
      stats.rooms.find(({ name, storey }) => /facilities/i.test(name) && building.floors.includes(storey)) ??
      [...stats.targets('lift'), ...stats.targets('stairs'), ...stats.rooms].find(({ storey }) =>
        building.floors.includes(storey),
      )!,
    [stats, building],
  )
  const jobs = useMemo(() => workOrders(stats, building, story), [stats, building, story])
  const round = useMemo(
    () =>
      wanted
        ? planRound(
            stats,
            start,
            jobs,
            'walk',
            order === 'urgent' ? ({ priority }) => priorities.indexOf(priority) : undefined,
          )
        : { stops: [], missed: [] },
    [wanted, stats, start, jobs, order],
  )
  const picture = useMemo(
    () => ({
      lines: round.stops.map(({ walk, item }) => ({
        line: walk.line,
        colour: item.id === chosen ? youColour : '#5d7f92',
        width: item.id === chosen ? 6 : 4,
      })),
      marks: [
        { id: 'start', storey: start.storey, at: start.at, icon: 'wrench', colour: youColour, label: 'Start' },
        ...round.stops.map(({ item }, i) => ({
          id: item.id,
          storey: item.place.storey,
          at: item.place.at,
          text: String(i + 1),
          colour: priorityColour[item.priority],
          chosen: item.id === chosen,
          label: item.id === chosen ? item.place.number : undefined,
        })),
      ] satisfies LiveMark[],
    }),
    [round, start, chosen],
  )
  const total = round.stops.reduce(
    (sum, { walk, item }) => ({
      metres: sum.metres + walk.metres,
      seconds: sum.seconds + walk.seconds + item.takes * 60,
    }),
    { metres: 0, seconds: 0 },
  )
  const stop = round.stops.find(({ item }) => item.id === chosen)
  return {
    picture: active ? picture : nothing,
    legend: {
      title: 'Work orders (simulated)',
      entries: priorities.map((priority) => ({
        id: 'work-' + priority,
        label: priorityName[priority],
        colour: priorityColour[priority],
        symbol: 'point',
      })),
    },
    onPress: (press) => setChosen('mark' in press && press.mark !== 'start' ? press.mark : undefined),
    panel: (
      <>
        {stop && (
          <LiveDetail
            title={stop.item.what}
            subtitle={`${stop.item.id} · ${placeUse(stop.item.place)} ${stop.item.place.number ?? ''}`}
            colour={priorityColour[stop.item.priority]}
            facts={[
              ['Priority', priorityName[stop.item.priority]],
              ['Floor', storeyName(stop.item.place.storey)],
              ['Walk from the last stop', `${metresText(stop.walk.metres)} · ${timeText(stop.walk.seconds)}`],
              ['Work', stop.item.takes + ' min'],
            ]}
            onClose={() => setChosen(undefined)}
          />
        )}
        <SidebarSection className="space-y-3">
          <SegmentedControl label="Order of the round" options={orders} value={order} onChange={setOrder} />
          <StatGroup
            aria-label="Round"
            variant="tiles"
            columns={2}
            items={[
              { label: 'Walking', value: metresText(total.metres) },
              { label: 'Walk and work', value: timeText(total.seconds) },
            ]}
          />
          {round.missed.length > 0 && (
            <InlineAlert tone="warning">
              No mapped walk reaches {round.missed.map(({ place }) => place.number ?? place.name).join(', ')}.
            </InlineAlert>
          )}
        </SidebarSection>
        <ListHeader count={round.stops.length} noun={['stop', 'stops']} />
        {round.stops.map(({ item, walk }, i) => (
          <ResultRow
            key={item.id}
            leading={
              <span
                className="mt-0.5 grid size-5 place-items-center rounded-full text-2xs font-bold text-white"
                style={{ backgroundColor: priorityColour[item.priority] }}
              >
                {i + 1}
              </span>
            }
            title={item.what}
            subtitle={`${item.place.number ?? item.place.name} · ${storeyName(item.place.storey)}`}
            trailing={metresText(walk.metres)}
            selected={item.id === chosen}
            onClick={() => {
              setChosen(item.id)
              lookAt({ storey: item.place.storey, points: [item.place.at] })
            }}
          />
        ))}
      </>
    ),
  }
}
