/**
 * The four files that say who can go where: `door-hours.json`, `closed-areas.json`, `out-of-service.json` and
 * `link-edits.json`. The Access editor reads and writes them, one at a time in the project or all in one file to
 * pass on. Shared with the dev server's save (`scripts/indoor-access-plugin.ts`). No DOM.
 */
import {
  checkAreas,
  checkDoors,
  checkLinks,
  checkOutages,
  type CampusRules,
  type Checked,
  type Problem,
} from './campusRules.ts'

export type AccessRules = Required<CampusRules>
export type AccessList = keyof AccessRules
export const accessFiles: Record<AccessList, string> = {
  doors: 'door-hours.json',
  areas: 'closed-areas.json',
  outages: 'out-of-service.json',
  links: 'link-edits.json',
}
export const accessLists = Object.keys(accessFiles) as AccessList[]
export const noAccess: AccessRules = { doors: [], areas: [], outages: [], links: [] }

const checks: { [K in AccessList]: (file: unknown) => Checked<AccessRules[K][number]> } = {
  doors: (file) => checkDoors(file),
  areas: checkAreas,
  outages: checkOutages,
  links: checkLinks,
}
export type AccessProblem = Problem & { list: AccessList }

/** Everything that is wrong with the rules, an item at a time. A rule for a link that is gone is one of them. */
export function accessProblems(rules: AccessRules): AccessProblem[] {
  return accessLists.flatMap((list) => {
    const file = { version: 1, [list]: rules[list] }
    const { problems } = list === 'doors' ? checkDoors(file, rules.links) : checks[list](file)
    return problems.map((problem) => ({ ...problem, list }))
  })
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** The lists that a file holds: one of the project's own, or all of them together. Throws in words for a person. */
export function readAccess(value: unknown): Partial<AccessRules> {
  const lists = record(value) ? accessLists.filter((list) => list in value) : []
  if (!record(value) || !lists.length)
    throw Error('This file has no door times, blocked areas, lifts out of service or hallway links in it.')
  if (value.version !== 1) throw Error('This file is from another version of the editor.')
  const read = Object.fromEntries(
    lists.map((list) => {
      const { items, problems } = checks[list]({ version: 1, [list]: value[list] })
      if (problems.length) {
        const [{ item, id, message }] = problems
        const more = problems.length > 1 ? ` ${problems.length - 1} more have a problem too.` : ''
        throw Error(
          `Item ${item + 1} in "${list}"${id ? ' (' + id + ')' : ''}: ${message}${more} Nothing was imported.`,
        )
      }
      return [list, items]
    }),
  )
  return read as Partial<AccessRules>
}

/** As the project's formatter writes it, so that a save changes only what was changed. */
function written(value: unknown, indent = ''): string {
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    const inner = indent + '  '
    const flat = value.every((v) => typeof v !== 'object')
    if (flat) return '[' + value.map((v) => JSON.stringify(v)).join(', ') + ']'
    if (value.length === 1 && Array.isArray(value[0])) return '[' + written(value[0], indent) + ']'
    return '[\n' + value.map((v) => inner + written(v, inner)).join(',\n') + '\n' + indent + ']'
  }
  if (!record(value)) return JSON.stringify(value)
  const rows = Object.entries(value).filter(([, v]) => v !== undefined)
  if (!rows.length) return '{}'
  const inner = indent + '  '
  return (
    '{\n' +
    rows.map(([key, v]) => inner + JSON.stringify(key) + ': ' + written(v, inner)).join(',\n') +
    '\n' +
    indent +
    '}'
  )
}
export const formatList = (list: AccessList, rules: Partial<AccessRules>) =>
  written({ version: 1, [list]: rules[list] ?? [] }) + '\n'
export const formatAccess = (rules: AccessRules) =>
  written({ version: 1, ...Object.fromEntries(accessLists.map((list) => [list, rules[list]])) }) + '\n'
