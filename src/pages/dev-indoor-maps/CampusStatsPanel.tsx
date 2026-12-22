import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Accessibility,
  ArrowUpDown,
  ChartColumn,
  DoorOpen,
  Footprints,
  MapPin,
  Palette,
  Route,
  Toilet,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { EmptyHint, ListState, ResultRow, ResultRowDetail } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { statsFiguresUrl } from './campusStatsLink'
import { statTargets, type FurthestPair, type Nearest, type StatTarget } from './campusStatsTypes'
import {
  aTarget,
  cautions,
  exitNote,
  liftNote,
  metresText,
  paceNote,
  placeName,
  placeWhere,
  profileName,
  roomNumber,
  sportNote,
  timeText,
  walkKind,
} from './campusStatsView'
import { storeyName, venueOf } from './mapFloors'
import type { Standing, StatsView } from './useCampusStats'
import { WalkSummary } from './WalkSummary'

const icons: Record<StatTarget, typeof Toilet> = {
  washroom: Toilet,
  exit: DoorOpen,
  lift: ArrowUpDown,
  stairs: Footprints,
}
const colourings = [
  { value: 'none', label: 'Off' },
  { value: 'washroom', label: 'Washroom' },
  { value: 'exit', label: 'Way out' },
] as const

const standingName = ({ room, near }: Standing) =>
  room ? placeName(room) : near ? 'Beside ' + (roomNumber(near) ?? placeName(near)) : 'Chosen point'

/**
 * How far it is from one place to a washroom, a way out, a lift or stairs, with the walk on the map
 * beside it (`useCampusStats`). The figures for every room have a page of their own.
 */
export default function CampusStatsPanel({
  view,
  search,
  onDirections,
}: {
  view: StatsView
  /** The page's own place search, which reaches a room without the map. */
  search: ReactNode
  /** Opens Directions for the walk on the map. */
  onDirections?: () => void
}) {
  const { profile, error, standing, longest, colour } = view
  const avoids = profile === 'nosteps'
  return (
    <>
      <SidebarSection title="Walking distances" icon={Footprints} className="space-y-3">
        {standing ? (
          <Place standing={standing} onClear={() => view.stand()} />
        ) : (
          <>
            {search}
            {!longest && !view.asked && <EmptyHint>Choose any point on a floor, or search for a room.</EmptyHint>}
          </>
        )}
        <ToggleRow
          label={profileName.nosteps}
          icon={Accessibility}
          tone="primary"
          trailing={<span aria-hidden="true">{avoids ? 'On' : 'Off'}</span>}
          active={avoids}
          onClick={() => view.setProfile(avoids ? 'walk' : 'nosteps')}
        />
      </SidebarSection>
      {error ? (
        <SidebarSection>
          <InlineAlert title="Walking distances unavailable" tone="warning">
            {error}
            <Button size="xs" variant="outline" onClick={view.retry}>
              Retry
            </Button>
          </InlineAlert>
        </SidebarSection>
      ) : view.loading ? (
        <ListState loading loadingLabel="Measuring the campus…" />
      ) : view.nearby ? (
        <FromHere view={view} nearby={view.nearby} onDirections={onDirections} />
      ) : view.asked ? (
        <SidebarSection>
          <InlineAlert title="Room not found" tone="info">
            Choose a point on a floor, or search for a room.
          </InlineAlert>
        </SidebarSection>
      ) : (
        longest && <Longest walk={longest} onClose={view.closeLongest} onDirections={onDirections} />
      )}
      <SidebarSection title="Colour rooms by walk to" icon={Palette} className="space-y-3">
        <SegmentedControl
          label="Colour rooms by walk to"
          size="sm"
          options={colourings}
          value={colour ?? 'none'}
          onChange={(value) => view.setColour(value === 'none' ? undefined : value)}
        />
        <Button asChild variant="outline" size="sm" className="w-full">
          <Link to={statsFiguresUrl(colour ?? (view.kind === 'exit' ? 'exit' : 'washroom'), profile)}>
            <ChartColumn /> Figures for the whole campus
          </Link>
        </Button>
      </SidebarSection>
      <SidebarSection className="space-y-2 text-xs leading-5 text-muted-foreground">
        <p>{paceNote}</p>
        <p>{liftNote}</p>
        <p>{exitNote}</p>
      </SidebarSection>
    </>
  )
}

