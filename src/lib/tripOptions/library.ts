/**
 * Everything there is to read about a trip, in one list, whether or not it was decided: its guides, what was weighed
 * against what, every decision with all of its options, what was found out, things to do and other trips that were
 * priced. Searched by any word in it.
 */
import type { GuidePart } from './guideParts'
import type { TripFinding, TripGuide, TripOptions } from './model'
import { decisionApplies, decisionStatus, findOption, findingsOf, tripDecisions, type ResolvedTrip } from './resolve'
import { tripThings } from './things'

export const LIBRARY_KINDS = ['guide', 'compare', 'decision', 'findings', 'things', 'trips'] as const
export type LibraryKind = (typeof LIBRARY_KINDS)[number]

/** What is open in the window: one of its entries, and the option, town or thing in it to look at. */
export interface LibraryAt {
  kind: LibraryKind
  id?: string
  item?: string
}
export const libraryPath = ({ kind, id, item }: LibraryAt) => [kind, id ?? '', item ?? ''].join('/').replace(/\/+$/, '')
export function readLibraryPath(path: string): LibraryAt | null {
  const [kind, id, item] = path.split('/')
  const known = LIBRARY_KINDS.find((name) => name === kind)
  return known ? { kind: known, id: id || undefined, item: item || undefined } : null
}

/** Something inside an entry that can be found and opened by itself. */
export interface LibraryLine {
  title: string
  /** What else is searched: what it says, shown only around what was found. */
  text: string
  at: LibraryAt
  /** What it is one of several of, such as the rates of one inn: a search shows the first and counts the rest. */
  group?: string
  more?: number
}
export interface LibraryEntry {
  at: LibraryAt
  title: string
  /** Under the title: what it is about, or for a decision what was taken. */
  detail?: string
  /** "11 options · 7 more looked at": how much there is in it. */
  holds?: string
  status?: 'open' | 'chosen' | 'settled' | 'skipped'
  lines: LibraryLine[]
}

/** Every guide: those of the file, in its order, each as rewritten here if it was, then those added here. */
export function tripGuides(trip: TripOptions): TripGuide[] {
  const own = new Map((trip.work.guides ?? []).map((guide) => [guide.id, guide]))
  const filed = (trip.guides ?? []).map((guide) => {
    const again = own.get(guide.id)
    own.delete(guide.id)
    // The page it was made from stays with it, to look back at.
    return again ? { ...again, ...(guide.file ? { file: guide.file } : {}) } : guide
  })
  return [...filed, ...own.values()]
}

/** What a path of the library is called, or nothing when the trip has no such thing. */
export function libraryName(trip: TripOptions, path: string): string | undefined {
  const at = readLibraryPath(path)
  if (!at) return undefined
  const { kind, id, item } = at
  const within = <T extends { id: string; title: string }>(whole: { title: string } | undefined, items: T[] = []) =>
    item ? items.find((entry) => entry.id === item)?.title : whole?.title
  if (kind === 'decision') {
    const decision = tripDecisions(trip).find((entry) => entry.id === id)
    return within(decision, decision?.options)
  }
  if (kind === 'compare') {
    const comparison = trip.comparisons.find((entry) => entry.id === id)
    return within(comparison, comparison?.items)
  }
  if (kind === 'guide') {
    const guide = tripGuides(trip).find((entry) => entry.id === id)
    return item && !guide?.parts?.some((part) => linesOf(part).some((line) => line.id === item))
      ? undefined
      : guide?.title
  }
  if (kind === 'things') return id ? tripThings(trip).find((entry) => entry.id === id)?.title : 'Things to do'
  if (kind === 'trips')
    return id ? [...trip.presets, ...trip.scenarios].find((entry) => entry.id === id)?.title : 'Whole trips'
  return id ? undefined : 'What we found out'
}

const count = (n: number, one: string, many = one + 's') => n > 0 && `${n} ${n === 1 ? one : many}`
const joined = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ') || undefined
const words = (...parts: (string | undefined | (string | undefined)[])[]) => parts.flat().filter(Boolean).join(' ')

const facts = (list?: [string, string][]) => list?.map(([label, value]) => `${label}: ${value}.`)

