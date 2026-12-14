import { BareRow } from '../../components/native/BareRow'
import { FieldGroup, Text } from '@expo/ui'
import { mapAppearances, type MapAppearance } from '../../basemap/styles'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'

interface Props {
  value: MapAppearance
  onChange(value: MapAppearance): void
  fixedMap: boolean
}

export function MapAppearanceSection({ value, onChange, fixedMap }: Props) {
  return (
    <FieldGroup.Section title="Map appearance">
      <BareRow>
        <SegmentedPicker label="Map appearance" options={mapAppearances} value={value} onChange={onChange} />
      </BareRow>
      {fixedMap ? (
        <FieldGroup.SectionFooter>
          <Text>Only Streets follows this choice. Imagery, terrain and imported maps keep their original colours.</Text>
        </FieldGroup.SectionFooter>
      ) : null}
    </FieldGroup.Section>
  )
}
