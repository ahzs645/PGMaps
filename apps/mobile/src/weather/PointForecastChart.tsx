import { ShareFigure } from '../widgets/ShareFigure'
import { forecastFigure } from '@/lib/mapApps/seriesFigure'
/**
 * An hourly forecast chart for a map point in Field: temperature and feels-like, precipitation, snowfall, wind and
 * the freezing level for the coming days, from the model the reader picks (Open-Meteo, CC BY 4.0). The chart is the
 * web's own (`WeatherChart`) in an Expo DOM view, like the trail profile; the request, the picker and the credit
 * stay native. The point is the map point rounded to two decimals, never a GPS fix.
 */
import { FieldGroup, ListItem, Picker, RNHostView, Text } from '@expo/ui'
import { useState } from 'react'
import { Text as NativeText, View } from 'react-native'
import {
  DEFAULT_POINT_MODEL,
  isPointModelKey,
  POINT_FORECAST_CREDIT,
  POINT_MODELS,
  pointForecastUrl,
  readPointForecast,
  type PointForecast,
  type PointModelKey,
} from '@/lib/weather/pointForecast'
import { InfoPopover } from '../components/native/InfoPopover'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import type { Reader } from '../maps/source'
import { useRead } from '../tools/controls'
import WeatherChartDOM from '../widgets/WeatherChartDOM'
import { useTemperatureDisplay } from './temperatureDisplay'

const links = [
  { title: POINT_FORECAST_CREDIT.label, url: POINT_FORECAST_CREDIT.url },
  { title: POINT_FORECAST_CREDIT.licence, url: POINT_FORECAST_CREDIT.licenceUrl },
]

/** The URL carries the model, so the read is keyed by it alone. */
async function load(reader: Reader, url: string) {
  // Hermes' URL has no searchParams.
  const model = /[?&]models=([^&]+)/.exec(url)?.[1]
  return readPointForecast(await reader.json(url), isPointModelKey(model) ? model : DEFAULT_POINT_MODEL)
}

/** The DOM view's height: the chart's panels (`WeatherChart`) at the phone's width, with its header and key. */
function chartHeight(forecast: PointForecast) {
  const panels = 3 + (forecast.hasFreezingLevel ? 1 : 0) + (forecast.hours.some((h) => (h.snowfall ?? 0) > 0) ? 1 : 0)
  return Math.round((panels * 74 + 8) * 1.12 + 56)
}

/** Read only once the reader opens it, so a trail sheet asks Open-Meteo for no more than its summary. */
export function PointForecastChart({ at }: { at: readonly [number, number] }) {
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <FieldGroup.Section>
        <ListItem
          testID="point-forecast-open"
          leading={<RowIcon name={ROW_ICONS.online} />}
          supportingText={<Supporting>Temperature, precipitation, wind and freezing level</Supporting>}
          onPress={() => setOpen(true)}
        >
          Hourly forecast chart
        </ListItem>
      </FieldGroup.Section>
    )
  return <OpenChart at={at} />
}

function OpenChart({ at }: { at: readonly [number, number] }) {
  const theme = useTheme()
  const display = useTemperatureDisplay()
  const [model, setModel] = useState<PointModelKey>(DEFAULT_POINT_MODEL)
  const { value, status } = useRead(pointForecastUrl(at, model), load)
  const description = POINT_MODELS.find((item) => item.key === model)?.description ?? ''
  return (
    <FieldGroup.Section title="Hourly forecast">
      <Picker
        testID="point-forecast-model"
        accessibilityLabel="Forecast model"
        selectedValue={model}
        onValueChange={(next: string) => {
          if (isPointModelKey(next)) setModel(next)
        }}
      >
        {POINT_MODELS.map((item) => (
          <Picker.Item key={item.key} value={item.key} label={item.label} />
        ))}
      </Picker>
      <RNHostView matchContents={{ vertical: true }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {/* Shrinks rather than `flex: 1`: in a hosted row, `flex: 1` text stays on one line past the card. */}
          <NativeText style={{ flexGrow: 1, flexShrink: 1, fontSize: 12, color: theme.secondaryLabel }}>
            {description}
          </NativeText>
          <InfoPopover
            label="Hourly forecast source"
            description="Model forecast for the map point, rounded to about a kilometre. Precipitation is rain and snow as water per hour; snowfall is centimetres of snow."
            links={links}
          />
        </View>
      </RNHostView>
      {value ? (
        <>
          <RNHostView matchContents={{ vertical: true }}>
            <View testID="point-forecast-chart" style={{ paddingVertical: 2 }}>
              <WeatherChartDOM
                forecast={value}
                display={display}
                dark={theme.dark}
                dom={{
                  style: { height: chartHeight(value), width: '100%', backgroundColor: 'transparent' },
                  scrollEnabled: false,
                  nestedScrollEnabled: true,
                  bounces: false,
                  unstable_useExpoModulesBridge: false,
                }}
              />
            </View>
          </RNHostView>
          <ShareFigure build={() => forecastFigure(value)} />
        </>
      ) : (
        status
      )}
      <FieldGroup.SectionFooter>
        <Text>{POINT_FORECAST_CREDIT.label + ', ' + POINT_FORECAST_CREDIT.licence + '.'}</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
