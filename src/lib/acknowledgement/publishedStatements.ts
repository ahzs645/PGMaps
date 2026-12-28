/**
 * What an organization's own published acknowledgment says about land, read from its words.
 *
 * The builder may repeat only what the statement claims: "unceded" when it says unceded, territory
 * when it speaks of territory. A statement that thanks or honours a Nation without saying where it is
 * supports recognition, never a territorial sentence.
 */
export type LandTerm = 'territory' | 'territories' | 'lands' | 'homelands'

export interface StatementReading {
  /** The word the statement uses for the land, or null when it makes no claim about land. */
  landTerm: LandTerm | null
  /** In the statement's own terms, e.g. `['traditional', 'ancestral']`. */
  qualifiers: string[]
  unceded: boolean
  treatyName?: string
}

const TREATY = /\btreaty\s+(?:no\.?\s*|number\s+)?(\d{1,2}|six|seven|eight|nine|ten|eleven)\b/i
const NUMBER_WORDS: Record<string, string> = { six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11' }
/** "Treaty 8 territory" says which treaty covers a place, not whose territory it is. */
const TREATY_LAND =
  /\btreaty\s+(?:no\.?\s*|number\s+)?(?:\d{1,2}|six|seven|eight|nine|ten|eleven)\s+(?:territor(?:y|ies)|lands?)\b/gi
const QUALIFIERS = ['traditional', 'ancestral', 'shared', 'unsurrendered'] as const

/** "Unceded, ancestral and shared Secwepemc territory": qualifiers that describe the land word they lead to. */
const LAND_PHRASE = new RegExp(
  `(?:(?<![\\p{L}])(?:${QUALIFIERS.join('|')}|un-?ceded)(?![\\p{L}])(?:[\\s,]+(?:and\\s+)?))+` +
    // At most a name between them, so "traditional keepers of this land" is not traditional land.
    `(?:(?!(?:of|on|in|with|by|to|for|the|this|their|these|and|where|we)\\s)[^\\s.;,]+\\s+){0,4}?` +
    `(?:territor(?:y|ies)|lands?|homelands?)(?![\\p{L}])`,
  'gu',
)

/** Reads a statement, or the excerpt of it that speaks of the Nations in question. */
export function readStatement(statement: string): StatementReading {
  const treaty = TREATY.exec(statement)?.[1]?.toLowerCase()
  const text = statement.replace(TREATY_LAND, ' ').toLowerCase()
  const phrases = (text.match(LAND_PHRASE) ?? []).join(' ')
  // "Asserted territory" reports a claim without making it, so it is not repeated as one.
  const landTerm: LandTerm | null = /\basserted\s+(?:traditional\s+)?territor/.test(text)
    ? null
    : /\bterritories\b/.test(text)
      ? 'territories'
      : /\bterritory\b/.test(text)
        ? 'territory'
        : /\bhomelands?\b/.test(text)
          ? 'homelands'
          : phrases
            ? 'lands'
            : null
  return {
    landTerm,
    qualifiers: landTerm ? QUALIFIERS.filter((word) => new RegExp(`\\b${word}\\b`).test(phrases)) : [],
    unceded:
      Boolean(landTerm) &&
      (/\bun-?ceded\b/.test(phrases) || /\bnever\s+(?:been\s+)?ceded\b|\bnot\s+ceded\b/.test(text)),
    ...(treaty ? { treatyName: `Treaty ${NUMBER_WORDS[treaty] ?? treaty}` } : {}),
  }
}

/** People a statement recognizes who are not named as holders of the territory it describes. */
export function isRecognitionOnlyName(name: string) {
  return /\bm[ée]tis\b|\binuit\b|\burban\b|\ball (?:first nations|indigenous)\b/i.test(name)
}

const KIND =
  /\b(?:mountain resort municipality|resort municipality|regional municipality|island municipality|district municipality|regional district|municipality|city|district|village|town|township)\b/g

/** A local government's name without its legal form: "The Corporation of the City of Nelson" is "nelson". */
export function localGovernmentPlaceName(name: string) {
  return plain(name)
    .replace(/\b(?:the )?corporation of the\b/g, ' ')
    .replace(KIND, ' ')
    .replace(/\b(?:of|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function plain(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Pairs an organization's name with a legal boundary's. Langley and North Vancouver each have a city
 * and a township or district, so where a place name repeats the legal form has to agree as well.
 */
export function findLocalGovernment<T>(name: string, all: readonly T[], nameOf: (item: T) => string): T | null {
  const place = localGovernmentPlaceName(name)
  const same = all.filter((item) => localGovernmentPlaceName(nameOf(item)) === place)
  if (same.length <= 1) return same[0] ?? null
  const full = ` ${plain(name)} `
  const forms = same.filter((item) => {
    const form = plain(nameOf(item)).match(KIND)?.[0]
    return form && full.includes(` ${form} `)
  })
  return forms.length === 1 ? forms[0] : null
}
