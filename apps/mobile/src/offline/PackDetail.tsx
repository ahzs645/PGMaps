import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { Linking, Text as RNText, View } from 'react-native'
import { Fragment, useEffect, useState } from 'react'
import { formatForecastTime } from '@/lib/avalancheCanada/forecast'
import { resourceFreshness } from '@/lib/offlinePacks/expiry'
import { PACK_SOURCES, type Pack } from '@/lib/offlinePacks/model'
import { avalancheView, weatherView, type AvalancheSnapshot, type WeatherSnapshot } from '@/lib/offlinePacks/snapshots'
import { Progress } from '../components/native/Progress'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import { sizeLabel, type Area } from './area'
import { folder } from './files'
import { readManifest, readSnapshots } from './packFiles'
import type { useDownloads } from './useDownloads'

type Downloads = Pick<ReturnType<typeof useDownloads>, 'maintain' | 'maintaining' | 'offline'>

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

function ago(iso: string, now: Date) {
  const minutes = Math.round((now.getTime() - Date.parse(iso)) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 90) return minutes + ' min ago'
  const hours = Math.round(minutes / 60)
  return hours < 48 ? hours + ' h ago' : Math.round(hours / 24) + ' days ago'
}

function usePack(area: Area) {
  const [read, setRead] = useState<{
    pack?: Pack
    avalanche?: AvalancheSnapshot
    weather?: WeatherSnapshot
    error?: string
  }>({})
  const generation = area.pack?.generation
  useEffect(() => {
    if (!area.pack) return
    let cancelled = false
    async function load() {
      try {
        const dir = folder(area.id)
        const pack = readManifest(dir)
        if (!pack) throw Error('The pack manifest is missing. Repair or remove this download.')
        const snapshots = await readSnapshots(dir, pack)
        if (!cancelled) setRead({ pack, ...snapshots })
      } catch (e) {
        if (!cancelled) setRead({ error: e instanceof Error ? e.message : 'Unreadable pack.' })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [area.id, area.pack, generation])
  return read
}

/** Swatch and label rows inside a form: the rating colours, grey once the forecast has expired. */
function Swatches({ rows }: { rows: { colour: string; label: string; detail?: string }[] }) {
  const theme = useTheme()
  return (
    <RNHostView matchContents={{ vertical: true }}>
      <View style={{ gap: 6, paddingVertical: 2 }}>
        {rows.map((r, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 18, height: 18, borderRadius: 4, backgroundColor: r.colour }} />
            <RNText style={{ color: theme.label, fontSize: 15, flex: 1 }}>{r.label}</RNText>
            {r.detail ? <RNText style={{ color: theme.secondaryLabel, fontSize: 15 }}>{r.detail}</RNText> : null}
          </View>
        ))}
      </View>
    </RNHostView>
  )
}

/** A download's terrain, avalanche forecast and weather, with their dates and repair and refresh. */
export function PackDetail({ area, downloads, now }: { area: Area; downloads: Downloads; now: Date }) {
  const { pack, avalanche, weather, error } = usePack(area)
  if (!area.pack) return null
  const busy = downloads.maintaining?.id === area.id ? downloads.maintaining : undefined
  const offline = !!downloads.offline
  const tiles = pack?.resources.filter((r) => r.kind === 'tiles') ?? []
  const elevation = pack?.resources.find((r) => r.source === 'elevation')
  const avalancheResource = pack?.resources.find((r) => r.source === 'avalanche')
  const weatherResource = pack?.resources.find((r) => r.source === 'weather')
  const dated = [avalancheResource, weatherResource].filter((r) => r && resourceFreshness(r, now) !== 'current')
  const products = avalanche ? avalancheView(avalanche, now, (iso, tz) => formatForecastTime(iso, tz)) : []
  const forecast = (() => {
    try {
      return weather ? weatherView(weather, now, when) : undefined
    } catch {
      return
    }
  })()
  return (
    <>
      <FieldGroup.Section title="Terrain">
        {error ? <Text>{error}</Text> : null}
        {tiles.map((r) => (
          <ListItem
            key={r.source}
            leading={<RowIcon name={ROW_ICONS.place} />}
            supportingText={
              <Supporting>
                {(r.tiles ?? 0).toLocaleString() +
                  ' tiles · zoom ' +
                  r.minZoom +
                  '–' +
                  r.maxZoom +
                  ' · ' +
                  sizeLabel(r.bytes) +
                  (r.source === 'elevation' && r.range ? ' · ' + r.range[0] + '–' + r.range[1] + ' m' : '')}
              </Supporting>
            }
          >
            {PACK_SOURCES[r.source].label}
          </ListItem>
        ))}
        {busy ? (
          <>
            <Text>
              {busy.label + (busy.progress ? ' · ' + busy.progress.done + ' of ' + busy.progress.total : '…')}
            </Text>
            <Progress
              value={busy.progress && busy.progress.total ? busy.progress.done / busy.progress.total : undefined}
            />
          </>
        ) : (
          <ListItem
            testID="repair-pack"
            leading={<RowIcon name={ROW_ICONS.restart} />}
            onPress={() => void downloads.maintain(area, 'repair')}
          >
            Check and repair files
          </ListItem>
        )}
        <FieldGroup.SectionFooter>
          <Text>
            {elevation
              ? 'Hillshade and elevation bands are drawn from the kept elevation tiles; slope, aspect and any baked hillshade were computed on this phone. ' +
                'Choose them in Map layers while this download is open. ' +
                elevation.credit
              : 'No terrain in this download.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {avalancheResource ? (
        <FieldGroup.Section title="Avalanche forecast">
          {avalancheResource.note ? <Text>{avalancheResource.note}</Text> : null}
          {products.map((p, i) => (
            <Fragment key={i}>
              <Text textStyle={{ fontWeight: '600' }}>{p.title}</Text>
              <Text testID="avalanche-status" textStyle={p.expired ? { fontWeight: '600' } : undefined}>
                {p.status}
              </Text>
              {p.issued ? <Text>{'Issued ' + formatForecastTime(p.issued, p.timezone)}</Text> : null}
              {p.days.map((d) => (
                <Fragment key={d.label}>
                  <Text>{d.label + (d.outlook ? ' · outlook' : '') + (p.expired ? ' · expired' : '')}</Text>
                  <Swatches rows={d.bands.map((b) => ({ colour: b.colour, label: b.band, detail: b.label }))} />
                </Fragment>
              ))}
            </Fragment>
          ))}
          <ListItem
            testID="avalanche-current"
            leading={<RowIcon name={ROW_ICONS.online} />}
            onPress={() => void Linking.openURL('https://avalanche.ca/map')}
          >
            Current forecast on avalanche.ca
          </ListItem>
          <FieldGroup.SectionFooter>
            <Text>
              {'Saved ' +
                when(avalancheResource.fetchedAt) +
                ' (' +
                ago(avalancheResource.fetchedAt, now) +
                '). A copy for this phone only: check avalanche.ca for the current forecast. Avalanche Canada.'}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {weatherResource && forecast ? (
        <FieldGroup.Section title="Weather">
          <Text testID="weather-status" textStyle={forecast.stale ? { fontWeight: '600' } : undefined}>
            {(forecast.expired ? 'Expired · ' : forecast.stale ? 'Old forecast · ' : '') +
              'Fetched ' +
              forecast.fetched +
              ' (' +
              ago(weatherResource.fetchedAt, now) +
              ')'}
          </Text>
          <Text>
            {'At ' +
              forecast.then.at +
              ' on ' +
              forecast.then.date +
              ': ' +
              forecast.then.temperature +
              'C, ' +
              forecast.then.condition}
          </Text>
          {forecast.days.map((d) => (
            <Text key={d.date}>
              {d.date +
                (d.past ? ' (past)' : '') +
                ' · ' +
                d.condition +
                ' · ' +
                d.high +
                ' / ' +
                d.low +
                ' · ' +
                d.precip}
            </Text>
          ))}
          <ListItem
            testID="weather-credit"
            leading={<RowIcon name={ROW_ICONS.online} />}
            onPress={() => void Linking.openURL(PACK_SOURCES.weather.licence!)}
          >
            {PACK_SOURCES.weather.credit}
          </ListItem>
          <FieldGroup.SectionFooter>
            <Text>For the centre of this download. A model forecast, kept as fetched.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {avalancheResource || weatherResource ? (
        <FieldGroup.Section>
          {offline ? (
            <Text>Return to an online map to refresh conditions.</Text>
          ) : busy ? null : (
            <ListItem
              testID="refresh-pack"
              leading={<RowIcon name={ROW_ICONS.update} />}
              supportingText={
                <Supporting>
                  {dated.length ? 'Newer forecasts are available' : 'Fetches the forecasts again'}
                </Supporting>
              }
              onPress={() => void downloads.maintain(area, 'refresh')}
            >
              Refresh conditions
            </ListItem>
          )}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
