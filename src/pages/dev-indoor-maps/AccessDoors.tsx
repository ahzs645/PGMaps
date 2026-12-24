import { useMemo, useState } from 'react'
import { Check, Copy, ListChecks, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { doorSummary, ruleAt, setTimes, timesOf, type DoorTimes } from './accessDraft'
import { BackTo, Checked, Dates, problemOf, today, Words, type AccessStep } from './AccessFields'
import { linkSpots, type DoorSpot } from './doorPlaces'
import { plural } from './EditorChanges'
import { HoursFields } from './HoursFields'
import { storeyName } from './mapFloors'
import { useMinute } from './useMinute'

/** More than this many rows are searched for, not scrolled through. */
const MOST = 80
const uses = {
  open: 'Open to everyone',
  hours: 'Open at set times',
  locked: 'Always locked',
  fob: 'Fob only',
  emergency: 'Emergency exit only',
}
type Use = keyof typeof uses
const useOf = ({ hours, access }: DoorTimes): Use => (hours ? 'hours' : (access ?? 'open'))

/** The door to give times to, or several of them, and those times. */
export function AccessDoors(step: AccessStep) {
  const { rules, places, tool, choose } = step
  const { chosen, picks } = tool
  const [setting, setSetting] = useState(false)
  const [like, setLike] = useState<{ name: string; times: DoorTimes }>()
  const spots = useMemo(
    () => new Map([...linkSpots(rules.links), ...(places?.spots.values() ?? [])].map((s) => [s.key, s])),
    [places, rules.links],
  )
  if (!places) return <ListState loading loadingLabel="Finding the doors…" />
  const back = () => {
    setSetting(false)
    setLike(undefined)
    choose({ chosen: undefined, picks: undefined })
  }
  if (picks && setting) {
    const several = picks.flatMap((key) => spots.get(key) ?? [])
    return (
      <>
        <BackTo label="Choose other doors" onClick={() => setSetting(false)} />
        <Times {...step} key={picks.join()} spots={several} title={plural(several.length, 'door')} onDone={back} />
      </>
    )
  }
  const spot = chosen && !picks ? spots.get(chosen) : undefined
  if (spot)
    return (
      <>
        <BackTo label="All doors" onClick={back} />
        <Times
          {...step}
          key={spot.key}
          spots={[spot]}
          title={spot.label}
          onCopy={(times) => {
            setLike({ name: spot.name, times })
            choose({ chosen: undefined, picks: [] })
          }}
        />
      </>
    )
  return (
    <Doors
      {...step}
      spots={spots}
      like={like}
      onCancel={back}
      onSet={() => {
        if (!like) return setSetting(true)
        const several = picks!.flatMap((key) => spots.get(key) ?? [])
        step.act((all) => setTimes(all, several, like.times))
        back()
      }}
    />
  )
}

function Doors({
  rules,
  tool: { picks },
  spots,
  like,
  choose,
  onMap,
  onSet,
  onCancel,
}: AccessStep & {
  spots: ReadonlyMap<string, DoorSpot>
  /** Times being copied to the doors that are picked. */
  like?: { name: string }
  onSet: () => void
  onCancel: () => void
}) {
  const now = useMinute(true)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'timed'>('all')
  const asked = query.trim().toLowerCase()
  const all = useMemo(() => {
    const rank = { link: 1, entrance: 1, inside: 2, room: 3 }
    const timed = (spot: DoorSpot) => (ruleAt(rules, spot.place) ? 0 : rank[spot.kind])
    return [...spots.values()].sort((a, b) => timed(a) - timed(b) || a.label.localeCompare(b.label))
  }, [spots, rules])
  const found = all.filter(
    (spot) =>
      (filter === 'all' || ruleAt(rules, spot.place)) &&
      // There are hundreds of rooms, so theirs wait to be asked for.
      (asked ? spot.label.toLowerCase().includes(asked) : spot.kind !== 'room' || !!ruleAt(rules, spot.place)),
  )
  return (
    <SidebarSection className="space-y-3">
      {picks ? (
        <div className="space-y-2">
          <p role="status" className="text-sm">
            {like ? `Choose the doors to get the times of ${like.name}.` : 'Choose doors here or on the map.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!picks.length} onClick={onSet}>
              <Check /> {like ? 'Copy to ' : 'Set times for '}
              {plural(picks.length, 'door')}
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>
              <X /> Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => choose({ chosen: undefined, picks: [] })}>
          <ListChecks /> Several doors at once
        </Button>
      )}
      <SearchInput
        icon
        aria-label="Find a door"
        placeholder="Door or room number"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      <SegmentedControl
        size="sm"
        label="Show"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'timed', label: 'With times · ' + rules.doors.length },
        ]}
      />
      <div className="-mx-3">
        {found.slice(0, MOST).map((spot) => {
          const picked = picks?.includes(spot.key)
          return (
            <ResultRow
              key={spot.key}
              title={spot.label}
              subtitle={storeyName(spot.floor) + ' · ' + doorSummary(ruleAt(rules, spot.place), now)}
              aria-pressed={picks ? picked : undefined}
              trailing={picked ? <Check className="size-4" aria-hidden="true" /> : undefined}
              onClick={() => {
                if (!picks) return choose({ chosen: spot.key, show: true })
                choose({ picks: picked ? picks.filter((key) => key !== spot.key) : [...picks, spot.key] })
              }}
            />
          )
        })}
      </div>
      {!found.length && (
        <p role="status" className="text-xs text-muted-foreground">
          {asked ? 'No door matches.' : 'No door has times yet.'}
        </p>
      )}
      {found.length > MOST && (
        <p className="text-xs text-muted-foreground">And {found.length - MOST} more. Search for a number.</p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Tap a door on the map, or a room for its own door. A door that is shut is red there, and one with times has a
        clock. The Sport Centre and the forestry lab have no doors to choose yet.
      </p>
      <Button size="sm" variant="outline" className="md:hidden" onClick={onMap}>
        Choose on the map
      </Button>
    </SidebarSection>
  )
}

