import type { TwinAction } from './model'

interface Facts {
  asset: string
  place: string
  /** What was read, with its number. */
  reading: string
  /** When the threshold is passed, in words. */
  when: string
  checks: string[]
}

const unreached = (when: string) => when.endsWith('outlook')

const teams = { ground: 'Ground crew', air: 'Drone crew', land: 'Land and legal', control: 'Control room' }

export function fireActions({ asset, place, reading, when, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'crew',
      kind: 'dispatch',
      title: 'Put a line crew on standby',
      detail: `Staged south of ${place}, clear of the smoke`,
      verb: 'Request crew',
      ask: 'Put a line crew on standby.',
      checks,
      draft: {
        title: 'Standby request',
        lines: [
          `For ${asset}, ${place}`,
          `${reading}; threshold ${when}`,
          'Two crews, one bucket truck, escape route south',
        ],
      },
      steps: ['Sent', 'Accepted', 'On the road', 'Staged', 'Standing by'],
      result: 'Crew staged. They report heavy smoke to the north and a clear road south.',
      team: teams.ground,
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Warn the system operator',
      detail: 'Smoke can flash a line over before flame reaches it',
      verb: 'Draft notice',
      ask: 'Draft the notice to the system operator.',
      checks: [...checks, `The other circuit on the same right-of-way is exposed to the same front`],
      draft: {
        title: 'Operating notice',
        lines: [
          `${asset}: high-risk distance of the front ${when}`,
          'Smoke or flame can take every circuit on this right-of-way out',
          'Asks for a plan with the line out of service',
        ],
      },
      steps: ['Drafted', 'Sent', 'Read', 'Done'],
      result: 'The operator has the notice and is planning for the line out of service.',
      team: teams.control,
    },
    {
      id: 'plan',
      kind: 'plan',
      title: 'Clear a break along the spans',
      detail: unreached(when)
        ? 'In case the front does more than the outlook has'
        : `Before the front arrives, ${when}`,
      verb: 'Plan the work',
      ask: 'Plan a firebreak along the exposed spans.',
      checks: [...checks, 'Slope and access from the terrain tiles'],
      draft: { title: 'Firebreak work plan', lines: ['30 m strip on the upwind side', 'One dozer, one crew, 5 h'] },
      steps: ['Planned', 'Approved', 'Crew out', 'Clearing', 'Done'],
      result: 'The strip is open. The crew has pulled back to the staging area.',
      team: teams.ground,
    },
  ]
}

export function riverActions({ asset, place, reading, when, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'patrol',
      kind: 'dispatch',
      title: 'Look at the bank before dark',
      detail: `${place}, from the air`,
      verb: 'Send a drone',
      ask: 'Send a drone to look at the bank.',
      checks,
      draft: {
        title: 'Drone survey request',
        lines: [`Both banks at ${place}`, `${reading}; threshold ${when}`, 'Photos and a surface model, 20 min'],
      },
      steps: ['Sent', 'Launched', 'On site', 'Returning', 'Done'],
      result: 'Photos are in. The bank is cut back and muddy water is against it.',
      team: teams.air,
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Prepare a precautionary shutdown',
      detail: 'What the operator did on Nov 14, 2021',
      verb: 'Draft notice',
      ask: 'Draft the shutdown notice.',
      checks: [...checks, 'Public record: Trans Mountain shut down as a precaution on Nov 14, 2021'],
      draft: {
        title: 'Shutdown notice',
        lines: [`${asset} at ${place}`, 'Reduce pressure, close the valves either side, tell the regulator'],
      },
      steps: ['Drafted', 'Control room', 'Regulator told', 'Done'],
      result: 'The control room has the notice and is bringing the pressure down.',
      team: teams.control,
    },
    {
      id: 'plan',
      kind: 'plan',
      title: 'Armour the bank',
      detail: unreached(when)
        ? 'In case the river does more than the outlook has'
        : `Rock before the threshold, ${when}`,
      verb: 'Plan the work',
      ask: 'Plan rock armour for the bank.',
      checks: [...checks, 'Bank line from the Freshwater Atlas, slope from the terrain tiles'],
      draft: {
        title: 'Bank armour work plan',
        lines: ['60 m of rock on the near bank', 'Two excavators, 900 t of rock'],
      },
      steps: ['Planned', 'Approved', 'Rock on the way', 'Placing', 'Done'],
      result: 'Rock is down along the bank. The bank held through the last reading.',
      team: teams.ground,
    },
  ]
}

