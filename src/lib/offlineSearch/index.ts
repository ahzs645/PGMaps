/**
 * One search over what a device already holds: saved places, notes, trip plans, and the records inside
 * downloaded maps (`docs/offline-packs.md`, **Searching what is saved**). Words can be cut short or
 * misspelled, and results can be limited by topic and distance.
 *
 * Pure: no DOM, React Native or network access. The caller reads its stores and opens what is found.
 */
import { searchWords } from '@/lib/library/query'

export const SEARCH_TOPICS = ['yours', 'camping', 'trails', 'water', 'maps'] as const
export type SearchTopic = (typeof SEARCH_TOPICS)[number]
export const SEARCH_TOPIC_LABELS: Record<SearchTopic, string> = {
  yours: 'Yours',
  camping: 'Camping',
  trails: 'Trails',
  water: 'Water',
  maps: 'Maps',
}
export const SEARCH_DISTANCES_KM = [5, 25, 100] as const

export interface SearchDoc<Ref> {
  title: string
  /** Everything else a person may type: layer, details, tags, notes. */
  text?: string
  topics: readonly SearchTopic[]
  /** `[lng, lat]`; without it a distance limit leaves the document out. */
  at?: readonly [number, number]
  /** Shown under the title: which map or list it comes from. */
  source: string
  ref: Ref
}

export interface SearchHit<Ref> {
  doc: SearchDoc<Ref>
  /** Metres from `near`, when both are known. */
  distanceM?: number
}

export interface SearchQuery {
  text: string
  topic?: SearchTopic
  near?: readonly [number, number]
  withinM?: number
  limit?: number
}

export interface SearchResult<Ref> {
  hits: SearchHit<Ref>[]
  /** How many matched before the limit. */
  total: number
  /** What was searched instead, when a word was in nothing and a close one was. */
  corrected?: string
}

const TITLE = 1
const TEXT = 0

/** Topics read from a record's own layer and kind names. */
export function topicsOf(words: string): SearchTopic[] {
  const topics: SearchTopic[] = []
  if (/\b(camp(?:s|ing|sites?|grounds?)?|recreation sites?|rec sites?|cabins?|huts?|shelters?)\b/i.test(words))
    topics.push('camping')
  if (/\b(trails?|routes?|paths?|hik\w*|walks?|portages?|ski runs?)\b/i.test(words)) topics.push('trails')
  if (/\b(water\w*|lakes?|rivers?|creeks?|streams?|springs?|wells?|taps?|fountains?|boat launch\w*)\b/i.test(words))
    topics.push('water')
  return topics
}

/**
 * Whether two words are within `most` slips of each other: a letter added, dropped, changed, or swapped
 * with its neighbour. Stops as soon as the answer is no.
 */
export function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let before: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      let cost = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2] + 1)
      row.push(cost)
      best = Math.min(best, cost)
    }
    if (best > most) return most + 1
    before = last
    last = row
  }
  return last[b.length]
}

/** Slips forgiven in a word: none in a short one, where another word is only a letter away. */
const forgiven = (word: string) => (/\d/.test(word) || word.length < 4 ? 0 : word.length < 8 ? 1 : 2)

export function metresBetween(a: readonly [number, number], b: readonly [number, number]) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2
  return 2 * 6_371_009 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Documents by word. Adding is incremental, so a phone can index a large map in slices. */
export class SearchIndex<Ref> {
  readonly docs: SearchDoc<Ref>[] = []
  /** Word → document number × 2, plus 1 when the word is in the title. */
  readonly words = new Map<string, number[]>()

  add(doc: SearchDoc<Ref>) {
    const n = this.docs.push(doc) - 1
    const title = new Set(searchWords(doc.title))
    for (const word of title) this.post(word, n * 2 + TITLE)
    for (const word of new Set(searchWords((doc.text ?? '') + ' ' + doc.source)))
      if (!title.has(word)) this.post(word, n * 2 + TEXT)
  }

  private post(word: string, entry: number) {
    const list = this.words.get(word)
    if (list) list.push(entry)
    else this.words.set(word, [entry])
  }
}

