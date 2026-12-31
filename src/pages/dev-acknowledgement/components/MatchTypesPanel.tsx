import { DisclosureCard } from '@/components/ui/disclosure'
import { CheckboxField } from '@/components/ui/form-field'
import type { MatchType } from '../types'

const MATCH_TYPES: ReadonlyArray<[MatchType, string, string]> = [
  ['place', 'Named places', 'Campuses, institutes and facilities with a reviewed record. Tried first.'],
  [
    'municipality',
    'Municipality and regional district',
    'Reviewed city records and the published acknowledgment of the local government whose boundary the point is in.',
  ],
  ['boundary', 'Reference areas', 'Wider reviewed areas. Always context to review, never selected for you.'],
]

export function MatchTypesPanel({
  enabledMatchTypes,
  onToggle,
}: {
  enabledMatchTypes: Record<MatchType, boolean>
  onToggle: (matchType: MatchType) => void
}) {
  const on = MATCH_TYPES.filter(([type]) => enabledMatchTypes[type]).length
  return (
    <DisclosureCard title="How places are matched" summary={`${on} of ${MATCH_TYPES.length} on`}>
      {MATCH_TYPES.map(([type, label, description]) => (
        <CheckboxField
          key={type}
          label={label}
          description={description}
          checked={enabledMatchTypes[type]}
          onCheckedChange={() => onToggle(type)}
        />
      ))}
    </DisclosureCard>
  )
}
