/**
 * The office fields a VIA report's own parts read that the FS1252 does not print: who made the maps and renders, how
 * the renders were made, and a post-harvest check's record. Save & export's *VIA report* options list the ones the
 * chosen recipe prints (`reportDetailFields`), kept on the scene with the FS1252's office information
 * (`reportMetadata`). A field left blank prints blank and is listed to complete. No DOM or network access.
 */
import type { OfficeFields } from './parts'

export type ReportDetailField = {
  key: keyof OfficeFields
  label: string
  placeholder?: string
  /** A longer text, edited in a text area. */
  long?: boolean
}

/** Each part's fields, by part id, in the order the part prints them. */
export const REPORT_DETAIL_FIELDS: Readonly<Record<string, readonly ReportDetailField[]>> = {
  'four-panel-declaration': [
    {
      key: 'renderMethod',
      label: 'How the renders were made',
      placeholder: 'e.g. ArcGIS Pro on 1 m LiDAR, rendered in a game engine',
    },
  ],
  'sign-off-mapping': [
    { key: 'mapper', label: 'Mapping and renders completed by' },
    { key: 'mapperDesignation', label: 'Their designation', placeholder: 'e.g. RFT, ADP GIS' },
  ],
  'baseline-assessment': [
    {
      key: 'referenceDocument',
      label: 'Earlier assessment, before harvest',
      placeholder: 'Who wrote it, and when',
    },
    {
      key: 'baselineChanges',
      label: 'Changes to the blocks since the earlier assessment',
      placeholder: 'e.g. the boundary was enlarged to the east, or none',
      long: true,
    },
  ],
  'harvest-confirmation': [
    { key: 'harvestCompletedOn', label: 'Date harvesting was completed', placeholder: 'e.g. 19 August 2026' },
    { key: 'harvestConfirmedBy', label: 'Completion confirmed by', placeholder: 'e.g. the licensee’s field staff' },
    {
      key: 'harvestShapeSource',
      label: 'Source of the harvested block shapes',
      placeholder: 'e.g. the final permit shape, or a traverse',
    },
  ],
}

/** The fields the recipe's parts read, each once, in the recipe's order. */
export function reportDetailFields(parts: readonly string[]): ReportDetailField[] {
  const seen = new Set<string>()
  return parts.flatMap((part) =>
    (REPORT_DETAIL_FIELDS[part] ?? []).filter((field) => !seen.has(field.key) && seen.add(field.key)),
  )
}
