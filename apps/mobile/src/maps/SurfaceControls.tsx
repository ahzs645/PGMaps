import { FieldGroup, Picker, Switch, Text } from '@expo/ui'
import { useMemo } from 'react'
import {
  SURFACE_CREDIT,
  SURFACE_NOTE,
  SURFACE_OPACITIES,
  surfaceDates,
  surfaceOptions,
} from '@/maps/pgdata/surfaceTemperature'
import type { useSurface } from './useSurface'

export function SurfaceControls({
  state: { choice, change, pending, shown },
}: {
  state: NonNullable<ReturnType<typeof useSurface>>
}) {
  const dates = useMemo(() => surfaceDates(), [])
  const { year, years, periods, inYear } = useMemo(() => surfaceOptions(choice.date, dates), [choice.date, dates])
  return (
    <FieldGroup.Section title="Satellite temperature">
      <Switch
        testID="surface-temperature"
        label="Daytime surface temperature"
        value={choice.enabled}
        onValueChange={(enabled) => change({ ...choice, enabled })}
      />
      {choice.enabled ? (
        <>
          <Picker
            testID="surface-year"
            accessibilityLabel="Year"
            selectedValue={year}
            onValueChange={(value: string) => {
              change({ ...choice, date: inYear(value) })
            }}
          >
            {years.map(({ value, label }) => (
              <Picker.Item key={value} label={label} value={value} />
            ))}
          </Picker>
          <Picker
            testID="surface-period"
            accessibilityLabel="Warm-season period"
            selectedValue={choice.date}
            onValueChange={(date: string) => change({ ...choice, date })}
          >
            {periods.map(({ value, label }) => (
              <Picker.Item key={value} value={value} label={label} />
            ))}
          </Picker>
          <Picker
            testID="surface-opacity"
            accessibilityLabel="Temperature opacity"
            selectedValue={choice.opacity}
            onValueChange={(opacity: number) => change({ ...choice, opacity })}
          >
            {SURFACE_OPACITIES.map((o) => (
              <Picker.Item key={o} value={o} label={'Opacity · ' + o + '%'} />
            ))}
          </Picker>
          {pending ? <Text>{shown ? 'Loading… Showing ' + shown : 'Loading surface temperature…'}</Text> : null}
        </>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>{SURFACE_NOTE + ' ' + SURFACE_CREDIT}</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
