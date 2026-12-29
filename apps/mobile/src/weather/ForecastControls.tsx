/**
 * The forecast's controls in the Layers sheet: on or off, the field, the model, the valid time and the opacity,
 * with GeoMet's legend and ECCC's credit. Written once with `@expo/ui`'s shared layer, like the boundary
 * controls beside it; the map's raster (`ForecastLayer`) reads the same choice.
 */
import { FieldGroup, ListItem, Picker, RNHostView, Slider, Text } from '@expo/ui'
import { Image, Text as NativeText, View } from 'react-native'
import { useState } from 'react'
import {
  FORECAST_LAYER_KEYS,
  FORECAST_LAYERS,
  FORECAST_LICENCE_URL,
  FORECAST_MODELS,
  forecastLegendUrl,
  forecastSource,
  isForecastLayerKey,
  isForecastModelKey,
  modelsFor,
  runLabel,
} from '@/lib/weather/forecastLayers'
import { BareRow } from '../components/native/BareRow'
import { InfoPopover } from '../components/native/InfoPopover'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import { chooseLayer, chooseModel, chooseOpacity, choiceModel, choiceOpacity, shownTime } from './forecastChoice'
import { forecastStore, useForecastChoice, useForecastTimes, useMinuteClock } from './useForecast'

const timeFormat = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

const links = [
  { title: 'MSC GeoMet (ECCC)', url: 'https://eccc-msc.github.io/open-data/msc-geomet/readme_en/' },
  { title: 'Open Government Licence – Canada', url: FORECAST_LICENCE_URL },
]

export function ForecastControls() {
  const theme = useTheme()
  const choice = useForecastChoice()
  const model = choiceModel(choice)
  const source = forecastSource(choice.layer, model)
  const times = useForecastTimes(source, choice.on)
  const now = useMinuteClock(choice.on && choice.time === null)
  const ready = !!source && times.layer === source.layer
  const time = ready ? shownTime(times.times, choice, now) : null
  const index = time ? times.times.indexOf(time) : 0
  const layer = FORECAST_LAYERS[choice.layer]
  const models = modelsFor(choice.layer)
  const [legendFailed, setLegendFailed] = useState<string | null>(null)
  const legend = source ? forecastLegendUrl(source) : null
  const set = forecastStore.set
  return (
    <FieldGroup.Section title="Weather forecast">
      <ListItem
        testID="forecast-toggle"
        leading={<RowIcon name={ROW_ICONS.online} />}
        trailing={choice.on ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
        supportingText={<Supporting>ECCC model forecast over the map</Supporting>}
        onPress={() => set((current) => ({ ...current, on: !current.on }))}
      >
        Forecast layer
      </ListItem>
      {choice.on ? (
        <>
          <Picker
            testID="forecast-layer"
            accessibilityLabel="Forecast field"
            selectedValue={choice.layer}
            onValueChange={(next: string) => {
              if (isForecastLayerKey(next)) set((current) => chooseLayer(current, next))
            }}
          >
            {FORECAST_LAYER_KEYS.map((key) => (
              <Picker.Item key={key} value={key} label={FORECAST_LAYERS[key].label} />
            ))}
          </Picker>
          {models.length > 1 ? (
            <BareRow inCard>
              <SegmentedPicker
                testID="forecast-model"
                label="Forecast model"
                options={models.map((key) => ({ value: key, label: FORECAST_MODELS[key].label }))}
                value={model}
                onChange={(next) => {
                  if (isForecastModelKey(next)) set((current) => chooseModel(current, next))
                }}
              />
            </BareRow>
          ) : null}
          <Text testID="forecast-time-label">
            {time
              ? timeFormat.format(Date.parse(time)) + ' · ' + runLabel(model, time, times.run)
              : times.error
                ? times.error
                : 'Reading forecast times…'}
          </Text>
          {times.times.length > 1 && ready ? (
            <Slider
              testID="forecast-time"
              min={0}
              max={times.times.length - 1}
              step={1}
              value={Math.max(0, index)}
              onValueChange={(i) => {
                const next = times.times[Math.round(i)] ?? null
                set((current) => ({ ...current, time: next }))
              }}
            />
          ) : null}
          {choice.time ? (
            <ListItem testID="forecast-now" onPress={() => set((current) => ({ ...current, time: null }))}>
              Back to now
            </ListItem>
          ) : null}
          <Text>{'Opacity ' + Math.round(choiceOpacity(choice) * 100) + '%'}</Text>
          <Slider
            testID="forecast-opacity"
            min={0}
            max={100}
            step={5}
            value={Math.round(choiceOpacity(choice) * 100)}
            onValueChange={(value) => set((current) => chooseOpacity(current, value / 100))}
          />
          {legend ? (
            <>
              <RNHostView matchContents={{ vertical: true }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 }}>
                  {legendFailed === legend ? (
                    <NativeText style={{ color: theme.secondaryLabel, fontSize: 12 }}>
                      The legend did not load.
                    </NativeText>
                  ) : (
                    <Image
                      testID="forecast-legend"
                      accessibilityLabel={layer.label + ' legend, ' + layer.unit}
                      source={{ uri: legend }}
                      resizeMode="contain"
                      // GeoMet's legends are white-backed PNGs of about 110 by 410 pixels.
                      style={{ width: 84, height: 240, borderRadius: 6, backgroundColor: '#ffffff' }}
                      onError={() => setLegendFailed(legend)}
                    />
                  )}
                  <View style={{ flex: 1, gap: 6 }}>
                    <NativeText style={{ color: theme.label, fontSize: 13 }}>{layer.description}</NativeText>
                    {layer.note ? (
                      <NativeText style={{ color: theme.secondaryLabel, fontSize: 12 }}>{layer.note}</NativeText>
                    ) : null}
                    {source?.experimental ? (
                      <NativeText style={{ color: theme.secondaryLabel, fontSize: 12 }}>
                        GeoMet marks this model’s layer experimental.
                      </NativeText>
                    ) : null}
                  </View>
                </View>
              </RNHostView>
              {/* Its own row at the card's width. The text shrinks (`flexShrink`) rather than taking `flex: 1`: in a
                  hosted row, `flex: 1` text was laid out on one line past the card, hiding the info button. */}
              <RNHostView matchContents={{ vertical: true }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <NativeText style={{ flexGrow: 1, flexShrink: 1, color: theme.secondaryLabel, fontSize: 12 }}>
                    {FORECAST_MODELS[model].description}
                  </NativeText>
                  <InfoPopover
                    label="Forecast source"
                    description="Forecast rasters from Environment and Climate Change Canada's MSC GeoMet, under the Open Government Licence – Canada. A model forecast, not an observation."
                    links={links}
                  />
                </View>
              </RNHostView>
            </>
          ) : null}
        </>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          Environment and Climate Change Canada (MSC GeoMet), Open Government Licence – Canada. Needs a connection.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