export function slopeActions({ asset, place, reading, when, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'patrol',
      kind: 'dispatch',
      title: 'Walk the slope',
      detail: `Look for cracks above ${asset}`,
      verb: 'Request crew',
      ask: 'Send a crew to walk the slope.',
      checks,
      draft: {
        title: 'Inspection request',
        lines: [`${place}, above and below the pipe`, `${reading}; threshold ${when}`, 'Cracks, seeps, leaning trees'],
      },
      steps: ['Sent', 'On the road', 'On site', 'Reporting', 'Done'],
      result: 'No fresh cracks. Two new seeps at the toe, marked and photographed.',
      team: teams.ground,
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Close the access road below',
      detail: 'Until the soil drains',
      verb: 'Draft notice',
      ask: 'Draft the road closure.',
      checks,
      draft: {
        title: 'Access closure',
        lines: [`Right-of-way road at ${place}`, 'Closed until the factor of safety is back over 1.3'],
      },
      steps: ['Drafted', 'Sent', 'Posted', 'Done'],
      result: 'The road is closed and signed at both ends.',
      team: teams.land,
    },
    {
      id: 'plan',
      kind: 'plan',
      title: 'Drain the crest',
      detail: 'Keep water out of the slope',
      verb: 'Plan the work',
      ask: 'Plan a crest drain.',
      checks: [...checks, 'Cross-section from the terrain tiles'],
      draft: {
        title: 'Crest drain work plan',
        lines: ['Lined ditch along the crest, 70 m', 'One excavator, one crew, 6 h'],
      },
      steps: ['Planned', 'Approved', 'Crew out', 'Digging', 'Done'],
      result: 'The drain is running clear along the crest.',
      team: teams.ground,
    },
  ]
}

export function diggingActions({ asset, place, reading, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'site',
      kind: 'dispatch',
      title: 'Stop the work',
      detail: 'Ask for a site visit now',
      verb: 'Request visit',
      ask: 'Get someone on site to stop the work.',
      checks,
      draft: {
        title: 'Site visit request',
        lines: [
          `${place}, ${asset}`,
          `${reading}, no locate request on record`,
          'Stop work, mark the pipe, stay until it is marked',
        ],
      },
      steps: ['Sent', 'Accepted', 'On the road', 'On site', 'Done'],
      result: 'Work has stopped. The pipe is being located and marked with flags.',
      team: teams.ground,
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Draft the notice',
      detail: 'To the party doing the work',
      verb: 'Draft notice',
      ask: 'Draft the notice.',
      checks: [...checks, 'Canadian Energy Regulator Act: consent and a locate within 30 m of a pipeline'],
      draft: {
        title: 'Notice to stop work',
        lines: [
          'Six numbered clauses, and a separate land list for legal',
          'Names, registration number and reply date are blank for legal to fill',
        ],
      },
      steps: ['Drafted', 'With legal', 'Served', 'Done'],
      result: 'Legal has filled the blanks, approved the notice and served it.',
      team: teams.land,
    },
    {
      id: 'plan',
      kind: 'plan',
      title: 'Restore the ground',
      detail: 'Protect the cut before the next rain',
      verb: 'Plan the work',
      ask: 'Plan the work to restore the ground.',
      checks: [...checks, 'Slope and drainage from the terrain tiles'],
      draft: {
        title: 'Restoration work plan',
        lines: [
          'Once the pipe is located and the cut inspected: backfill, palisade and crest drain',
          'One excavator, one crew, one day',
        ],
      },
      steps: ['Planned', 'Approved', 'Crew out', 'Backfilling', 'Done'],
      result: 'The cut is backfilled and the drain is in.',
      team: teams.ground,
    },
  ]
}

export function vegetationActions({ asset, place, reading, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'patrol',
      kind: 'dispatch',
      title: 'Check the span on foot',
      detail: 'The scan has no tree labels',
      verb: 'Request patrol',
      ask: 'Send someone to check the span.',
      checks,
      draft: { title: 'Patrol request', lines: [`${asset}, ${place}`, reading, 'Species, height, lean and access'] },
      steps: ['Sent', 'On the road', 'On site', 'Done'],
      result: 'Confirmed: aspen and willow under the middle of the span.',
      team: teams.ground,
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Tell the landholder',
      detail: 'Access for trimming',
      verb: 'Draft notice',
      ask: 'Draft the access notice.',
      checks,
      draft: { title: 'Access notice', lines: ['Trimming within the right-of-way', 'One day, one crew'] },
      steps: ['Drafted', 'Sent', 'Agreed', 'Done'],
      result: 'Access agreed for the date in the notice.',
      team: teams.land,
    },
    {
      id: 'plan',
      kind: 'plan',
      title: 'Trim the span',
      detail: 'Take 4 m off the tallest trees',
      verb: 'Plan the work',
      ask: 'Plan the trimming.',
      checks: [...checks, 'Crowns from the July 2024 scan'],
      draft: {
        title: 'Trim work plan',
        lines: [
          'The tallest crowns under this span, before they grow into the envelope',
          'One bucket truck, one crew, 7 h',
        ],
      },
      steps: ['Planned', 'Approved', 'Crew out', 'Trimming', 'Done'],
      result: 'The span is trimmed and chipped.',
      team: teams.ground,
    },
  ]
}