/** What one part of a guide says, in pieces that can each be opened: its cards, or else itself. */
function linesOf(part: GuidePart): { id: string; title: string; text: string }[] {
  const { id, title = '' } = part
  const steps = (list?: { title: string; text?: string }[]) => list?.flatMap((step) => [step.title, step.text])
  const line = (...said: Parameters<typeof words>) => {
    const text = words(...said)
    return { id, title: title || text.slice(0, 120), text: title ? text : '' }
  }
  switch (part.type) {
    case 'cards':
      return [
        ...(title || part.text ? [line(part.text)] : []),
        ...part.cards.map((card) => ({
          id: card.id,
          title: card.title,
          text: words(card.label, card.badge, card.text, facts(card.facts), steps(card.steps)),
        })),
      ]
    case 'steps':
      return [line(part.text, steps(part.steps))]
    case 'facts':
      return [line(facts(part.facts))]
    case 'table':
      return [line(part.text, ...part.rows.map((row) => row.filter((cell) => typeof cell === 'string').join(' ')))]
    case 'sum':
      return [line(part.text, part.label, ...part.choices.map(({ label, text }) => words(label, text)))]
    case 'photos':
      return title ? [line(...part.photos.map((photo) => photo.title))] : []
    case 'chart':
      return [line(part.text, part.labels)]
    case 'see':
      return title || part.text ? [line(part.text)] : []
    default:
      return [line(part.text)]
  }
}

/** Everything found out, by the decision or the thing it is about. */
export function tripFindings(trip: TripOptions): { title: string; at: LibraryAt; findings: TripFinding[] }[] {
  return [
    ...tripDecisions(trip).map((decision) => ({
      title: decision.title,
      at: { kind: 'decision' as const, id: decision.id },
      findings: findingsOf(trip, decision),
    })),
    ...tripThings(trip).map((thing) => ({
      title: thing.title,
      at: { kind: 'things' as const, id: thing.id },
      findings: thing.findings ?? [],
    })),
  ].filter(({ findings }) => findings.length)
}

