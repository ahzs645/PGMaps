/** What the forms for a new and a planned mission share, and what a change to one writes in the shift log. */
import type { Clearance } from './hazardGate'
import { clock, type ConditionKind, type TwinSite } from './model'
import type { Mission, MissionKind } from './store'

export const crews: Record<MissionKind, string[]> = {
  drone: ['Mapping drone, 2 people', 'Long-range drone, 3 people'],
  crew: ['Ground crew, 3 people', 'Line crew with bucket truck, 4 people'],
  satellite: ['VIIRS, 375 m', 'Sentinel-2, 10 m'],
}
export const leads = ['Duty lead', 'Field lead', 'Geohazards lead']

/** What a crew looks for, in words a person on foot can use. */
export const lookFor: Partial<Record<ConditionKind, string>> = {
  slope: 'Look for new cracks, bulges, seeps and leaning trees above the pipe. Stay off the bench below it',
  erosion: 'Measure from the bank to the pipe marker, and look for undercutting and slumped blocks',
  digging: 'Stop the work, find who is in charge, and mark the pipe',
  clearance: 'Measure the gap from the wire to the nearest branch, and mark the trees to cut',
  river: 'Read the water level, and look for debris against the crossing',
  rain: 'Check ditches, culverts and slopes along the line',
  wind: 'Look for leaning trees and moved conductors along the span',
  fuel: 'Look at what would burn under the line, and clear round the structures',
  fire: 'Go only with the fire service. Clear round the structures and report what you see',
  rupture:
    'Go only with the gas company\u2019s emergency crew. Check that the valves on both sides are shut, and report what you see',
}

/** Hours from now to 07:00 tomorrow on the site's own clock. */
export function tomorrow(site: TwinSite): number {
  const [hour, minute] = clock(site, 0, 'hour').split(':').map(Number)
  return 31 - (hour % 24) - minute / 60
}

/** A sentence typed by a person, with one full stop. */
export const ending = (words: string) => `${words.trim().replace(/[.\s]+$/, '')}.`
export const clearedWords = (clearance?: Clearance) =>
  clearance ? ` Cleared by ${clearance.who}: ${ending(clearance.why)}` : ''

/** What changed in a planned mission, for the log; empty when nothing did. */
export function changeWords(site: TwinSite, before: Mission, after: Mission): string {
  const parts = [
    before.start !== after.start && `moved from ${clock(site, before.start)} to ${clock(site, after.start)}`,
    before.crew !== after.crew && `given to ${after.crew} instead of ${before.crew}`,
    before.lead !== after.lead && `lead now ${after.lead}, was ${before.lead}`,
    before.objective !== after.objective && `objective now "${after.objective.trim()}"`,
    before.notes !== after.notes && (after.notes.trim() ? `notes now "${after.notes.trim()}"` : 'notes taken out'),
  ].filter(Boolean)
  const cleared = after.clearance !== before.clearance ? clearedWords(after.clearance) : ''
  return parts.length || cleared
    ? `Changed ${before.id}, ${before.title}${parts.length ? `: ${ending(parts.join('; '))}` : '.'}${cleared}`
    : ''
}
