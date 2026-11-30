/**
 * The rule library as the workbench lists it: one row an instrument, its releases newest window
 * first, the scopes that review it and what its current release holds. Read from the library and
 * the forestry profile every time, never stored. DOM- and network-free.
 */
import { releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import { instrumentOf } from '@/lib/legal/review/caseEdits'
import { REVIEW_SCOPES, type ReviewScopeId } from '@/lib/legal/review/scopes'

export interface ReleaseRow {
  pack: Pack
  key: string
  from: string
  through: string
  checkedOn?: string
  /** The instrument's current release: the profile's first, else the latest window. */
  current: boolean
  /** Listed in the forestry profile, so a case can be given it for a date; else superseded or installed. */
  listed: boolean
}

export interface InstrumentRow {
  id: string
  title: string
  description: string
  releases: ReleaseRow[]
  current: ReleaseRow
  scopes: ReviewScopeId[]
  /** In the forestry profile, or only installed in this browser. */
  inProfile: boolean
  rules: number
  exceptions: number
  facts: number
  from: string
  through: string
}

const SCOPE_ORDER = Object.keys(REVIEW_SCOPES) as ReviewScopeId[]

/** Which scopes list an instrument, and the release each lists first. */
function profileLines() {
  const listed = new Set<string>()
  const scopes = new Map<string, ReviewScopeId[]>()
  const first = new Map<string, string>()
  const order: string[] = []
  for (const scope of SCOPE_ORDER)
    for (const key of REVIEW_SCOPES[scope].releases) {
      const id = instrumentOf(key)
      listed.add(key)
      if (!scopes.has(id)) {
        scopes.set(id, [])
        first.set(id, key)
        order.push(id)
      }
      if (!scopes.get(id)!.includes(scope)) scopes.get(id)!.push(scope)
    }
  return { scopes, first, order, listed }
}

export function instrumentRows(library: readonly Pack[]): InstrumentRow[] {
  const { scopes, first, order, listed } = profileLines()
  const byId = new Map<string, Pack[]>()
  for (const p of library) byId.set(p.id, [...(byId.get(p.id) ?? []), p])
  const ids = [...order.filter((id) => byId.has(id)), ...[...byId.keys()].filter((id) => !scopes.has(id)).sort()]
  return ids.map((id) => {
    const packs = byId.get(id)!
    const rows = packs
      .map((pack) => {
        const w = releaseWindow(pack)
        const key = releaseKey(pack)
        return {
          pack,
          key,
          from: w.from,
          through: w.through,
          checkedOn: w.checkedOn,
          current: false,
          listed: listed.has(key) || !scopes.has(id),
        }
      })
      .sort((a, b) => b.from.localeCompare(a.from) || b.key.localeCompare(a.key))
    const currentKey = first.get(id) ?? rows[0].key
    const current = rows.find((r) => r.key === currentKey) ?? rows[0]
    current.current = true
    const p = current.pack
    return {
      id,
      title: p.title,
      description: p.description,
      releases: [current, ...rows.filter((r) => r !== current)],
      current,
      scopes: scopes.get(id) ?? [],
      inProfile: scopes.has(id),
      rules: p.rules.length,
      exceptions: p.rules.reduce((n, r) => n + (r.exceptions?.length ?? 0), 0),
      facts: p.facts.length,
      from: rows.reduce((m, r) => (r.from < m ? r.from : m), rows[0].from),
      through: rows.reduce((m, r) => (r.through > m ? r.through : m), rows[0].through),
    }
  })
}

/** The span a timeline draws: whole years round every window, never before 2000. */
export function timelineSpan(rows: readonly InstrumentRow[]): { from: string; through: string } {
  const from = rows.reduce((m, r) => (r.from < m ? r.from : m), '9999-12-31')
  const through = rows.reduce((m, r) => (r.through > m ? r.through : m), '0000-01-01')
  const start = Math.max(2000, Number(from.slice(0, 4)) || 2004)
  const end = Math.max(start + 1, (Number(through.slice(0, 4)) || 2026) + 1)
  return { from: `${start}-01-01`, through: `${end}-01-01` }
}

const day = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 86_400_000

/** Where a date falls along a span, 0 to 100. */
export function placeOn(span: { from: string; through: string }, date: string): number {
  const a = day(span.from)
  const b = day(span.through)
  return Math.min(100, Math.max(0, ((day(date) - a) / (b - a)) * 100))
}

/** Totals across the current release of each instrument in the profile. */
export function libraryTotals(rows: readonly InstrumentRow[]) {
  const profile = rows.filter((r) => r.inProfile)
  return {
    instruments: profile.length,
    releases: profile.reduce((n, r) => n + r.releases.length, 0),
    dated: profile.reduce((n, r) => n + r.releases.length - 1, 0),
    rules: profile.reduce((n, r) => n + r.rules, 0),
    exceptions: profile.reduce((n, r) => n + r.exceptions, 0),
    facts: profile.reduce((n, r) => n + r.facts, 0),
    installed: rows.filter((r) => !r.inProfile).length,
  }
}
