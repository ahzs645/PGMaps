import { useMemo, useState } from 'react'
import { missionMinutes } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { clearedNow, hazardsOf, heldBy, outingOf } from './hazardGate'
import { ClearanceFields, HazardNotes } from './MissionHazards'
import { changeWords, crews, leads, tomorrow } from './missionForm'
import { clock, inHours, type TwinSite } from './model'
import { useTwin, type Mission } from './store'
import { jobOf, type JobId } from './windows'
import { GoingOut, WorkWindow } from './WorkWindow'

/** Moves a planned mission, gives it to others or rewords it. Where it goes and what it flies stay as they were. */
export function MissionEdit({
  mission,
  site,
  job: usual,
  onClose,
}: {
  mission: Mission
  site: TwinSite
  job: JobId
  onClose: () => void
}) {
  const { editMission, conditions } = useTwin()
  const [form, setForm] = useState({
    start: mission.start,
    crew: mission.crew,
    lead: mission.lead,
    objective: mission.objective,
    notes: mission.notes,
  })
  const [cleared, setCleared] = useState({ who: '', why: '', at: form.start })
  const satellite = mission.kind === 'satellite'
  const minutes = missionMinutes(mission.phases)
  const teams = [...new Set([mission.crew, ...crews[mission.kind]])]
  const kind = conditions.find(({ id }) => id === mission.condition)?.kind
  const job = form.crew === mission.crew ? usual : jobOf(mission.kind, form.crew, kind, mission.job)
  const hazards = useMemo(() => hazardsOf(site, outingOf(mission, form.start)), [site, mission, form.start])
  const held = heldBy(hazards, mission.clearance, form.start)
  // A name given for one start is not carried to the next.
  const words = cleared.at === form.start ? cleared : { who: '', why: '' }
  const clearance = clearedNow(held, words, form.start)
  const next: Mission = {
    ...mission,
    ...form,
    objective: form.objective.trim() || mission.objective,
    // The old word was for the old hour.
    clearance: clearance ?? (Math.abs(form.start - mission.start) <= 1 ? mission.clearance : undefined),
  }
  const changed = changeWords(site, mission, next) !== ''
  const starts = [
    { label: 'As it was', time: mission.start },
    { label: 'In 1 h', time: 1 },
    { label: 'Tomorrow 07:00', time: tomorrow(site) },
  ]
  const move = (start: number) => setForm({ ...form, start })
  return (
    <PanelDialog
      theme="dark"
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Change ${mission.id}`}
      subtitle={mission.title}
      size="lg"
      footer={
        <div className="tw-dialogfoot">
          <p>
            <b>
              {clock(site, form.start)} to {clock(site, form.start + minutes / 60, 'hour')}
            </b>
            {held.length > 0 && !clearance
              ? 'Held: a hazard stops it until somebody clears it by name.'
              : 'What changes is written to the shift log.'}
          </p>
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
          <Button
            disabled={!changed || (held.length > 0 && !clearance)}
            onClick={() => {
              editMission(mission, next)
              onClose()
            }}
          >
            Save changes
          </Button>
        </div>
      }
    >
      <div className="tw-form">
        {hazards.length > 0 && (
          <div className="tw-gate">
            <HazardNotes hazards={hazards} />
            {held.length > 0 && (
              <ClearanceFields
                held={held}
                value={words}
                onChange={(value) => setCleared({ ...value, at: form.start })}
              />
            )}
          </div>
        )}
        {satellite ? (
          <p className="tw-muted">A satellite passes when it passes, so this cannot be moved.</p>
        ) : (
          <div>
            <span className="tw-label">Start</span>
            <div className="tw-seg" role="group" aria-label="Start">
              {starts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={form.start === item.time}
                  onClick={() => move(item.time)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="tw-muted">
              {clock(site, form.start)}, {inHours(form.start)}
            </p>
            <GoingOut site={site} job={job} start={form.start} minutes={minutes} />
            <WorkWindow site={site} job={job} needed={minutes / 60} start={form.start} onPick={move} />
          </div>
        )}
        <div className="tw-fields">
          <label>
            {mission.kind === 'crew' ? 'Crew' : mission.kind === 'drone' ? 'Aircraft' : 'Satellite'}
            <StyledSelect
              aria-label="Crew or aircraft"
              value={form.crew}
              onValueChange={(crew) => setForm({ ...form, crew })}
            >
              {teams.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </StyledSelect>
          </label>
          <label>
            Lead
            <StyledSelect aria-label="Lead" value={form.lead} onValueChange={(lead) => setForm({ ...form, lead })}>
              {leads.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </StyledSelect>
          </label>
        </div>
        <label>
          Objective
          <textarea
            rows={3}
            value={form.objective}
            onChange={(event) => setForm({ ...form, objective: event.target.value })}
          />
        </label>
        <label>
          Notes
          <textarea
            rows={2}
            value={form.notes}
            placeholder="Optional"
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
          />
        </label>
        {mission.kind === 'drone' && (
          <p className="tw-muted">To fly another area, cancel this mission and plan a new one.</p>
        )}
      </div>
    </PanelDialog>
  )
}
