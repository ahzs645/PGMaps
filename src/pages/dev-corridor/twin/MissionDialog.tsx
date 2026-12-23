import { useMemo, useState } from 'react'
import { Plane, Satellite, Truck, type LucideIcon } from 'lucide-react'
import { missionDistance, missionMinutes, type MissionPhase } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { clearedNow, heldBy, hazardsOf, outingOf, suggestKind, type Clearance } from './hazardGate'
import { ClearanceFields, HazardNotes } from './MissionHazards'
import { crews, leads, lookFor, tomorrow } from './missionForm'
import { midSentence, clock, inHours, isDrill } from './model'
import { byRisk } from './Overview'
import { crewPhases, useTwin, type MissionKind } from './store'
import { draftSurvey, kits, kitsFor, planSurvey, splitPlan, type SurveyDraft } from './survey'
import { SurveyPlanner } from './SurveyPlanner'
import { jobFor, jobOf, shutBy } from './windows'
import { GoingOut, WorkWindow } from './WorkWindow'

const kinds: { id: MissionKind; title: string; text: string; icon: LucideIcon }[] = [
  { id: 'drone', title: 'Drone survey', text: 'You pick the area; the route is worked out', icon: Plane },
  { id: 'crew', title: 'Field crew', text: 'People on the ground who can act', icon: Truck },
  { id: 'satellite', title: 'Satellite capture', text: 'A wide look on the next pass', icon: Satellite },
]
const plans: Record<Exclude<MissionKind, 'drone'>, string[]> = {
  crew: ['From the south', 'From the north, if the road is shut'],
  satellite: ['Next pass over the site'],
}