/** Trees inside the clearance with a storm on the way. */
export function closeTreeActions({ asset, place, reading, when, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'plan',
      kind: 'plan',
      title: 'Cut the trees at the wire',
      detail: 'Work order, before the wind gets up',
      verb: 'Write the work order',
      ask: 'Write the work order for the trees at the wire.',
      checks: [...checks, 'Access and slope from the terrain tiles'],
      draft: {
        title: 'Vegetation work order',
        lines: [`${asset}, ${place}`, `${reading}; the least allowed is 3 m`, 'One bucket truck, one crew, 6 h'],
      },
      steps: ['Written', 'Approved', 'Crew out', 'Cutting', 'Done'],
      result: 'The trees are down and the wire is clear by more than 5 m.',
      team: teams.ground,
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Block automatic reclosing',
      detail: 'So a tree on the wire is not energised again',
      verb: 'Draft notice',
      ask: 'Draft the notice to block reclosing.',
      checks: [...checks, `Outlook: ${when}`],
      draft: {
        title: 'No reclosing until the span is clear',
        lines: [`${asset}, ${place}`, 'If the line trips it stays off until the span has been looked at'],
      },
      steps: ['Drafted', 'Sent', 'Read', 'Done'],
      result: 'Reclosing is blocked on this line until the work order is closed.',
      team: teams.control,
    },
    {
      id: 'watch',
      kind: 'watch',
      title: 'Keep a watch on the span',
      detail: 'Wind and clearance, every hour',
      verb: 'Set the watch',
      ask: 'Watch this span until the trees are down.',
      checks,
      draft: {
        title: 'Watch on the span',
        lines: ['Calls the desk if the clearance goes under 0.5 m or the line trips'],
      },
      steps: ['Set', 'Watching'],
      result: 'The watch is on. It ends when the work order closes.',
      team: teams.control,
    },
  ]
}

/** The word on the button that sends a draft on its way. */
export const sendWords = (action: TwinAction, kind: string) =>
  action.kind === 'dispatch'
    ? 'Send request'
    : action.kind === 'watch'
      ? 'Start watch'
      : action.kind === 'plan'
        ? 'Approve'
        : kind === 'digging'
          ? 'Send to legal'
          : 'Send'

export function ruptureActions({ asset, place, reading, checks }: Facts): TwinAction[] {
  return [
    {
      id: 'cordon',
      kind: 'dispatch',
      title: 'Hold the 2 km cordon',
      detail: 'About 125 people were moved out',
      verb: 'Request police',
      ask: 'Ask the police to hold the cordon.',
      checks,
      draft: {
        title: 'Cordon request',
        lines: [`${place}`, reading, 'Road blocks at 2 km, no aircraft below 1,000 m'],
      },
      steps: ['Sent', 'En route', 'On site', 'Done'],
      result: 'Road blocks are in place at 2 km and homes inside are empty.',
      team: 'Police',
    },
    {
      id: 'notice',
      kind: 'notice',
      title: 'Tell the gas distributor',
      detail: 'Supply south of the break is at risk',
      verb: 'Draft notice',
      ask: 'Draft the supply notice.',
      checks: [...checks, 'TSB: the distributor was told at 17:56, 32 min after the rupture'],
      draft: {
        title: 'Supply notice',
        lines: [`${asset} and the line beside it are shut in`, 'Asks for demand to be cut'],
      },
      steps: ['Drafted', 'Sent', 'Read', 'Done'],
      result: 'The distributor is asking customers to cut their use.',
      team: teams.control,
    },
    {
      id: 'plan',
      kind: 'plan',
      title: 'Expose the parallel line',
      detail: 'It has to be checked before it restarts',
      verb: 'Plan the work',
      ask: 'Plan the dig on the parallel line.',
      checks: [...checks, 'The second line runs in the same right-of-way'],
      draft: {
        title: 'Integrity dig work plan',
        lines: ['Hand-dig over 30 m of the parallel line', 'After the fire is out'],
      },
      steps: ['Planned', 'Approved', 'Crew out', 'Digging', 'Done'],
      result: 'The parallel line is open for inspection.',
      team: teams.ground,
    },
  ]
}
