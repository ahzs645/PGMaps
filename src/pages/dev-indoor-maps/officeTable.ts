/**
 * The offices as a spreadsheet, out and back in. A cell that still says what the download wrote changes
 * nothing, so what a table cannot hold, such as a room's source, is never lost. No DOM.
 */
import {
  icons,
  kinds,
  problems,
  shows,
  type DirectoryLink,
  type ReviewedGroup,
} from '../../../scripts/indoor-maps/directory/build.mjs'
import { parseCsvRows } from '../../lib/parseCsv'
import { groupKinds, type GroupKind } from './offices'
import { weekdays, type DatedHours, type Hours, type Span, type Weekday } from './openHours'
import {
  addGroup,
  changeGroup,
  changeRooms,
  groupNow,
  newId,
  reviewedNow,
  reviewedWith,
  type Desk,
  type Draft,
} from './organizationDraft'

type Patch = Partial<ReviewedGroup>
type Column = {
  name: string
  write: (group: ReviewedGroup) => string
  /** What a cell sets. One that makes no sense throws, in words for the person who typed it. */
  read: (cell: string, group: ReviewedGroup) => Patch
}

const lines = (cell: string) =>
  cell
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
const text = (
  name: string,
  key: 'name' | 'short' | 'url' | 'phone' | 'note' | 'place' | 'parent' | 'logo' | 'front',
): Column => ({
  name,
  write: (group) => group[key] ?? '',
  read: (cell) => ({ [key]: cell || (key === 'name' || key === 'url' ? '' : undefined) }),
})
function oneOf<T extends string>(list: readonly T[], cell: string, what: string): T | undefined {
  const asked = cell.toLowerCase()
  const found = list.find((value) => value === asked)
  if (cell && !found) throw Error('“' + cell + '” is not ' + what + '. Use ' + list.join(', ') + '.')
  return found
}

const short = weekdays.map((day) => day[0].toUpperCase() + day.slice(1))
const spansOut = (spans: readonly Span[]) => spans.map((span) => span.join('-')).join(' ')
/** "Mon-Fri 08:30-12:00 13:00-16:30", a line for each run of days with the same hours. Closed days are left out. */
export function writeWeek({ week }: Pick<Hours, 'week'>): string {
  const rows: { first: number; last: number; said: string }[] = []
  weekdays.forEach((day, i) => {
    const said = spansOut(week[day] ?? [])
    const before = rows.at(-1)
    if (!said) return
    if (before?.last === i - 1 && before.said === said) before.last = i
    else rows.push({ first: i, last: i, said })
  })
  return rows
    .map(({ first, last, said }) => short[first] + (last > first ? '-' + short[last] : '') + ' ' + said)
    .join('\n')
}
function readSpans(said: string, where: string): Span[] {
  if (/^closed$/i.test(said)) return []
  const spans = [...said.matchAll(/(\d{1,2}:\d\d)\s*[-–]\s*(\d{1,2}:\d\d)/g)]
  if (!spans.length || said.replace(/\d{1,2}:\d\d\s*[-–]\s*\d{1,2}:\d\d/g, '').replace(/[\s,]+/g, ''))
    throw Error('“' + where + '” could not be read as hours. Write them like Mon-Fri 08:30-16:30.')
  return spans.map(([, open, close]) => [open.padStart(5, '0'), close.padStart(5, '0')])
}
export function readWeek(cell: string): Hours['week'] {
  const week: Partial<Record<Weekday, Span[]>> = {}
  for (const line of lines(cell)
    .flatMap((l) => l.split(';'))
    .filter((l) => l.trim())) {
    const [, from, to, said] = /^\s*([a-z]+)(?:\s*(?:-|–|to)\s*([a-z]+))?\s+(\S.*)$/i.exec(line) ?? []
    const day = (word?: string) =>
      short.findIndex((name) => !!word && word.toLowerCase().startsWith(name.toLowerCase()))
    const [first, last] = [day(from), to ? day(to) : day(from)]
    if (first < 0 || last < first) throw Error('“' + line.trim() + '” needs its days first, like Mon-Fri 08:30-16:30.')
    const spans = readSpans(said.trim(), line.trim())
    for (const name of weekdays.slice(first, last + 1)) {
      if (week[name]) throw Error('“' + line.trim() + '” gives a day that already has hours. Put them on one line.')
      week[name] = spans
    }
  }
  return Object.fromEntries(weekdays.flatMap((name) => (week[name] ? [[name, week[name]]] : [])))
}
/** "2026-12-24 to 2027-01-03 closed Winter closure", a line for each. */
const writeDates = (dates: readonly DatedHours[] = []) =>
  dates
    .map(({ from, to, spans, note }) =>
      [from + (to ? ' to ' + to : ''), spansOut(spans) || 'closed', note].filter(Boolean).join(' '),
    )
    .join('\n')
