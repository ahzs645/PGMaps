import { publishedIndexFields, type PublishedIndexRelease } from '../constants/publishedIndexMetrics'

/** Published values by region code: metric key to value, null where the release has none. */
export type PublishedIndexRows = ReadonlyMap<string, Readonly<Record<string, number | null>>>

/**
 * The province's regional-district abbreviations (the Lab's region codes) by the census division the
 * economic profiles are keyed on. Northern Rockies (5959) is a regional municipality with no polygon
 * in the province's regional-district file, so it has no entry and joins nothing.
 */
const REGIONAL_DISTRICT_BY_CENSUS_DIVISION: Readonly<Record<string, string>> = {
  '5901': 'RDEK',
  '5903': 'RDCK',
  '5905': 'RDKB',
  '5907': 'RDOS',
  '5909': 'FVRD',
  '5915': 'MVRD',
  '5917': 'CAPRD',
  '5919': 'CVRD',
  '5921': 'RDN',
  '5923': 'RDAC',
  '5924': 'STRD',
  '5926': 'CMXRD',
  '5927': 'qRD',
  '5929': 'SCRD',
  '5931': 'SLRD',
  '5933': 'TNRD',
  '5935': 'RDCO',
  '5937': 'RDNO',
  '5939': 'CSRD',
  '5941': 'CRD',
  '5943': 'RDMW',
  '5945': 'CCRD',
  '5947': 'NCRD',
  '5949': 'RDKS',
  '5951': 'RDBN',
  '5953': 'RDFFG',
  '5955': 'PRRD',
  '5957': 'Stikine Region',
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/**
 * A release's values by region code. A value the publisher withheld or did not report stays null: it
 * never becomes a zero. Anything malformed is skipped rather than guessed.
 */
export function parsePublishedIndexRelease(release: PublishedIndexRelease, payload: unknown): PublishedIndexRows {
  const rows = new Map<string, Record<string, number | null>>()
  const document = asRecord(payload)
  const fields = publishedIndexFields(release)

  if (release === 'mhccaCvi') {
    if (document.schemaVersion !== 2 || !Array.isArray(document.rows)) return rows
    for (const entry of document.rows) {
      const row = asRecord(entry)
      if (typeof row.fsa !== 'string') continue
      const scores = asRecord(row.scores)
      rows.set(row.fsa, Object.fromEntries(fields.map(({ metric, field }) => [metric, finite(scores[field])])))
    }
    return rows
  }

  if (!Array.isArray(document.records)) return rows
  for (const entry of document.records) {
    const record = asRecord(entry)
    const code = REGIONAL_DISTRICT_BY_CENSUS_DIVISION[String(record.id)]
    if (!code) continue
    rows.set(
      code,
      Object.fromEntries(
        fields.map(({ metric, field }) => [
          metric,
          record[`${field}_status`] === 'reported' ? finite(record[field]) : null,
        ]),
      ),
    )
  }
  return rows
}
