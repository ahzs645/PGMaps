/**
 * What stands outdoors for the marks that are always shown in 3D: flagpoles, fire hydrants, mailboxes and Help Line
 * phones. Every
 * view of the campus takes them from here, so that one kind is never in one view only.
 */
import type { CampusMark } from './campusMarks'
import { isPole, poleThing } from './flagPieces'
import { hydrantThing, isHydrant } from './hydrantPieces'
import { isMailbox, mailboxThing } from './mailboxPieces'
import { isPhone, phoneThing } from './phonePieces'
import type { StandingThing } from './standing'

export const markThings = (marks: readonly CampusMark[], look: 'simple' | 'real'): StandingThing[] =>
  marks.flatMap((mark) => {
    if (isPole(mark)) return [poleThing(mark)]
    if (isHydrant(mark)) return [hydrantThing(mark)]
    if (isMailbox(mark)) return [mailboxThing(mark)]
    return isPhone(mark) ? [phoneThing(mark, look)] : []
  })

/** Those that were there in a year, as nobody kept their dates. The rest is as old as the oldest ground beside it. */
export const marksOfYear = (
  marks: readonly CampusMark[],
  year: number,
  { groundSince, ownGroundSince }: Record<'groundSince' | 'ownGroundSince', (at: [number, number]) => number>,
) => marks.filter((mark) => (isPhone(mark) ? ownGroundSince : groundSince)(mark.at) <= year)
