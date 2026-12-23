import { useMemo, useState } from 'react'
import { missionMinutes } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { Button } from '@/components/ui/button'
import { clearedNow, hazardsOf, heldBy, outingOf, type Hazard } from './hazardGate'
import { MissionEdit } from './MissionEdit'
import { ClearanceFields, HazardNotes } from './MissionHazards'
import { ending } from './missionForm'
import { clock, type TwinSite } from './model'
import { missionOver, missionRunning, useTwin, type Mission } from './store'
import { shutBy, type JobId } from './windows'

/** Hazards of a mission at the hour it is planned for, and who cleared it past them. */
export function MissionSafety({ mission, site }: { mission: Mission; site: TwinSite }) {
  const hazards = useMemo(() => hazardsOf(site, outingOf(mission)), [site, mission])
  const over = missionOver(mission)
  const held = heldBy(hazards, mission.clearance, mission.start)
  const by = [...new Set(held.map((item: Hazard) => item.by))]
  return (
    <>
      {!over && hazards.length > 0 && <HazardNotes hazards={hazards} />}
      {mission.clearance && (
        <p className="tw-ok">
          Cleared by {mission.clearance.who}: {ending(mission.clearance.why)}
        </p>
      )}
      {!over && !missionRunning(mission) && held.length > 0 && (
        <p className="tw-warn">Not cleared yet. It cannot go until it is cleared by {by.join(', and by ')}.</p>
      )}
    </>
  )
}
export const needsClearance = (mission: Mission, site: TwinSite) =>
  mission.elapsed === null &&
  !mission.stopped &&
  heldBy(hazardsOf(site, outingOf(mission)), mission.clearance, mission.start).length > 0

/** What can be done with a mission that has not left: start it now, change it, or call it off with a reason. */
export function PlannedActions({ mission, site, job }: { mission: Mission; site: TwinSite; job: JobId }) {
  const { startMission, stopMission } = useTwin()
  const [open, setOpen] = useState<'start' | 'cancel' | 'edit' | null>(null)
  const [cleared, setCleared] = useState({ who: mission.clearance?.who ?? '', why: '' })
  const [why, setWhy] = useState('')
  const satellite = mission.kind === 'satellite'
  const hazards = useMemo(() => hazardsOf(site, outingOf(mission, 0)), [site, mission])
  const held = satellite ? [] : heldBy(hazards, mission.clearance, 0)
  const clearance = clearedNow(held, cleared, 0)
  const shut = satellite ? [] : shutBy(site, job, 0, missionMinutes(mission.phases))
  const close = () => setOpen(null)
  if (open === 'start')
    return (
      <form
        className="tw-form tw-plannedform"
        onSubmit={(event) => {
          event.preventDefault()
          if (clearance) startMission(mission, clearance)
        }}
      >
        <b>Start it now, {clock(site, 0)}</b>
        <HazardNotes hazards={hazards.filter((item) => item.stop)} />
        {mission.clearance && (
          <p className="tw-muted">
            {mission.clearance.who} cleared it for {clock(site, mission.clearance.start)}. Leaving now needs a new word.
          </p>
        )}
        <ClearanceFields held={held} value={cleared} onChange={setCleared} />
        <div className="tw-foot">
          <Button size="sm" type="submit" disabled={!clearance}>
            Start as cleared
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={close}>
            Back
          </Button>
        </div>
      </form>
    )
  if (open === 'cancel')
    return (
      <form
        className="tw-form tw-plannedform"
        onSubmit={(event) => {
          event.preventDefault()
          if (why.trim()) stopMission(mission, why.trim())
        }}
      >
        <label>
          Why is it cancelled?
          <textarea
            autoFocus
            rows={2}
            maxLength={240}
            value={why}
            placeholder="It goes in the shift log"
            onChange={(event) => setWhy(event.target.value)}
          />
        </label>
        <div className="tw-foot">
          <Button size="sm" type="submit" disabled={!why.trim()}>
            Cancel the mission
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={close}>
            Keep it
          </Button>
        </div>
      </form>
    )
  return (
    <>
      {shut.length > 0 && (
        <p className="tw-warn">Started now, it would be out past its limits: {shut.join(' and ')}.</p>
      )}
      <Button size="sm" onClick={() => (held.length ? setOpen('start') : startMission(mission))}>
        {satellite ? 'Skip to the pass' : shut.length && !held.length ? 'Start now anyway' : 'Start now'}
      </Button>
      <Button size="sm" variant="outline" onClick={() => setOpen('edit')}>
        Change
      </Button>
      <Button size="sm" variant="outline" onClick={() => setOpen('cancel')}>
        Cancel mission
      </Button>
      {open === 'edit' && <MissionEdit mission={mission} site={site} job={job} onClose={close} />}
    </>
  )
}
