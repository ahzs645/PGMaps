/**
 * Lifts and stairs out of service, carried in a link (`out=lift:Lift 04`). A kiosk knows of a closure before the
 * page ships with it, so its code says which ones its trip went round, and a phone plans the same trip. No DOM.
 */
import type { OutOfService } from './campusRules'

type Climb = OutOfService['at']
/** More than this is not a kiosk's list. */
const MOST = 12

export const closureParam = (at: Climb) => Object.entries(at)[0].join(':')

export function readClosures(params: URLSearchParams): Climb[] {
  const found = new Map<string, Climb>()
  for (const value of params.getAll('out').slice(0, MOST)) {
    const [, kind, which] = /^(lift|stairs):([\p{L}\d][\p{L}\d .,()/-]{0,63})$/u.exec(value) ?? []
    if (kind) found.set(value, kind === 'lift' ? { lift: which } : { stairs: which })
  }
  return [...found.values()]
}

/** As one of the rules. It has no dates: whoever gave the link looked just now. */
export const linkedOutage = (at: Climb): OutOfService => ({
  id:
    'link-' +
    closureParam(at)
      .replace(/[^\w-]/g, '-')
      .slice(0, 58),
  name: 'lift' in at ? at.lift : 'stairs ' + at.stairs,
  at,
  reason: 'Marked closed on the screen this link came from',
})

/** The rules with those of a link after their own, each lift or stairs once. */
export function withClosures<T extends { outages?: OutOfService[] }>(rules: T, closed: readonly Climb[] = []): T {
  if (!closed.length) return rules
  const known = new Set((rules.outages ?? []).map(({ at }) => closureParam(at)))
  return {
    ...rules,
    outages: [...(rules.outages ?? []), ...closed.filter((at) => !known.has(closureParam(at))).map(linkedOutage)],
  }
}
