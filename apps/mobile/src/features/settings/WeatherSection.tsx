import { FieldGroup, Text } from '@expo/ui'
import { BareRow } from '../../components/native/BareRow'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'
import { TEMPERATURE_DISPLAY_LABELS, TEMPERATURE_DISPLAYS, type TemperatureDisplay } from '@/lib/weather/forecastUnits'

const choices = TEMPERATURE_DISPLAYS.map((value) => ({ value, label: TEMPERATURE_DISPLAY_LABELS[value] }))

interface Props {
  value: TemperatureDisplay
  onChange(value: TemperatureDisplay): void
}

/** Which temperature Field's weather leads with: the air's, or how cold or hot it feels. */
export function WeatherSection({ value, onChange }: Props) {
  return (
    <FieldGroup.Section title="Weather">
      <BareRow>
        <SegmentedPicker
          testID="settings-temperature-display"
          label="Temperature shown"
          options={choices}
          value={value}
          onChange={onChange}
        />
      </BareRow>
      <FieldGroup.SectionFooter>
        <Text>
          Feels like is the model’s apparent temperature, which counts the wind and humidity. The other one is still
          shown beside it.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
