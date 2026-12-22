import { useState } from 'react'
import { Plane, Satellite, Truck, type LucideIcon } from 'lucide-react'
import { missionDistance, missionMinutes, type MissionPhase } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { clock, inHours, type TwinSite, isDrill } from './model'
import { byRisk } from './Overview'
import { crewPhases, dronePhases, lineBearing, useTwin, type MissionKind } from './store'

const kinds: { id: MissionKind; title: string; text: string; icon: LucideIcon }[] = [
  { id: 'drone', title: 'Drone survey', text: 'Photos and a surface model within the hour', icon: Plane },
  { id: 'crew', title: 'Field crew', text: 'People on the ground who can act', icon: Truck },
  { id: 'satellite', title: 'Satellite capture', text: 'A wide look on the next pass', icon: Satellite },
]
const crews: Record<MissionKind, string[]> = {
  drone: ['Mapping drone, 2 people', 'Long-range drone, 3 people'],
  crew: ['Ground crew, 3 people', 'Line crew with bucket truck, 4 people'],
  satellite: ['VIIRS, 375 m', 'Sentinel-2, 10 m'],
}
const leads = ['Duty lead', 'Field lead', 'Geohazards lead']
const plans: Record<MissionKind, string[]> = {
  drone: ['Grid, 110 m apart', 'Grid, 60 m apart'],
  crew: ['From the south', 'From the north, if the road is shut'],
  satellite: ['Next pass over the site'],
}

/** Rain in an hour and wind above which a small survey drone stays down, set by hand. */
const flightLimits = { rain: 1, wind: 36 }
/** The worst rain and wind on the record while a mission is out. */
export function weatherDuring(site: TwinSite, start: number, minutes: number) {
  const [station] = site.stations
  const hours = Array.from({ length: Math.ceil(minutes / 60) + 1 }, (_, i) => start + i)
  const [rain, wind] = [station.rain, station.wind].map((series) =>
    Math.max(...hours.map((hour) => valueAt(series, hour))),
  )
  return { rain, wind, station: station.name, grounded: rain > flightLimits.rain || wind > flightLimits.wind }
}