type Match = { word: string; score: number }

/** The indexed words a typed one stands for, by how well they fit. */
function matching<Ref>(typed: string, indexes: readonly SearchIndex<Ref>[]): { matches: Match[]; guessed: boolean } {
  const matches = new Map<string, number>()
  for (const { words } of indexes)
    for (const word of words.keys()) {
      if (word === typed) matches.set(word, 8)
      else if (word.startsWith(typed)) matches.set(word, 5)
      else if (typed.length > 2 && word.includes(typed)) matches.set(word, 2)
    }
  if (matches.size) return { matches: [...matches].map(([word, score]) => ({ word, score })), guessed: false }
  const most = forgiven(typed)
  if (!most) return { matches: [], guessed: false }
  let nearest = most + 1
  const close = new Map<string, number>()
  for (const { words } of indexes)
    for (const word of words.keys()) {
      // People rarely miss the first letter; requiring it (or a swap of the first two) avoids odd guesses.
      if (word[0] !== typed[0] && !(word[0] === typed[1] && word[1] === typed[0])) continue
      // A misspelled word may also be unfinished.
      const found = Math.min(
        slips(typed, word, most),
        word.length > typed.length ? slips(typed, word.slice(0, typed.length), most) : most + 1,
      )
      if (found > most) continue
      close.set(word, found)
      nearest = Math.min(nearest, found)
    }
  return {
    matches: [...close].filter(([, n]) => n === nearest).map(([word]) => ({ word, score: 2 })),
    guessed: true,
  }
}

/** The best documents for a query across several indexes, nearest first among equals. */
export function searchOffline<Ref>(
  indexes: readonly SearchIndex<Ref>[],
  { text, topic, near, withinM, limit = 50 }: SearchQuery,
): SearchResult<Ref> {
  const typed = searchWords(text)
  if (!typed.length) return { hits: [], total: 0 }
  let guessed = false
  const chosen: string[] = []
  const terms = typed.map((word) => {
    const found = matching(word, indexes)
    if (found.guessed && found.matches.length) {
      guessed = true
      // The commonest of the closest words is the likeliest.
      const uses = (w: string) => indexes.reduce((n, index) => n + (index.words.get(w)?.length ?? 0), 0)
      chosen.push(found.matches.reduce((a, b) => (uses(b.word) > uses(a.word) ? b : a)).word)
    } else chosen.push(word)
    return found.matches
  })
  if (terms.some((matches) => !matches.length)) return { hits: [], total: 0 }

  const phrase = typed.join(' ')
  const found: (SearchHit<Ref> & { score: number })[] = []
  for (const index of indexes) {
    // Every word must be in the document; each adds its best score there.
    let scores: Map<number, number> | undefined
    for (const matches of terms) {
      const next = new Map<number, number>()
      for (const { word, score } of matches)
        for (const entry of index.words.get(word) ?? []) {
          const n = entry >> 1
          const base = scores ? scores.get(n) : 0
          if (base === undefined) continue
          const total = base + score * (entry & 1 ? 3 : 1)
          if (total > (next.get(n) ?? -1)) next.set(n, total)
        }
      scores = next
    }
    for (const [n, score] of scores ?? []) {
      const doc = index.docs[n]
      if (topic && !doc.topics.includes(topic)) continue
      const distanceM = near && doc.at ? metresBetween(near, doc.at) : undefined
      if (withinM !== undefined && !(distanceM !== undefined && distanceM <= withinM)) continue
      const whole = searchWords(doc.title).join(' ')
      found.push({ doc, distanceM, score: score + (whole === phrase ? 20 : whole.startsWith(phrase) ? 6 : 0) })
    }
  }
  found.sort(
    (a, b) =>
      b.score - a.score ||
      (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) ||
      a.doc.title.localeCompare(b.doc.title),
  )
  return {
    hits: found.slice(0, limit).map(({ doc, distanceM }) => ({ doc, distanceM })),
    total: found.length,
    ...(guessed ? { corrected: chosen.join(' ') } : {}),
  }
}
