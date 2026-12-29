import type { BoundarySource, RegionLevel } from './types'

export interface BoundarySearchRecord {
  id: string
  source: BoundarySource
  sourceLabel: string
  group: string
  level: RegionLevel
  levelLabel: string
  code: string
  name: string
  bounds: [number, number, number, number]
  fields: Array<[string, string]>
  searchText: string
}

export interface BoundarySearchFilters {
  group?: string
  source?: BoundarySource
  level?: RegionLevel
  match?: BoundarySearchMatchMode
}

export type BoundarySearchMatchMode = 'contains' | 'startsWith' | 'exact'

export interface BoundarySearchMatch {
  record: BoundarySearchRecord
  matchedField: [string, string] | null
}

export function normalizeBoundarySearchText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function searchableValues(record: BoundarySearchRecord) {
  return [record.name, record.code, ...record.fields.map(([, value]) => value)]
    .map(normalizeBoundarySearchText)
    .filter(Boolean)
}

function valueMatches(value: string, normalizedQuery: string, mode: BoundarySearchMatchMode) {
  if (mode === 'exact') return value === normalizedQuery
  if (mode === 'startsWith') return value.startsWith(normalizedQuery)
  return value.includes(normalizedQuery)
}

function matchedField(
  record: BoundarySearchRecord,
  normalizedQuery: string,
  tokens: string[],
  mode: BoundarySearchMatchMode,
) {
  if (mode !== 'contains') {
    return (
      record.fields.find(([, value]) => valueMatches(normalizeBoundarySearchText(value), normalizedQuery, mode)) ?? null
    )
  }
  const direct = record.fields.find(([key, value]) =>
    normalizeBoundarySearchText(`${key} ${value}`).includes(normalizedQuery),
  )
  if (direct) return direct
  return (
    record.fields.find(([key, value]) => {
      const fieldText = normalizeBoundarySearchText(`${key} ${value}`)
      return tokens.every((token) => fieldText.includes(token))
    }) ?? null
  )
}

function recordScore(record: BoundarySearchRecord, normalizedQuery: string) {
  const name = normalizeBoundarySearchText(record.name)
  const code = normalizeBoundarySearchText(record.code)
  if (code === normalizedQuery) return 0
  if (name === normalizedQuery) return 1
  if (name.startsWith(normalizedQuery)) return 2
  if (name.split(' ').some((word) => word.startsWith(normalizedQuery))) return 3
  if (code.startsWith(normalizedQuery)) return 4
  return 5
}

/** The records a search finds, best first. */
function rankBoundaries(
  records: readonly BoundarySearchRecord[],
  query: string,
  filters: BoundarySearchFilters,
): BoundarySearchRecord[] {
  const normalizedQuery = normalizeBoundarySearchText(query)
  const tokens = normalizedQuery.split(' ').filter(Boolean)
  if (tokens.length === 0) return []
  const matchMode = filters.match ?? 'contains'

  return records
    .filter(
      (record) =>
        (!filters.group || record.group === filters.group) &&
        (!filters.source || record.source === filters.source) &&
        (!filters.level || record.level === filters.level) &&
        (matchMode === 'contains'
          ? tokens.every((token) => record.searchText.includes(token))
          : searchableValues(record).some((value) => valueMatches(value, normalizedQuery, matchMode))),
    )
    .map((record) => ({ record, score: recordScore(record, normalizedQuery) }))
    .sort(
      (a, b) =>
        a.score - b.score || a.record.name.localeCompare(b.record.name) || a.record.code.localeCompare(b.record.code),
    )
    .map(({ record }) => record)
}

/** Which field of each record the query is in. Costly, so only for the records shown. */
function withMatchedFields(
  records: BoundarySearchRecord[],
  query: string,
  mode: BoundarySearchMatchMode = 'contains',
): BoundarySearchMatch[] {
  const normalizedQuery = normalizeBoundarySearchText(query)
  const tokens = normalizedQuery.split(' ').filter(Boolean)
  return records.map((record) => ({ record, matchedField: matchedField(record, normalizedQuery, tokens, mode) }))
}

export function searchBoundaryCatalog(
  records: BoundarySearchRecord[],
  query: string,
  filters: BoundarySearchFilters = {},
  limit = 80,
): BoundarySearchMatch[] {
  return withMatchedFields(rankBoundaries(records, query, filters).slice(0, limit), query, filters.match)
}

/** One kind of area the catalogue holds: what the filters offer. */
export type BoundaryFacet = Pick<BoundarySearchRecord, 'group' | 'source' | 'sourceLabel' | 'level' | 'levelLabel'>

/** What drawing and framing a found area needs, without its text. */
export type BoundaryTarget = Pick<BoundarySearchRecord, 'id' | 'source' | 'level' | 'bounds'>

export interface BoundarySearchPage {
  total: number
  page: number
  pageCount: number
  /** The layers all the matches are in, not only this page's. */
  layers: Array<Pick<BoundarySearchRecord, 'source' | 'level'>>
  items: BoundarySearchMatch[]
}

const distinct = <T>(items: readonly T[], key: (item: T) => string): T[] => [
  ...new Map(items.map((item) => [key(item), item])).values(),
]
const layerKey = ({ source, level }: Pick<BoundarySearchRecord, 'source' | 'level'>) => `${source}:${level}`

/** The search over a loaded catalogue. The last ranking is kept, so turning a page does not search again. */
export function createBoundarySearch(records: readonly BoundarySearchRecord[]) {
  let last: { key: string; found: BoundarySearchRecord[] } | null = null
  const ranked = (query: string, filters: BoundarySearchFilters) => {
    const key = JSON.stringify([normalizeBoundarySearchText(query), filters])
    if (last?.key !== key) last = { key, found: rankBoundaries(records, query, filters) }
    return last.found
  }
  return {
    facets: distinct(records, layerKey).map(
      ({ group, source, sourceLabel, level, levelLabel }): BoundaryFacet => ({
        group,
        source,
        sourceLabel,
        level,
        levelLabel,
      }),
    ),
    page(query: string, filters: BoundarySearchFilters, page: number, pageSize: number): BoundarySearchPage {
      const found = ranked(query, filters)
      const pageCount = Math.max(1, Math.ceil(found.length / pageSize))
      const shown = Math.max(0, Math.min(page, pageCount - 1))
      return {
        total: found.length,
        page: shown,
        pageCount,
        layers: distinct(found, layerKey).map(({ source, level }) => ({ source, level })),
        items: withMatchedFields(found.slice(shown * pageSize, (shown + 1) * pageSize), query, filters.match),
      }
    },
    targets: (query: string, filters: BoundarySearchFilters): BoundaryTarget[] =>
      ranked(query, filters).map(({ id, source, level, bounds }) => ({ id, source, level, bounds })),
  }
}
