import { FieldGroup, ListItem, Picker } from '@expo/ui'
import {
  CONDITION_CLOUDS,
  CONDITION_TIMES,
  CONDITION_VISIBILITY,
  CONDITION_WEATHER,
  STATED_SUNS,
  sunKey,
  sunFromKey,
  type Conditions,
} from '@/lib/engines/conditions'
import { RIDE_DEFAULT_CONDITIONS, RIDE_OWN_LIGHT } from '@/pages/dev-ski-hills/rideEngines'

export type WeatherSettings = { conditions: Conditions; changeConditions(next: Conditions): void }
export type RideSettings = WeatherSettings & { preferEngine: boolean }

const lights = [
  { value: 'now', label: 'Now' },
  { value: 'page', label: RIDE_OWN_LIGHT },
  ...CONDITION_TIMES.map(({ value, label }) => ({ value: 'clock:' + value, label })),
  ...Object.entries(STATED_SUNS).map(([id, entry]) => ({ value: 'stated:' + id, label: entry.label })),
]
const visibility = [
  ...CONDITION_VISIBILITY,
  { value: RIDE_DEFAULT_CONDITIONS.visibilityKm, label: RIDE_DEFAULT_CONDITIONS.visibilityKm + ' km (default)' },
].sort((a, b) => b.value - a.value)

export function RideWeather({ conditions, changeConditions }: WeatherSettings) {
  const set = (patch: Partial<Conditions>) => changeConditions({ ...conditions, ...patch })
  return (
    <FieldGroup.Section title="Ride light and weather">
      <Picker
        testID="ride-light"
        accessibilityLabel="Light"
        selectedValue={sunKey(conditions.sun)}
        onValueChange={(key: string) => set({ sun: sunFromKey(key) })}
      >
        {lights.map(({ value, label }) => (
          <Picker.Item key={value} value={value} label={'Light · ' + label} />
        ))}
      </Picker>
      <Picker
        testID="ride-weather"
        accessibilityLabel="Weather"
        selectedValue={conditions.weather}
        onValueChange={(weather: Conditions['weather']) => set({ weather })}
      >
        {CONDITION_WEATHER.map(({ id, label }) => (
          <Picker.Item key={id} value={id} label={'Weather · ' + label} />
        ))}
      </Picker>
      {conditions.weather === 'clear' && (
        <Picker
          accessibilityLabel="Clouds"
          selectedValue={conditions.cloudCover}
          onValueChange={(cloudCover: number) => set({ cloudCover })}
        >
          {CONDITION_CLOUDS.map(({ value, label }) => (
            <Picker.Item key={value} value={value} label={'Clouds · ' + label} />
          ))}
        </Picker>
      )}
      <Picker
        accessibilityLabel="Visibility"
        selectedValue={conditions.visibilityKm}
        onValueChange={(visibilityKm: number) => set({ visibilityKm })}
      >
        {visibility.map(({ value, label }) => (
          <Picker.Item key={value} value={value} label={'Visibility · ' + label} />
        ))}
      </Picker>
      <ListItem onPress={() => changeConditions(RIDE_DEFAULT_CONDITIONS)}>Reset light and weather</ListItem>
    </FieldGroup.Section>
  )
}