export function MissionDialog() {
  const { dialog, setDialog, conditions, twin, site: here, live, schedule, go } = useTwin()
  // A visit to a place, with no condition behind it.
  const [drawing, setDrawing] = useState(false)
  const [place, setPlace] = useState(dialog?.place ?? null)
  const [target, setTarget] = useState(
    () => dialog?.condition ?? here.conditions.map((item) => live(item, 0)).sort(byRisk)[0].condition.id,
  )
  const condition = conditions.find((item) => item.id === target)!
  const site = twin.sites.find((item) => item.id === condition.site)!
  const now = live(condition, 0)
  const asset = place?.asset ?? condition.asset
  const point = place?.point ?? condition.point
  const planned = !place && target === dialog?.condition ? dialog.plan : undefined
  const tags = twin.assets.find((item) => item.id === asset)?.tags
  const options = kitsFor(site, place ? { kind: 'rain', asset } : condition, tags)
  const [drawn, setDraft] = useState<{ key: string; draft: SurveyDraft } | null>(null)
  const surveyKey = place?.name ?? condition.id
  const draft = useMemo(
    () => (drawn?.key === surveyKey ? drawn.draft : draftSurvey(site, asset, point, options[0])),
    // The options follow from the same place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawn, surveyKey, site, asset, point],
  )
  const pass = site.fire?.passes.find((item) => item.time > 0.1)?.time ?? 26
  // What would be stopped if it left at the first time offered, so that it is not what is suggested.
  const first = planned?.start ?? dialog?.start ?? 0
  const stopped = useMemo(() => {
    const answers = place ? null : target
    const out = { start: first, condition: answers }
    const drone = { ...out, kind: 'drone' as const, minutes: 60, points: [...draft.area, draft.launch] }
    const crew = { ...out, kind: 'crew' as const, minutes: missionMinutes(crewPhases(point)), points: [point] }
    const stops = (outing: Parameters<typeof hazardsOf>[1]) => hazardsOf(site, outing).some((item) => item.stop)
    return { drone: stops({ ...drone, height: draft.height }), crew: stops(crew), satellite: false }
  }, [site, place, target, first, draft, point])
  const suggested: MissionKind = place
    ? 'crew'
    : suggestKind(
        condition,
        // A pass that comes after the fire is at the line answers nothing.
        !!site.fire?.passes.length && (now.crossing === null || pass < now.crossing),
        (kind) => stopped[kind],
      )
  const [picked, setKind] = useState<MissionKind | null>(dialog?.mission ?? null)
  const kind = picked ?? suggested
  const approved = kind === 'crew' ? planned : undefined
  const [objective, setObjective] = useState<string | null>(null)
  const starts =
    kind === 'satellite'
      ? [{ label: 'Next pass', time: pass }]
      : [
          ...(approved ? [{ label: 'As planned', time: approved.start }] : []),
          ...(dialog?.start !== undefined ? [{ label: 'As picked', time: dialog.start }] : []),
          { label: 'Now', time: 0 },
          { label: 'In 1 h', time: 1 },
          { label: 'Tomorrow 07:00', time: tomorrow(site) },
          ...(now.crossing && now.crossing > 0.6 ? [{ label: 'Before it peaks', time: now.crossing / 2 }] : []),
        ]
  const [startIndex, setStart] = useState(0)
  const [gap, setGap] = useState<number | null>(null)
  const start =
    gap === null || kind === 'satellite'
      ? starts[Math.min(startIndex, starts.length - 1)]
      : { label: 'In a gap', time: gap }
  const [crew, setCrew] = useState<number | null>(null)
  const [lead, setLead] = useState(leads[0])
  const [plan, setPlan] = useState(0)
  const [notes, setNotes] = useState('')
  const survey = useMemo(() => (kind === 'drone' ? planSurvey(site, asset, draft) : null), [kind, site, asset, draft])
  const phases: MissionPhase[] =
    kind === 'drone'
      ? (survey?.phases ?? [])
      : kind === 'crew'
        ? crewPhases(approved?.point ?? point, (approved?.onSite ?? 90) + (plan ? 30 : 0), plan ? 25 : 205)
        : [
            { id: 'pass', label: 'Pass overhead', minutes: 4 },
            { id: 'down', label: 'Download and process', minutes: 50 },
          ]
  const minutes = missionMinutes(phases)
  const teams = kind === 'crew' && approved ? [approved.crew, ...crews.crew] : crews[kind]
  // Work at the wire is done from a bucket truck unless somebody picks another crew.
  const usual = kind === 'crew' && !approved && !place && jobFor(condition.kind) === 'bucket' ? 1 : 0
  const team = teams[Math.min(crew ?? usual, teams.length - 1)]
  const job = jobOf(kind, team, place ? undefined : condition.kind, approved?.job)
  const shut = kind === 'satellite' ? [] : shutBy(site, job, start.time, minutes)
  const where = place?.name ?? condition.place
  const goal =
    objective ??
    (kind === 'satellite'
      ? `See the whole of ${where} in one picture.`
      : kind === 'drone'
        ? `${kits[draft.kit].gives} of ${where}, to see: ${kits[draft.kit].shows.toLowerCase()}.`
        : place || approved
          ? (place ?? approved)!.objective
          : `${lookFor[condition.kind] ?? `Check ${midSentence(condition.name)}`}, at ${condition.place}.`)
  const hazards = useMemo(
    () =>
      hazardsOf(
        site,
        outingOf({ kind, phases, condition: place ? null : target, start: start.time, survey: survey ?? undefined }),
      ),
    // The phases are worked out from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site, kind, place, target, start.time, survey, plan, approved],
  )
  const held = heldBy(hazards, undefined, start.time)
  // A name given for one hazard and one start is not carried to the next.
  const heldKey = `${held.map(({ id }) => id).join()} ${start.time}`
  const [typed, setTyped] = useState<{ key: string } & Pick<Clearance, 'who' | 'why'>>({ key: '', who: '', why: '' })
  const cleared = typed.key === heldKey ? typed : { who: '', why: '' }
  const clearance = clearedNow(held, cleared, start.time)
  const close = () => setDialog(null)
  const late =
    !place && now.level !== 'high' && now.crossing !== null && start.time + minutes / 60 > now.crossing
      ? now.crossing
      : null
  return (
    <PanelDialog
      theme="dark"
      open
      onOpenChange={(open) => !open && close()}
      title="New mission"
      subtitle={`${site.region}, ${clock(site, 0, 'date')}`}
      size="xl"
      footer={
        <div className="tw-dialogfoot">
          <p>
            <b>
              {clock(site, start.time)} to {clock(site, start.time + minutes / 60, 'hour')}
            </b>
            {held.length > 0 && !clearance
              ? 'Held: a hazard stops it until somebody clears it by name.'
              : place
                ? 'A visit to a place. It answers no condition.'
                : late !== null
                  ? `${condition.name} reaches high risk ${inHours(late)}, before this mission is over.`
                  : 'The condition is acknowledged when the mission is created.'}
          </p>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            // An area being drawn is not the one that would be flown yet.
            disabled={!phases.length || drawing || (held.length > 0 && !clearance)}
            onClick={() => {
              const id = schedule({
                kind,
                title:
                  approved?.title ??
                  `${kind === 'drone' ? kits[draft.kit].name : kinds.find((item) => item.id === kind)!.title}, ${
                    place?.name ?? midSentence(condition.name)
                  }`,
                objective: goal,
                condition: place ? null : condition.id,
                ...(place && { place: { name: place.name, point: place.point, pipe: place.pipe } }),
                ...(survey && { survey: splitPlan(survey).survey }),
                asset,
                site: site.id,
                lead,
                crew: team,
                notes,
                start: start.time,
                phases,
                ...(approved && { job: approved.job }),
                ...(clearance && { clearance }),
              })
              close()
              go({ page: 'missions', site: site.id, condition: null, asset: null, mission: id })
            }}
          >
            {held.length ? 'Schedule as cleared' : shut.length ? 'Schedule anyway' : 'Schedule mission'}
          </Button>
        </div>
      }
    >
      <div className="tw-form">
        <label>
          Answers
          <StyledSelect
            aria-label="Answers"
            value={place ? 'place' : target}
            onValueChange={(value) => {
              if (value === 'place') return
              setPlace(null)
              setGap(null)
              setTarget(value)
              setObjective(null)
              setStart(0)
            }}
          >
            {place && <option value="place">A visit to {place.name}</option>}
            {conditions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}, {item.place}
              </option>
            ))}
          </StyledSelect>
        </label>
        <div className="tw-choices" role="radiogroup" aria-label="Kind of mission">
          {kinds.map(({ id, title, text, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={kind === id}
              onClick={() => {
                setKind(id)
                setCrew(null)
              }}
            >
              <Icon size={17} />
              <b>{title}</b>
              <small>{text}</small>
              {stopped[id] ? <em data-stop>Held</em> : id === suggested && <em>Suggested</em>}
            </button>
          ))}
        </div>
        {hazards.length > 0 && (
          <div className="tw-gate">
            <HazardNotes hazards={hazards} />
            {held.length > 0 && (
              <ClearanceFields held={held} value={cleared} onChange={(value) => setTyped({ ...value, key: heldKey })} />
            )}
          </div>
        )}
        <label>
          Objective
          <textarea rows={2} value={goal} onChange={(event) => setObjective(event.target.value)} />
        </label>
        {kind === 'drone' && survey && (
          <SurveyPlanner
            key={surveyKey}
            site={site}
            asset={asset}
            target={point}
            options={options}
            draft={draft}
            plan={survey}
            onDrawing={setDrawing}
            onChange={(next) => setDraft({ key: surveyKey, draft: next })}
          />
        )}
        <div>
          <span className="tw-label">Start</span>
          <div className="tw-seg" role="group" aria-label="Start">
            {starts.map((item, i) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={item.label === start.label}
                onClick={() => {
                  setStart(i)
                  setGap(null)
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="tw-muted">
            {clock(site, start.time)}, {inHours(start.time)}
            {kind === 'satellite' &&
              !crew &&
              (site.fire?.passes.length ? ' (a real VIIRS pass from the archive)' : ' (an assumed hour)')}
          </p>
          {!place && isDrill(condition) && (
            <p className="tw-warn">This condition is a drill. Do not send anyone for it.</p>
          )}
          {kind !== 'satellite' && (
            <>
              <GoingOut site={site} job={job} start={start.time} minutes={minutes} />
              <WorkWindow site={site} job={job} needed={minutes / 60} start={start.time} onPick={setGap} />
            </>
          )}
        </div>
        <div className="tw-fields">
          <label>
            {kind === 'crew' ? 'Crew' : kind === 'drone' ? 'Aircraft' : 'Satellite'}
            <StyledSelect
              aria-label="Crew or aircraft"
              value={String(teams.indexOf(team))}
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
          {kind !== 'drone' && (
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
          )}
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