export function tripLibrary(trip: TripOptions, now: ResolvedTrip): LibraryEntry[] {
  const things = tripThings(trip)
  const found = tripFindings(trip)
  const decisions = tripDecisions(trip).map((decision): LibraryEntry => {
    const at = { kind: 'decision' as const, id: decision.id }
    const taken = findOption(decision, now.chosen[decision.id])
    const status = decisionStatus(trip, decision)
    const findings = findingsOf(trip, decision)
    return {
      at,
      title: decision.title,
      detail: decisionApplies(trip, decision, now.chosen, now.party) ? taken?.title : 'Does not apply to this plan',
      holds: joined(
        count(decision.options.length, 'option') || 'No options yet',
        count(decision.considered?.length ?? 0, 'more looked at', 'more looked at'),
        count(findings.length, 'thing found out', 'things found out'),
      ),
      status: status === 'open' && taken ? 'chosen' : status,
      lines: [
        ...decision.options.map((option) => ({
          title: words(option.title, option.detail && `(${option.detail})`),
          text: words(option.summary, option.note, option.badge, facts(option.facts)),
          at: { ...at, item: option.id },
          group: option.group ?? option.title,
        })),
        ...(decision.considered ?? []).map(({ title, note }) => ({ title, text: note ?? '', at })),
        ...[decision.question, decision.note, ...findings.map(({ text }) => text)].flatMap((text) =>
          text ? [{ title: text, text: '', at }] : [],
        ),
      ],
    }
  })
  const whole = [
    ...trip.presets.map(({ id, title, note }) => ({ id, title, text: note ?? '' })),
    ...trip.scenarios.map(({ id, group, title, note, stays, days }) => ({
      id,
      title,
      text: words(
        group,
        note,
        stays?.map(({ place, name }) => words(place, name)),
        days,
      ),
    })),
  ]
  return [
    ...tripGuides(trip).map(
      ({ id, title, summary, parts }): LibraryEntry => ({
        at: { kind: 'guide', id },
        title,
        detail: summary,
        holds: parts ? undefined : 'Original page',
        lines: (parts ?? []).flatMap(linesOf).flatMap(({ id: item, title, text }) =>
          // A card named after something of the trip is found under that.
          title ? [{ title, text, at: { kind: 'guide' as const, id, item } }] : [],
        ),
      }),
    ),
    ...trip.comparisons.map(
      ({ id, title, question, note, items }): LibraryEntry => ({
        at: { kind: 'compare', id },
        title,
        detail: question,
        holds: `${items.length} compared`,
        lines: [
          ...items.map((item) => ({
            title: item.title,
            text: words(item.summary, item.badge, item.good, item.bad, item.choose, item.leave, facts(item.facts)),
            at: { kind: 'compare' as const, id, item: item.id },
          })),
          ...(note ? [{ title: note, text: '', at: { kind: 'compare' as const, id } }] : []),
        ],
      }),
    ),
    ...decisions,
    ...(found.length
      ? [
          {
            at: { kind: 'findings' as const },
            title: 'What we found out',
            detail: 'What to know before booking, how sure it is and where it was read',
            holds: joined(
              count(
                found.reduce((n, { findings }) => n + findings.length, 0),
                'thing',
                'things',
              ),
            ),
            // Found under what each is about, so that a search does not list it twice.
            lines: [],
          },
        ]
      : []),
    ...(things.length
      ? [
          {
            at: { kind: 'things' as const },
            title: 'Things to do',
            detail: 'Sights, parks and days out, with the days each one fits',
            holds: joined(count(things.length, 'thing')),
            lines: things.map((thing) => ({
              title: thing.title,
              text: words(
                thing.category,
                thing.areas,
                thing.badge,
                thing.summary,
                thing.note,
                facts(thing.facts),
                thing.findings?.map(({ text }) => text),
              ),
              at: { kind: 'things' as const, id: thing.id },
            })),
          },
        ]
      : []),
    ...(whole.length
      ? [
          {
            at: { kind: 'trips' as const },
            title: 'Whole trips',
            detail: 'Ready-made plans, and other routes and budgets that were priced',
            holds: joined(count(trip.presets.length, 'plan'), count(trip.scenarios.length, 'other trip')),
            lines: whole.map(({ id, title, text }) => ({ title, text, at: { kind: 'trips' as const, id } })),
          },
        ]
      : []),
  ]
}

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** Lines of one group as its first, with how many more there are. */
function oneOfEach(lines: LibraryLine[]): LibraryLine[] {
  const groups = new Map<string, LibraryLine>()
  for (const [index, line] of lines.entries()) {
    const key = line.group ?? `line ${index}`
    const first = groups.get(key)
    groups.set(key, first ? { ...first, more: (first.more ?? 0) + 1 } : line)
  }
  return [...groups.values()]
}

/**
 * The entries with every word of `query`, each with the lines of it that have them. The words may be spread over an
 * entry, so "hakone tattoo" finds the option of Hakone that says tattoo.
 */
export function searchLibrary(entries: LibraryEntry[], query: string): LibraryEntry[] {
  const asked = plain(query).split(/\s+/).filter(Boolean)
  if (!asked.length) return entries
  return entries.flatMap((entry) => {
    const head = plain(words(entry.title, entry.detail))
    const rest = asked.filter((word) => !head.includes(word))
    const lines = rest.length
      ? entry.lines.filter(({ title, text }) => {
          const line = plain(title + ' ' + text)
          return rest.every((word) => line.includes(word))
        })
      : []
    return rest.length && !lines.length ? [] : [{ ...entry, lines: oneOfEach(lines) }]
  })
}

/** The part of `text` around the first word of `query` in it, or nothing when none is there as it is written. */
export function excerptOf(text: string, query: string, around = 45): string | undefined {
  const low = text.toLowerCase()
  const at = query
    .toLowerCase()
    .split(/\s+/)
    .flatMap((word) => (word && low.includes(word) ? [low.indexOf(word)] : []))[0]
  if (at === undefined) return undefined
  const from = at <= around ? 0 : text.indexOf(' ', at - around) + 1
  const to = at + around >= text.length ? text.length : text.lastIndexOf(' ', at + around * 2)
  return (from > 0 ? '…' : '') + text.slice(from, Math.max(to, at + 1)).trim() + (to < text.length ? '…' : '')
}
