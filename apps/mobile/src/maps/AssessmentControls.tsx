import { FieldGroup, Picker } from '@expo/ui'
import { CATEGORY_LABELS, COLOR_METRICS } from '@/maps/bcassessment/constants'
import type { ColorMetric, PropertyCategory } from '@/maps/bcassessment/types'
import { CategoryFilter } from './CategoryFilter'
import type { Workspace } from './useMapWorkspace'

export function AssessmentControls({ w }: { w: Workspace }) {
  const state = w.extras.categories
  if (!state) return null
  const choice = w.colourChoice?.kind === 'assessment' ? w.colourChoice : undefined
  return (
    <>
      <FieldGroup.Section title="Colour parcels by">
        <Picker
          testID="assessment-metric"
          accessibilityLabel="Colour parcels by"
          selectedValue={choice?.metric ?? 'totalAssessed'}
          onValueChange={(metric: ColorMetric) =>
            w.setMapChoice(
              metric === 'totalAssessed' && !choice?.year ? undefined : { ...choice, kind: 'assessment', metric },
            )
          }
        >
          {COLOR_METRICS.map(({ value, label }) => (
            <Picker.Item key={value} value={value} label={label} />
          ))}
        </Picker>
      </FieldGroup.Section>
      <CategoryFilter
        id="assessment"
        title="Property category"
        state={state}
        label={(key) => CATEGORY_LABELS[key as PropertyCategory]}
        footer={w.results.length.toLocaleString() + ' parcels match.'}
      />
    </>
  )
}