/** The times of one door, or the same ones for several. Every change is in effect at once. */
function Times({
  rules,
  changed,
  act,
  spots,
  title,
  onCopy,
  onDone,
  ...step
}: AccessStep & {
  spots: DoorSpot[]
  title: string
  onCopy?: (times: DoorTimes) => void
  onDone?: () => void
}) {
  const now = useMinute(true)
  const rule = ruleAt(rules, spots[0].place)
  const times = timesOf(rule)
  const error = problemOf(step, rule)
  const { hours, access, closed } = times
  const use = useOf(times)
  const set = (next: DoorTimes, typed?: string) =>
    act((all) => setTimes(all, spots, next), typed && 'door ' + spots.map((s) => s.key).join() + ' ' + typed)
  const setUse = (next: Use) => {
    const rest = { closed: times.closed, note: times.note, source: times.source, checked: times.checked }
    if (next === 'open') return set(rest)
    if (next === 'hours')
      return set({ ...rest, hours: hours ?? { week: {} }, access: access === 'fob' ? 'fob' : undefined })
    set({ ...rest, access: next })
  }
  return (
    <SidebarSection title={title} className="space-y-3">
      <p role="status" className="text-sm font-medium">
        {doorSummary(rule, now)}
      </p>
      {spots.length > 1 ? (
        <p className="text-xs leading-5 text-muted-foreground">{spots.map((s) => s.label).join(', ')}</p>
      ) : (
        <p className="text-xs text-muted-foreground">{storeyName(spots[0].floor)}</p>
      )}
      <SelectField
        label="Who can go through"
        value={use}
        error={error && use !== 'hours' ? error : undefined}
        onChange={(e) => setUse(e.target.value as Use)}
      >
        {Object.entries(uses).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      {hours && (
        <>
          <SelectField
            label="Outside those times"
            value={access === 'fob' ? 'fob' : 'locked'}
            onChange={(e) => set({ ...times, access: e.target.value === 'fob' ? 'fob' : undefined })}
          >
            <option value="locked">Locked</option>
            <option value="fob">Opens with a fob</option>
          </SelectField>
          <HoursFields
            value={hours}
            error={error}
            onChange={(next, typed) => (next ? set({ ...times, hours: next }, typed) : setUse('open'))}
          />
        </>
      )}
      <CheckboxField
        label="Closed for a while"
        description="Directions do not use it at all until then. Its times come back afterwards."
        checked={!!closed}
        onCheckedChange={(on) => set({ ...times, closed: on ? { from: today() } : undefined })}
      />
      {closed && (
        <div className="space-y-3 rounded-lg border p-3">
          <Words
            label="Reason visitors see"
            placeholder="Such as Painting"
            value={closed.reason}
            onChange={(reason) => set({ ...times, closed: { ...closed, reason } }, 'reason')}
          />
          <Dates
            from={closed.from}
            to={closed.to}
            onChange={(dates, typed) => set({ ...times, closed: { ...closed, ...dates } }, 'closed ' + typed)}
          />
        </div>
      )}
      {rule && (
        <>
          <Words
            label="Note"
            placeholder="Anything else people should know"
            value={times.note}
            onChange={(note) => set({ ...times, note }, 'note')}
          />
          {/* The hours say where they are from themselves. */}
          {!hours && (
            <Checked
              source={times.source}
              checked={times.checked}
              onChange={(next, typed) => set({ ...times, ...next }, typed)}
            />
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {rule && onCopy && !error && (
          <Button size="sm" variant="outline" onClick={() => onCopy(times)}>
            <Copy /> Copy to other doors
          </Button>
        )}
        {onDone && (
          <Button size="sm" onClick={onDone}>
            <Check /> Done
          </Button>
        )}
      </div>
      {rule && changed.has('doors ' + rule.id) && (
        <p className="text-xs text-muted-foreground">Changed. The Changes list can put it back.</p>
      )}
    </SidebarSection>
  )
}