export function MissionDialog() {
  const { dialog, setDialog, conditions, twin, site: here, live, schedule, go } = useTwin()
  const approved = dialog?.plan
  const [target, setTarget] = useState(
    () => dialog?.condition ?? here.conditions.map((item) => live(item, 0)).sort(byRisk)[0].condition.id,
  )
  const condition = conditions.find((item) => item.id === target)!
  const site = twin.sites.find((item) => item.id === condition.site)!
  const now = live(condition, 0)
  const suggested: MissionKind = ['digging', 'rupture', 'clearance'].includes(condition.kind)
    ? 'crew'
    : condition.kind === 'fire' && site.fire?.passes.length
      ? 'satellite'
      : 'drone'
  const [picked, setKind] = useState<MissionKind | null>(dialog?.mission ?? null)
  const kind = picked ?? suggested
  const [objective, setObjective] = useState<string | null>(null)
  const pass = site.fire?.passes.find((item) => item.time > 0.1)?.time ?? 26
  // Tomorrow at 07:00 on the site's own clock.
  const hourNow = Number(clock(site, 0, 'hour').slice(0, 2)) + Number(clock(site, 0, 'hour').slice(3)) / 60
  const starts =
    kind === 'satellite'
      ? [{ label: 'Next pass', time: pass }]
      : [
          ...(approved ? [{ label: 'As planned', time: approved.start }] : []),
          { label: 'Now', time: 0 },
          { label: 'In 1 h', time: 1 },
          { label: 'Tomorrow 07:00', time: 31 - hourNow },
          ...(now.crossing && now.crossing > 0.6 ? [{ label: 'Before it peaks', time: now.crossing / 2 }] : []),
        ]
  const [startIndex, setStart] = useState(0)
  const start = starts[Math.min(startIndex, starts.length - 1)]
  const [crew, setCrew] = useState(0)
  const [lead, setLead] = useState(leads[0])
  const [plan, setPlan] = useState(0)
  const [notes, setNotes] = useState('')
  const phases: MissionPhase[] =
    kind === 'drone'
      ? dronePhases(condition.point, lineBearing(site, condition), plan ? 60 : 110)
      : kind === 'crew'
        ? crewPhases(condition.point, (approved?.onSite ?? 90) + (plan ? 30 : 0), plan ? 25 : 205)
        : [
            { id: 'pass', label: 'Pass overhead', minutes: 4 },
            { id: 'down', label: 'Download and process', minutes: 50 },
          ]
  const minutes = missionMinutes(phases)
  const weather = weatherDuring(site, start.time, minutes)
  const teams = kind === 'crew' && approved ? [approved.crew, ...crews.crew] : crews[kind]
  const goal =
    objective ??
    (kind === 'satellite'
      ? `See the whole of ${condition.place} in one picture.`
      : kind === 'drone'
        ? `Photograph ${condition.place} and measure what has changed.`
        : `Check ${condition.name.toLowerCase()} at ${condition.place}: ${condition.readingOf}.`)
  const close = () => setDialog(null)
  return (
    <PanelDialog
      theme="dark"
      open
      onOpenChange={(open) => !open && close()}
      title="New mission"
      subtitle={`${site.region}, ${clock(site, 0, 'date')}`}
      size="lg"
      footer={
        <div className="tw-dialogfoot">
          <p>
            <b>
              {clock(site, start.time)} to {clock(site, start.time + minutes / 60, 'hour')}
            </b>
            The condition is acknowledged when the mission is created.
          </p>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              const id = schedule({
                kind,
                title: `${kinds.find((item) => item.id === kind)!.title}, ${condition.name.toLowerCase()}`,
                objective: goal,
                condition: condition.id,
                asset: condition.asset,
                site: site.id,
                lead,
                crew: teams[Math.min(crew, teams.length - 1)],
                notes,
                start: start.time,
                phases,
              })
              close()
              go({ page: 'missions', site: site.id, condition: null, asset: null, mission: id })
            }}
          >
            Schedule mission
          </Button>
        </div>
      }
    >
      <div className="tw-form">
        <label>
          Answers
          <StyledSelect
            aria-label="Answers"
            value={target}
            onValueChange={(value) => {
              setTarget(value)
              setObjective(null)
              setStart(0)
            }}
          >
            {conditions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}, {item.place}
              </option>
            ))}
          </StyledSelect>
        </label>
        <div className="tw-choices" role="radiogroup" aria-label="Kind of mission">
          {kinds.map(({ id, title, text, icon: Icon }) => (
            <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)}>
              <Icon size={17} />
              <b>{title}</b>
              <small>{text}</small>
              {id === suggested && <em>Suggested</em>}
            </button>
          ))}
        </div>
        <label>
          Objective
          <textarea rows={2} value={goal} onChange={(event) => setObjective(event.target.value)} />
        </label>
        <div>
          <span className="tw-label">Start</span>
          <div className="tw-seg" role="group" aria-label="Start">
            {starts.map((item, i) => (
              <button key={item.label} type="button" aria-pressed={item === start} onClick={() => setStart(i)}>
                {item.label}
              </button>
            ))}
          </div>
          <p className="tw-muted">
            {clock(site, start.time)}, {inHours(start.time)}
            {kind === 'satellite' && site.fire && crew === 0 && ' (a real VIIRS pass from the archive)'}
          </p>
          {isDrill(condition) && <p className="tw-warn">This condition is a drill. Do not send anyone for it.</p>}
          {kind !== 'satellite' && (
            <p className={weather.grounded && kind === 'drone' ? 'tw-warn' : 'tw-muted'}>
              While it is out: rain up to {weather.rain.toFixed(1)} mm/h, wind up to {weather.wind.toFixed(0)} km/h at{' '}
              {weather.station}.
              {weather.grounded && kind === 'drone' && ' That is past what a small survey drone should fly in.'}
            </p>
          )}
        </div>
        <div className="tw-fields">
          <label>
            {kind === 'crew' ? 'Crew' : kind === 'drone' ? 'Aircraft' : 'Satellite'}
            <StyledSelect
              aria-label="Crew or aircraft"
              value={String(crew)}
              onValueChange={(value) => setCrew(Number(value))}
            >
              {teams.map((name, i) => (
                <option key={name} value={String(i)}>
                  {name}
                </option>
              ))}
            </StyledSelect>
          </label>
          <label>
            Lead
            <StyledSelect aria-label="Lead" value={lead} onValueChange={setLead}>
              {leads.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </StyledSelect>
          </label>
          <label>
            {kind === 'crew' ? 'Access' : 'Plan'}
            <StyledSelect
              aria-label="Plan or access"
              value={String(Math.min(plan, plans[kind].length - 1))}
              onValueChange={(value) => setPlan(Number(value))}
            >
              {plans[kind].map((name, i) => (
                <option key={name} value={String(i)}>
                  {name}
                </option>
              ))}
            </StyledSelect>
          </label>
          <div>
            <span className="tw-label">Duration</span>
            <p>
              {Math.round(minutes)} min
              {missionDistance(phases) > 0 && `, ${(missionDistance(phases) / 1000).toFixed(1)} km`}
            </p>
          </div>
        </div>
        <label>
          Notes
          <textarea rows={2} value={notes} placeholder="Optional" onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>
    </PanelDialog>
  )
}
