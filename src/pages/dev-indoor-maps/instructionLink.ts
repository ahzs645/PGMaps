import { crc32 } from '../../lib/bytes'

type Cue = { move: string; storey?: string; to?: string; title: string; metres: number; lift?: string; door?: string }

/** A bookmark for these instructions. Replanning with a different lift can put a turn at the same index. */
export function instructionRef(guide: readonly Cue[], index: number) {
  const path = guide.map(({ move, storey, to, title, metres, lift, door }) => [
    move,
    storey,
    to,
    title,
    Math.round(metres * 10),
    lift,
    door,
  ])
  return crc32(new TextEncoder().encode(JSON.stringify([index, path]))).toString(36)
}

export function resumeInstruction(guide: readonly Cue[], index?: number, ref?: string) {
  // Older links carry only an instruction number.
  if (index === undefined || !guide[index]) return
  if (ref === undefined || ref === instructionRef(guide, index)) return index
}

export const routeChanged = 'The steps changed since this link was shared. Check the route from the start.'
