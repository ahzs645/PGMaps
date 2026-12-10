import type { PitCheck, PitCheckContext } from './types'

const ownership = [
  { value: 'private', label: 'Private land' },
  { value: 'crown', label: 'Provincial Crown land' },
  { value: 'mixed', label: 'Multiple land statuses' },
  { value: 'other', label: 'Another documented status' },
]

/** A reviewer can identify surface status only with a supporting title or Crown land record. */
export function surfaceOwnership(context: PitCheckContext, reference?: string): PitCheck {
  const selected = ownership.find((o) => o.value === context.answers['surface-ownership'])
  const detail = !selected
    ? 'Ownership requires title evidence. Map overlaps alone leave it open.'
    : reference?.trim()
      ? `The reviewer recorded “${selected.label}” for this footprint and supplied a land status reference. Check its date, boundaries, estates and reservations.`
      : `The reviewer entered “${selected.label}”. Ownership remains open until the land status record covering this footprint is identified.`
  return {
    id: 'surface-status',
    title: 'Surface ownership',
    status: selected && reference?.trim() ? 'review' : 'unknown',
    detail,
    sources: [
      { label: 'LTSA title searches', url: 'https://ltsa.ca/property-owners/how-can-i/search-for-a-title/' },
      { label: 'BC Crown land registry (GATOR)', url: 'https://a100.gov.bc.ca/pub/gator/' },
    ],
    inputs: [
      {
        id: 'surface-ownership',
        label: 'Surface status shown by title or Crown land records',
        type: 'choice',
        options: ownership,
      },
    ],
    ...(selected
      ? {
          record: {
            id: 'surface-status',
            request: 'Title or Crown land record supporting the stated ownership across this footprint',
          },
        }
      : {}),
  }
}