function Place({ standing, onClear }: { standing: Standing; onClear: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-muted p-2">
      <MapPin className="size-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">{standingName(standing)}</div>
        <div className="text-xs text-muted-foreground">
          {standing.room ? placeWhere(standing.room) : storeyName(standing.storey)}
        </div>
      </div>
      <Button size="icon-xs" variant="ghost" aria-label="Clear starting point" onClick={onClear}>
        <X />
      </Button>
    </div>
  )
}

function DirectionsButton({ onClick }: { onClick?: () => void }) {
  return (
    onClick && (
      <Button size="xs" variant="outline" onClick={onClick}>
        <Route /> Directions
      </Button>
    )
  )
}

function FromHere({
  view,
  nearby,
  onDirections,
}: {
  view: StatsView
  nearby: NonNullable<StatsView['nearby']>
  onDirections?: () => void
}) {
  const { kind, choice } = view
  const sport = !!view.standing && venueOf(view.standing.storey) === '14'
  const found = [...nearby]
  if (found.every(([, near]) => !near?.length)) {
    const off = found.every(([, near]) => !near)
    return (
      <SidebarSection>
        <InlineAlert title={off ? 'Not on a floor' : 'No walk from here'} tone="info">
          {off
            ? 'Choose a point in a corridor or a room.'
            : 'Directions do not reach this place. Choose a corridor or another room.'}
        </InlineAlert>
      </SidebarSection>
    )
  }
  return (
    <SidebarSection className="p-0">
      <ul aria-label="Closest from here" className="divide-y divide-border">
        {found.map(([target, near]) => {
          const Icon = icons[target]
          const shown = target === kind
          const best = near?.[0]
          if (!best)
            return (
              <li key={target} className="flex gap-2 px-3 py-3 text-sm text-muted-foreground">
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                No {walkKind(view.profile)} to {aTarget[target]}
              </li>
            )
          const picked = (shown && near[choice]) || best
          return (
            <li key={target}>
              <ResultRow
                leading={<Icon className="mt-0.5 size-4" aria-hidden="true" />}
                title={statTargets[target]}
                subtitle={
                  <>
                    {placeName(picked.place)} · {storeyName(picked.place.storey)}
                    {cautions(picked).map((note) => (
                      <span key={note} className="block text-warning">
                        {note}
                      </span>
                    ))}
                  </>
                }
                trailing={
                  <>
                    <span className="block">{metresText(picked.metres)}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{timeText(picked.seconds)}</span>
                  </>
                }
                selected={shown}
                onClick={() => view.choose(target)}
              />
              {shown && (
                <ResultRowDetail className="space-y-2">
                  <Others near={near} choice={choice} choose={(i) => view.choose(target, i)} />
                  <DirectionsButton onClick={onDirections} />
                </ResultRowDetail>
              )}
            </li>
          )
        })}
      </ul>
      {sport && <p className="border-t px-4 py-2 text-xs text-muted-foreground">{sportNote.washroom}</p>}
    </SidebarSection>
  )
}

/** The same kind of place: the closest others, beside the one on the map. */
function Others({ near, choice, choose }: { near: Nearest[]; choice: number; choose: (index: number) => void }) {
  if (near.length < 2) return null
  return (
    <div role="group" aria-label="Alternatives" className="-mx-1.5">
      {near.map(
        (option, i) =>
          i !== choice && (
            <button
              key={i}
              type="button"
              onClick={() => choose(i)}
              className="flex w-full items-baseline justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-selected-focus touch:min-h-10 touch:items-center"
            >
              <span className="min-w-0">
                <span className="block truncate">
                  {placeName(option.place)} · {storeyName(option.place.storey)}
                </span>
                {cautions(option).map((note) => (
                  <span key={note} className="block text-xs text-warning">
                    {note}
                  </span>
                ))}
              </span>
              <span className="shrink-0 tabular-nums">
                {metresText(option.metres)} · {timeText(option.seconds)}
              </span>
            </button>
          ),
      )}
    </div>
  )
}

function Longest({
  walk,
  onClose,
  onDirections,
}: {
  walk: FurthestPair
  onClose: () => void
  onDirections?: () => void
}) {
  return (
    <SidebarSection
      title="Furthest indoor walk"
      className="space-y-3"
      actions={
        <Button size="icon-xs" variant="ghost" aria-label="Close furthest walk" onClick={onClose}>
          <X />
        </Button>
      }
    >
      <WalkSummary walk={walk} />
      <DirectionsButton onClick={onDirections} />
    </SidebarSection>
  )
}