function readDates(cell: string): DatedHours[] {
  return lines(cell).map((line) => {
    const [, from, to, spans, note] =
      /^(\d{4}-\d\d-\d\d)(?:\s+to\s+(\d{4}-\d\d-\d\d))?\s+(closed\b|\d{1,2}:\d\d\s*[-–]\s*\d{1,2}:\d\d(?:[\s,]+\d{1,2}:\d\d\s*[-–]\s*\d{1,2}:\d\d)*)\s*(.*)$/i.exec(
        line,
      ) ?? []
    if (!from)
      throw Error('“' + line + '” could not be read. Write it like 2027-02-15 to 2027-02-19 closed Reading week.')
    return { from, ...(to && { to }), spans: readSpans(spans, line), ...(note && { note }) }
  })
}
const withHours = (hours: Hours | undefined, patch: Partial<Hours>): Patch => {
  const next = { week: {}, ...hours, ...patch }
  const kept = Object.fromEntries(
    Object.entries(next).filter(([key, value]) => key === 'week' || (Array.isArray(value) ? value.length : value)),
  ) as unknown as Hours
  return { hours: Object.keys(kept).length > 1 || Object.keys(kept.week).length ? kept : undefined }
}

const writeLinks = (links: readonly DirectoryLink[] = []) =>
  links.map(({ title, url }) => (title + ' ' + url).trim()).join('\n')
const readLinks = (cell: string): DirectoryLink[] =>
  lines(cell).map((line) => {
    const [, title, url] = /^(.*\S)\s+(\S+)$/.exec(line) ?? []
    if (!url || !/^https?:/.test(url))
      throw Error('“' + line + '” needs a title and then its address, like Book a room https://example.ca/book.')
    return { title, url }
  })

/** The id first: it says which organization a row is. */
const columns: Column[] = [
  { name: 'id', write: (group) => group.id, read: () => ({}) },
  text('name', 'name'),
  text('second name', 'short'),
  {
    name: 'type',
    write: (group) => group.kind,
    read: (cell) => {
      const named = (Object.keys(groupKinds) as GroupKind[]).find(
        (kind) => groupKinds[kind].toLowerCase() === cell.toLowerCase(),
      )
      const kind = named ?? oneOf(kinds, cell, 'a type')
      if (!kind) throw Error('It needs a type. Use ' + kinds.join(', ') + '.')
      return { kind }
    },
  },
  text('website', 'url'),
  {
    name: 'links',
    write: (group) => writeLinks(group.links),
    read: (cell) => ({ links: readLinks(cell) }),
  },
  {
    name: 'rooms',
    write: (group) => (group.rooms ?? []).map(({ room }) => room).join(', '),
    // A room that was there keeps what is known of it.
    read: (cell, { rooms = [] }) => ({
      rooms: [
        ...new Set(
          cell
            .toUpperCase()
            .split(/[\s,;]+/)
            .filter(Boolean),
        ),
      ].map(
        (number) =>
          rooms.find(({ room }) => room === number) ?? { room: number.replace(/^\d-/, '0$&'), source: 'reported' },
      ),
    }),
  },
  {
    name: 'rooms as one place',
    write: (group) => (group.together ? 'yes' : ''),
    read: (cell) => ({ together: oneOf(['yes', 'no'], cell, 'yes or no') === 'yes' || undefined }),
  },
  text('front room', 'front'),
  text('place', 'place'),
  {
    name: 'hours',
    write: (group) => (group.hours ? writeWeek(group.hours) : ''),
    // An empty cell takes the hours away, with where they came from, so a table without those columns can do it.
    read: (cell, { hours }) =>
      cell || hours?.dates ? withHours(hours, { week: readWeek(cell) }) : { hours: undefined },
  },
  {
    name: 'special dates',
    write: (group) => writeDates(group.hours?.dates),
    read: (cell, { hours }) => withHours(hours, { dates: readDates(cell) }),
  },
  {
    name: 'hours from',
    write: (group) => group.hours?.source ?? '',
    read: (cell, { hours }) => withHours(hours, { source: cell }),
  },
  {
    name: 'hours checked',
    write: (group) => group.hours?.checked ?? '',
    read: (cell, { hours }) => withHours(hours, { checked: cell }),
  },
  {
    name: 'search words',
    write: (group) => (group.aka ?? []).join(', '),
    read: (cell) => ({
      aka: cell
        .split(',')
        .map((word) => word.trim())
        .filter(Boolean),
    }),
  },
  text('part of', 'parent'),
  text('logo', 'logo'),
  { name: 'icon', write: (group) => group.icon ?? '', read: (cell) => ({ icon: oneOf(icons, cell, 'an icon') }) },
  {
    name: 'show on map as',
    write: (group) => group.show ?? '',
    read: (cell) => ({ show: oneOf(shows, cell, 'a way to show it') }),
  },
  text('telephone', 'phone'),
  text('note', 'note'),
]

