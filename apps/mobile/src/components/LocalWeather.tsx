import { FieldGroup, RNHostView } from '@expo/ui'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { Text, View } from 'react-native'
import {
  createForecastReader,
  forecastUrl,
  weatherLines,
  weatherLocation,
  weatherUnavailable,
  weatherCredit,
  weatherColors,
  type WeatherIcon,
  type LocalWeatherProps,
} from '@/lib/mapApps/localWeather'
import { InfoPopover } from './native/InfoPopover'
import { useTheme } from './theme'
import type { Reader } from '../maps/source'
import { useRead } from '../tools/controls'
import { useTemperatureDisplay } from '../weather/temperatureDisplay'
import { PointForecastChart } from '../weather/PointForecastChart'

const read = createForecastReader()
async function forecast(reader: Reader, url: string) {
  try {
    return await read(url, Date.now(), () => reader.json(url))
  } catch {
    throw Error(weatherUnavailable)
  }
}

const symbols: Record<WeatherIcon, SymbolViewProps['name']> = {
  sun: { ios: 'sun.max.fill', android: 'sunny' },
  moon: { ios: 'moon.stars.fill', android: 'moon_stars' },
  partly: { ios: 'cloud.sun.fill', android: 'partly_cloudy_day' },
  nightCloud: { ios: 'cloud.moon.fill', android: 'partly_cloudy_night' },
  cloud: { ios: 'cloud.fill', android: 'cloud' },
  fog: { ios: 'cloud.fog.fill', android: 'foggy' },
  drizzle: { ios: 'cloud.drizzle.fill', android: 'rainy_light' },
  rain: { ios: 'cloud.rain.fill', android: 'rainy' },
  sleet: { ios: 'cloud.sleet.fill', android: 'rainy_snow' },
  snow: { ios: 'cloud.snow.fill', android: 'cloudy_snowing' },
  storm: { ios: 'cloud.bolt.rain.fill', android: 'thunderstorm' },
  unknown: { ios: 'questionmark.circle', android: 'question_mark' },
}

const links = [
  { title: weatherCredit.label, url: weatherCredit.url },
  { title: 'CC BY 4.0', url: weatherCredit.licence },
]

export function LocalWeather(props: LocalWeatherProps) {
  const location = weatherLocation(props)
  const theme = useTheme()
  const display = useTemperatureDisplay()
  const { value, status } = useRead(forecastUrl(props.at), forecast)
  const info = value && weatherLines(value, display)
  if (!info) return status
  const colors = weatherColors(theme.dark)
  const muted = { fontSize: 12, color: theme.secondaryLabel }
  const small = { fontSize: 12, color: theme.label }
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4 }
  return (
    <>
      <FieldGroup.Section>
        <RNHostView matchContents={{ vertical: true }}>
          <View style={{ gap: 10, paddingBottom: 2 }}>
            <View style={{ ...row, marginTop: -4, marginRight: -10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text accessibilityRole="header" style={{ fontWeight: '600', fontSize: 16, color: theme.label }}>
                  Local weather
                </Text>
                <Text style={muted}>{location}</Text>
              </View>
              <InfoPopover label="Weather information" description={weatherCredit.note} links={links} />
            </View>
            <View style={{ ...row, flexWrap: 'wrap', gap: 11 }}>
              <SymbolView name={symbols[info.icon]} size={40} tintColor={colors.icons[info.icon]} />
              <Text
                testID="local-weather-temperature"
                accessibilityLabel={
                  (info.lead === 'feels-like' ? 'Feels like ' : 'Air temperature ') + info.temperature
                }
                style={{ fontSize: 34, color: theme.label, fontWeight: '600', letterSpacing: -1 }}
              >
                {info.temperature}
              </Text>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text style={{ color: theme.label, fontSize: 16, fontWeight: '600' }}>{info.condition}</Text>
                <Text style={{ color: theme.secondaryLabel, fontSize: 13 }}>{info.other}</Text>
              </View>
            </View>
            <View style={{ ...row, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <Text
                accessibilityLabel={'High ' + info.high + ', low ' + info.low}
                style={{ ...small, fontWeight: '600' }}
              >
                <Text style={{ color: colors.high }}>H {info.high}</Text>
                {'  '}
                <Text style={{ color: colors.low }}>L {info.low}</Text>
              </Text>
              <View style={row}>
                <SymbolView name={{ ios: 'drop.fill', android: 'water_drop' }} size={13} tintColor={colors.water} />
                <Text style={small}>{info.humidity}</Text>
              </View>
              <View style={row}>
                <SymbolView name={{ ios: 'sunset.fill', android: 'wb_twilight' }} size={15} tintColor={colors.sunset} />
                <Text style={small}>{info.sunset}</Text>
              </View>
            </View>
            {info.days.length ? (
              <View style={{ flexDirection: 'row', paddingTop: 10, borderTopWidth: 0.5, borderColor: theme.outline }}>
                {info.days.map((day, i) => (
                  <View
                    key={day.date}
                    style={{
                      flex: 1,
                      gap: 4,
                      alignItems: 'center',
                      paddingHorizontal: 4,
                      borderLeftWidth: i ? 0.5 : 0,
                      borderColor: theme.outline,
                    }}
                  >
                    <Text style={{ ...small, fontWeight: '600' }}>{day.day}</Text>
                    <SymbolView name={symbols[day.icon]} size={22} tintColor={colors.icons[day.icon]} />
                    <Text style={{ ...small, flexGrow: 1, textAlign: 'center' }}>{day.condition}</Text>
                    <Text
                      accessibilityLabel={'High ' + day.high + ', low ' + day.low}
                      style={{ fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'center' }}
                    >
                      <Text style={{ color: colors.high }}>{day.high}</Text>
                      {'  '}
                      <Text style={{ color: colors.low }}>{day.low}</Text>
                    </Text>
                    <Text style={muted}>{day.precip}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <Text style={{ ...muted, textAlign: 'center' }}>{info.time}</Text>
          </View>
        </RNHostView>
      </FieldGroup.Section>
      <PointForecastChart at={props.at} />
    </>
  )
}
