/**
 * The import mapping as it is kept (`ImportMapping`, `SavedMapping`) and read back from this browser,
 * apart from `importMapping.ts` because it needs no file: the designer's saved-mappings atom
 * (`state/preferences.ts`) reads it, and is portable (`docs/state-atoms.md`). `importMapping.ts`
 * re-exports all of it.
 */
import { list, object, optional, text as textField, type JsonObject } from '@/lib/jsonGuards'

/**
 * How a GIS layer's attributes become what the road designer keeps, chosen in the import's mapping
 * step (guide `exports-and-project-files.md`, **Mapping a layer's fields**). It reads attributes
 * only, never geometry, and keeps every source attribute as read. A target the project has no place
 * for is not offered: a proposed road keeps a name and nothing else, a planned block also its
 * opening ID and, for rows the file calls harvested, its status and year.
 */
export interface ImportMapping {
  /** Fields tried in order for a feature's name: the first that is not blank names it. */
  nameFields: string[]
  /** Where every name field is blank, the feature is numbered within this field's value ("Saxton 3"). */
  groupField: string | null
  /** Only rows whose value of `field` is listed are imported ('' for blank). Absent keeps every row. */
  keep?: { field: string; values: string[] }
  /** Planned blocks: rows whose value of `field` is listed are past harvests; the rest are proposed. */
  status?: { field: string; harvested: string[] }
  /** Planned blocks: the year a row marked harvested was harvested. */
  yearField?: string | null
  /** Planned blocks: the RESULTS opening ID. */
  openingIdField?: string | null
}

export interface SavedMapping {
  /** Role, shape and the file's field names (`mappingKey`). */
  key: string
  /** The file it was saved from, for the person to recognise. */
  fileName: string
  mapping: ImportMapping
  savedAt: string
  usedAt: string
}

const fieldName = (value: unknown, label: string) => textField(value, label, 200)
const nullableField = (value: unknown, label: string) => (value === null ? null : fieldName(value, label))

export function parseImportMapping(raw: unknown): ImportMapping {
  const r = object(raw, 'Import mapping')
  const mapping: ImportMapping = {
    nameFields: list(r.nameFields, 'Name fields', 5).map((value) => fieldName(value, 'Name field')),
    groupField: r.groupField == null ? null : fieldName(r.groupField, 'Group field'),
  }
  const status = optional(r, 'status', (value) => {
    const s = object(value, 'Status mapping')
    return {
      field: fieldName(s.field, 'Status field'),
      harvested: list(s.harvested, 'Harvested values', 200).map((v) => (typeof v === 'string' ? v : '')),
    }
  })
  if (status) mapping.status = status
  const yearField = optional(r, 'yearField', (value) => nullableField(value, 'Year field'))
  if (yearField !== undefined) mapping.yearField = yearField
  const openingIdField = optional(r, 'openingIdField', (value) => nullableField(value, 'Opening ID field'))
  if (openingIdField !== undefined) mapping.openingIdField = openingIdField
  return mapping
}

/** Saved mappings as this browser stores them; an entry that does not read is left out, never repaired. */
export function parseSavedMappings(raw: unknown): SavedMapping[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    try {
      const e = object(entry, 'Saved mapping') as JsonObject
      return [
        {
          key: textField(e.key, 'Mapping key', 20_000),
          fileName: textField(e.fileName, 'File name', 500),
          mapping: parseImportMapping(e.mapping),
          savedAt: textField(e.savedAt, 'Saved at', 40),
          usedAt: textField(e.usedAt, 'Used at', 40),
        },
      ]
    } catch {
      return []
    }
  })
}
