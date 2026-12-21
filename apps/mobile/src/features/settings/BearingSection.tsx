import { BareRow } from '../../components/native/BareRow'
import { FieldGroup, Text } from '@expo/ui'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'
import type { BearingReference } from '../../location/compass'

const references = [
  { value: 'true', label: 'True north' },
  { value: 'magnetic', label: 'Magnetic north' },
] as const satisfies readonly { value: BearingReference; label: string }[]

interface Props {
  value: BearingReference
  onChange(value: BearingReference): void
  /** The declination where the phone is ("16.2° E"), when there is a position. */
  declination?: string
}

/** Which north Field's bearings and heading are read from. */
export function BearingSection({ value, onChange, declination }: Props) {
  return (
    <FieldGroup.Section title="Bearings">
      <BareRow>
        <SegmentedPicker label="Bearings" options={references} value={value} onChange={onChange} />
      </BareRow>
      {value === 'magnetic' ? (
        <FieldGroup.SectionFooter>
          <Text>
            {declination
              ? `Local declination is ${declination} (WMM 2025). The map keeps its orientation.`
              : 'Magnetic bearings use local declination (WMM 2025). The map keeps its orientation.'}
          </Text>
        </FieldGroup.SectionFooter>
      ) : null}
    </FieldGroup.Section>
  )
}
