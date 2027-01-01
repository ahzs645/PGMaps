/** The folding gates of a floor as parts of their own, which the walk moves (`docs/folding-gate.md`). No DOM. */
import type { FoldingGate } from '@/lib/foldingGate/foldingGate'
import type { Footing, Place } from './footing'

/** Their posts and rails, and their panes. */
export const gateParts: readonly string[] = ['gate', 'gate-glass']
/** More open than this, someone gets past. */
const PASSED = 0.3
/** Whether a part of a floor is there for a click or a step. What is no gate always is. */
export const gateShows = (part: string, open: number) => open < PASSED || !gateParts.includes(part)
/** The gates of a floor. */
export const gatesIn = (parts: readonly { gates?: readonly FoldingGate[] }[]) =>
  parts.find(({ gates }) => gates?.length)?.gates ?? []

/** Metres: how near one comes to a shut gate, the longest step that is looked at as one, and a storey's own gates. */
const [GIRTH, PIECE, LEVEL] = [0.32, 0.1, 2]

/** How far a place is from the line of a shut gate, and the way that the line runs there. */
function toLine({ track, shut }: FoldingGate, x: number, z: number) {
  let best = { far: Infinity, way: [1, 0] }
  let start = 0
  for (let i = 1; i < track.length && start < shut[1]; i++) {
    const [[ax, az], [bx, bz]] = [track[i - 1], track[i]]
    const run = Math.hypot(bx - ax, bz - az)
    const way = [(bx - ax) / run, (bz - az) / run]
    // What is past the jamb is the pocket.
    const on = Math.min(run, shut[1] - start, Math.max(0, (x - ax) * way[0] + (z - az) * way[1]))
    const far = Math.hypot(x - ax - on * way[0], z - az - on * way[1])
    if (far < best.far) best = { far, way }
    start += run
  }
  return best
}

/** Whether someone at a place can reach a gate. */
export const byGate = (gates: readonly FoldingGate[], [x, y, z]: Place, reach = 2.4) =>
  gates.some((gate) => Math.abs(y - gate.foot) < LEVEL && toLine(gate, x, z).far < reach)

/** The same floor with its gates in the way while they are shut. One slides along them. `open` is how far they are. */
export function withGates(feet: Footing, gates: readonly FoldingGate[], open: () => number): Footing {
  if (!gates.length) return feet
  return {
    ...feet,
    walk(from, dx, dz) {
      if (open() >= PASSED) return feet.walk(from, dx, dz)
      const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dz) / PIECE))
      let at = from
      for (let k = 0; k < pieces; k++) {
        let [mx, mz] = [dx / pieces, dz / pieces]
        for (const gate of gates) {
          if (Math.abs(at[1] - gate.foot) > LEVEL) continue
          const next = toLine(gate, at[0] + mx, at[2] + mz)
          // Away from it one always gets, also out of a gate that shut on them.
          if (next.far >= GIRTH || next.far >= toLine(gate, at[0], at[2]).far) continue
          const on = mx * next.way[0] + mz * next.way[1]
          ;[mx, mz] = [on * next.way[0], on * next.way[1]]
        }
        at = feet.walk(at, mx, mz)
      }
      return at
    },
  }
}
