import { fromBase64Url, toBase64Url } from '@/lib/bytes'

/*
 * An index made in the Index Lab, handed to another page: its scores by area, packed into the page's link, with the
 * way back to the equation. The page keeps no copy and the lab needs none, so a shared link shows what its sender saw.
 */

/** Scores by area. `low` counts the lowest scores for the most. */
export type AreaScores = {
  title: string
  level: 'da' | 'db'
  /** 0 to 100, in the order of the page's areas; null where the index has none. */
  scores: (number | null)[]
  low: boolean
  /** The Index Lab's own address for the equation, without the leading question mark. */
  lab: string
}

/** The URL parameters an index is held in. */
export const AREA_SCORE_PARAMS = ['index', 'indexTitle', 'indexLab', 'indexLow'] as const
type Params = Record<(typeof AREA_SCORE_PARAMS)[number], string | null>
export const NO_AREA_SCORES: Params = { index: null, indexTitle: null, indexLab: null, indexLow: null }

const NONE = 255
const STEPS = 250

export function writeAreaScores({ title, level, scores, low, lab }: AreaScores): Params {
  const bytes = Uint8Array.from(scores, (score) =>
    score === null || !Number.isFinite(score) ? NONE : Math.round((Math.min(100, Math.max(0, score)) / 100) * STEPS),
  )
  return {
    index: `${level}.${toBase64Url(bytes)}`,
    indexTitle: title.slice(0, 80),
    indexLab: lab,
    indexLow: low ? '1' : null,
  }
}

/** Null without an index, or with one made for other areas than the page's `counts`. */
export function readAreaScores(
  params: Pick<URLSearchParams, 'get'>,
  counts: Record<AreaScores['level'], number>,
): AreaScores | null {
  const [, level, packed] = /^(da|db)\.([\w-]+)$/.exec(params.get('index') ?? '') ?? []
  if (level !== 'da' && level !== 'db') return null
  let bytes: Uint8Array
  try {
    bytes = fromBase64Url(packed)
  } catch {
    return null
  }
  if (bytes.length !== counts[level]) return null
  return {
    title: params.get('indexTitle')?.slice(0, 80) || 'An index',
    level,
    scores: Array.from(bytes, (byte) => (byte > STEPS ? null : (byte / STEPS) * 100)),
    low: params.get('indexLow') === '1',
    lab: params.get('indexLab') ?? '',
  }
}

/** A page that can use an index, for the labs to offer. `areas` is a published area measures file with its areas. */
export type AreaScoreUse = { id: string; label: string; page: string; areas: string }

export const AREA_SCORE_USES: AreaScoreUse[] = [
  {
    id: 'cityLinks',
    label: 'Order cycle links by this index',
    page: '/dev/access?view=build',
    areas: '/data/city-access/prince-george-areas.json',
  },
]

/** The page's address holding the index. */
export function areaScoreHref(use: AreaScoreUse, scores: AreaScores): string {
  const [path, query] = use.page.split('?')
  const params = new URLSearchParams(query)
  for (const [key, value] of Object.entries(writeAreaScores(scores))) if (value) params.set(key, value)
  return `${path}?${params}`
}
