import { BareRow } from '../../components/native/BareRow'
import { FieldGroup, Text } from '@expo/ui'
import { mapAppearances, type MapAppearance } from '../../basemap/styles'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'

interface Props {
  value: MapAppearance
  onChange(value: MapAppearance): void
  fixedMap?: boolean
  title?: 'Map appearance' | 'App appearance'
}

export function MapAppearanceSection({ value, onChange, fixedMap, title = 'Map appearance' }: Props) {
  return (
    <FieldGroup.Section title={title}>
      <BareRow>
        <SegmentedPicker label={title} options={mapAppearances} value={value} onChange={onChange} />
      </BareRow>
      {fixedMap ? (
        <FieldGroup.SectionFooter>
          <Text>Only Streets follows this choice. Imagery, terrain and imported maps keep their original colours.</Text>
        </FieldGroup.SectionFooter>
      ) : null}
    </FieldGroup.Section>
  )
}