/**
 * A spreadsheet runs a cell that starts like a formula, and takes room 10-2526 for October 2526. An
 * apostrophe in front stops both, and comes off again.
 */
const risky = /^'*(?:[=+\-@\t]|[\d-]+$)/
const guard = (cell: string) => (risky.test(cell) ? "'" + cell : cell)
const unguard = (cell: string) => (cell.startsWith("'") && risky.test(cell) ? cell.slice(1) : cell)
const quote = (cell: string) => (/[",;\t\r\n]|^\s|\s$/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell)

/** Every organization the map has, a row each. The mark at the start tells a spreadsheet that it is UTF-8. */
export function officeTable(desk: Desk, ids: readonly string[]): string {
  const rows = ids.flatMap((id) => {
    const group = groupNow(desk, id)
    return group ? [columns.map(({ write }) => quote(guard(write(group)))).join(',')] : []
  })
  return '\uFEFF' + [columns.map(({ name }) => name).join(','), ...rows].join('\r\n') + '\r\n'
}

export type TableChange = {
  row: number
  id: string
  name: string
  added: boolean
  /** Each column that changes, as it was and as it will be. */
  cells: { column: string; was: string; now: string }[]
}
export type TablePlan = {
  file: string
  draft: Draft
  changes: TableChange[]
  /** By the row's number in the spreadsheet. Those rows are left out. */
  errors: { row: number; name: string; message: string }[]
  /** Columns the table has that mean nothing here. */
  unknown: string[]
  /** How many organizations the table does not have. They stay as they are. */
  absent: number
}

const separator = (head: string) => [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0]

/** What a table would change, worked out without changing anything. */
export function readOfficeTable(
  desk: Desk,
  ids: readonly string[],
  csv: string,
  file: string,
  checks: Omit<NonNullable<Parameters<typeof problems>[1]>, 'packet'> = {},
): TablePlan {
  const source = csv.replace(/^\uFEFF/, '')
  const [head = [], ...rows] = parseCsvRows(source, {
    delimiter: separator(source.split(/\r?\n/, 1)[0]),
    skipEmptyRows: false,
  }).map((row) => row.map((cell) => unguard(cell.trim())))
  const names = head.map((name) => name.toLowerCase())
  const at = (name: string) => names.indexOf(name)
  if (at('id') < 0 && at('name') < 0)
    throw Error('The first row has to name the columns, with id or name among them. Download the spreadsheet to start.')
  const used = columns.filter(({ name }) => at(name) >= 0)
  const twice = names.find((name, i) => name && names.indexOf(name) < i)
  if (twice) throw Error('The column “' + twice + '” is there twice.')

  const errors: TablePlan['errors'] = []
  const parts: { row: number; id: string; added: boolean; name: string; patch: Patch }[] = []
  const seen = new Map<string, number>()
  let draft = desk.draft
  const now = () => ({ ...desk, draft })
  // New ones first, so that any row can be part of one.
  const wanted = rows.flatMap((cells, i) => {
    if (!cells.some(Boolean)) return []
    const row = i + 2
    const cell = (name: string) => cells[at(name)] ?? ''
    const name = cell('name')
    let id = cell('id')
    const fail = (message: string) => {
      errors.push({ row, name: name || id || 'Row ' + row, message })
      return []
    }
    if (cells.length > head.length && cells.slice(head.length).some(Boolean))
      return fail('It has more cells than the first row. A comma in a cell may need quotes round it.')
    if (!id && !name) return fail('It needs an id or a name.')
    const added = !id || (!ids.includes(id) && !reviewedNow(desk, id))
    if (added && !name) return fail('There is no organization with the id ' + id + '. A new one needs a name.')
    id ||= newId(now(), name)
    const before = seen.get(id)
    if (before) return fail('Row ' + before + ' is the same organization, ' + id + '.')
    seen.set(id, row)
    if (added) draft = addGroup(now(), { id, name, kind: 'service' })
    return [{ row, id, added, name, cells }]
  })
  const start = draft
  for (const { row, id, added, name, cells } of wanted) {
    const group = groupNow(now(), id)!
    let patch: Patch = {}
    let good = true
    for (const { name: column, write, read } of used) {
      const cell = cells[at(column)] ?? ''
      // The spreadsheet may have changed how lines end.
      if (column === 'id' || lines(cell).join('\n') === lines(write(group)).join('\n')) continue
      try {
        patch = { ...patch, ...read(cell, { ...group, ...patch }) }
      } catch (error) {
        good = false
        errors.push({ row, name: name || group.name, message: column + ': ' + (error as Error).message })
      }
    }
    if (added && at('type') < 0) {
      good = false
      errors.push({ row, name, message: 'A new organization needs the type column.' })
    }
    if (good) parts.push({ row, id, added, name: name || group.name, patch })
  }

  // A row that would make the file wrong is left out, and then what leaned on it.
  let kept = parts
  for (;;) {
    draft = start
    const bad = new Set(wanted.filter((w) => w.added && !kept.some((part) => part.id === w.id)).map(({ id }) => id))
    for (const id of bad) draft = without(draft, id)
    for (const { id, patch } of kept) {
      const { rooms, ...rest } = patch
      if (rooms) draft = changeRooms(now(), id, rooms)
      // After the rooms, which drop what only made sense with the ones that went.
      draft = changeGroup(now(), id, rest)
    }
    const known = { ...checks, packet: desk.packet }
    const old = new Set(problems(reviewedWith(desk.file, desk.draft), known).map((p) => p.id + p.message))
    const found = problems(reviewedWith(desk.file, draft), known).filter((p) => !old.has(p.id + p.message))
    const wrong = found.flatMap((p) => {
      const part = kept.find(({ id }) => id === p.id)
      return part ? [{ part, message: p.message }] : []
    })
    if (!wrong.length) break
    for (const { part, message } of wrong) errors.push({ row: part.row, name: part.name, message })
    kept = kept.filter((part) => !wrong.some((w) => w.part === part))
  }

  const changes = kept.flatMap(({ row, id, added, name }): TableChange[] => {
    const [was, next] = [groupNow(desk, id), groupNow(now(), id)!]
    const cells = columns.flatMap(({ name: column, write }) => {
      const [before, after] = [was ? write(was) : '', write(next)]
      return column !== 'id' && before !== after ? [{ column, was: before, now: after }] : []
    })
    return added || cells.length ? [{ row, id, name, added, cells }] : []
  })
  return {
    file,
    draft: changes.length ? draft : desk.draft,
    changes,
    errors: errors.sort((a, b) => a.row - b.row),
    unknown: head.filter((name, i) => name && !columns.some((column) => column.name === names[i])),
    absent: ids.filter((id) => !seen.has(id)).length,
  }
}
const without = (draft: Draft, id: string): Draft => {
  const groups = { ...draft.groups }
  delete groups[id]
  return { ...draft, groups }
}
