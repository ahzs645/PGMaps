import { OptionalMenu } from '../components/native/Menu'
import { memo, useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { FieldGroup, ListItem, Switch, Text } from '@expo/ui'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { DANGER_LEGEND, formatForecastTime } from '@/lib/avalancheCanada/forecast'
import { AVALANCHE_CHECK_TIMEOUT_MS } from '@/lib/offlinePacks/avalancheOffer'
import { reader } from '../maps/source'
import { currentForecast, forecastAt, hillForecast, type HillForecast } from './forecast'
import {
  forecastFill,
  forecastLine,
  forecastOutline,
  forecastSelection,
  SKI_AVALANCHE_SOURCE,
  SKI_AVALANCHE_FILL,
  SKI_AVALANCHE_LINE,
  SKI_AVALANCHE_SELECTED,
} from '@/pages/dev-ski-hills/avalancheMap'

type Place = { lng: number; lat: number }
type Result = { place: Place; attempt: number; data?: HillForecast }

export function useHillForecast(place: Place, enabled: boolean, setEnabled: (on: boolean) => void) {
  const [now, setNow] = useState(Date.now)
  const [selection, select] = useState<{ place: Place; id: string }>()
  const selected = selection?.place === place ? selection.id : null
  function choose(id: string | null) {
    setNow(Date.now())
    select(id ? { place, id } : undefined)
  }
  function toggle(on: boolean) {
    setNow(Date.now())
    setEnabled(on)
    if (!on) select(undefined)
  }
  const [attempt, setAttempt] = useState(0)
  const [loaded, set] = useState<Result>()
  const result = loaded?.place === place ? loaded : undefined
  const settled = result?.attempt === attempt
  useEffect(() => {
    if (!enabled || settled) return
    const controller = new AbortController()
    let live = true
    const timeout = setTimeout(() => controller.abort(), AVALANCHE_CHECK_TIMEOUT_MS)
    void hillForecast(place, reader(controller.signal).json)
      .then(
        (data) => {
          if (live) {
            setNow(Date.now())
            set({ place, attempt, data })
          }
        },
        () => {
          if (live) set({ place, attempt })
        },
      )
      .finally(() => clearTimeout(timeout))
    return () => {
      live = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [place, attempt, enabled, settled])

  const data = result?.data
  const { current, region, validIds, nextExpiry, note } = useMemo(
    () => currentForecast(data, selected, now),
    [data, selected, now],
  )
  useEffect(() => {
    if (!enabled || !nextExpiry) return
    const tick = () => setNow(Date.now())
    const timeout = setTimeout(tick, Math.min(2_000_000_000, Math.max(0, nextExpiry - Date.now())))
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick()
    })
    return () => {
      clearTimeout(timeout)
      subscription.remove()
    }
  }, [nextExpiry, enabled, now])
  const choices = data?.choices ?? []
  const name = choices.find((entry) => entry.id === selected)?.name
  return {
    enabled,
    toggle,
    selected,
    choose,
    choices,
    name,
    validIds,
    region,
    shape: data?.shape,
    current,
    visible: enabled && validIds.length > 0,
    note: !result ? 'Loading forecast…' : note,
    loading: !settled,
    partial: !!data && !data.complete,
    at: (point: [number, number]) => (enabled ? forecastAt(data, point, validIds) : undefined),
    retry: () => setAttempt((n) => n + 1),
    entries: enabled && validIds.length ? DANGER_LEGEND.map(({ colour, label }) => ({ color: colour, label })) : [],
  }
}

type State = ReturnType<typeof useHillForecast>
export function SkiForecastLayer({ state: { shape, visible, validIds, selected } }: { state: State }) {
  return <ForecastSource shape={shape} visible={visible} validIds={validIds} selected={selected} />
}
const ForecastSource = memo(function ForecastSource({
  shape,
  visible,
  validIds,
  selected,
}: Pick<State, 'shape' | 'visible' | 'validIds' | 'selected'>) {
  const visibility = visible ? 'visible' : 'none'
  if (!shape?.features.length) return null
  const filter: ['in', ['get', string], ['literal', string[]]] = ['in', ['get', 'id'], ['literal', validIds]]
  return (
    <GeoJSONSource id={SKI_AVALANCHE_SOURCE} data={shape}>
      <Layer
        id={SKI_AVALANCHE_FILL}
        type="fill"
        beforeId="ski-boundary"
        filter={filter}
        paint={forecastFill()}
        layout={{ visibility }}
      />
      <Layer
        id={SKI_AVALANCHE_LINE}
        type="line"
        beforeId="ski-boundary"
        filter={filter}
        paint={forecastLine()}
        layout={{ visibility }}
      />
      <Layer
        id={SKI_AVALANCHE_SELECTED}
        type="line"
        beforeId="ski-boundary"
        filter={forecastSelection(selected && validIds.includes(selected) ? selected : null)}
        paint={forecastOutline}
        layout={{ visibility }}
      />
    </GeoJSONSource>
  )
})

export function SkiForecastControls({
  state: { enabled, toggle, current, note, retry, selected, choose, choices, name, region, loading, partial },
  full = false,
}: {
  state: State
  full?: boolean
}) {
  const [expanded, expand] = useState(full)
  return (
    <FieldGroup.Section title="Avalanche Canada">
      <Switch testID="ski-avalanche" label="Avalanche forecasts" value={enabled} onValueChange={toggle} />
      {enabled && (
        <>
          {choices.length > 0 && (
            <OptionalMenu
              testID="ski-forecast-area"
              title="Forecast region"
              placeholder="At this hill"
              value={selected}
              options={[
                ...(selected && !name ? [{ value: selected, label: 'Region unavailable' }] : []),
                ...choices.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              onChange={(id) => choose(id || null)}
            />
          )}
          <Text>{note}</Text>
          {partial && <Text>Some forecast areas could not be loaded.</Text>}
          {current && (
            <>
              <Text>{current.summary.title}</Text>
              {current.product.issued && (
                <Text>{'Issued ' + formatForecastTime(current.product.issued, current.product.timezone)}</Text>
              )}
              {!region && <Text>Area shading unavailable.</Text>}
              <ListItem onPress={() => expand(!expanded)}>{expanded ? 'Hide bulletin' : 'Read bulletin'}</ListItem>
              {expanded && (
                <>
                  {current.summary.days.map((day, i) => (
                    <Text key={'day-' + i}>
                      {[day.label, ...day.bands.map((b) => b.band + ' · ' + b.label)].join('\n')}
                    </Text>
                  ))}
                  {current.summary.highlights && <Text>{current.summary.highlights}</Text>}
                  {current.product.notifications.map((notice, i) => (
                    <Text key={'notice-' + i}>{notice}</Text>
                  ))}
                  {current.product.problems.map(({ title, comment, factors }, i) => (
                    <Text key={'problem-' + i}>
                      {[title, comment, ...factors.map((f) => f.label + ' · ' + f.value)].filter(Boolean).join('\n')}
                    </Text>
                  ))}
                  {current.product.advice.map((line, i) => (
                    <Text key={'advice-' + i}>{line}</Text>
                  ))}
                  {current.product.confidence && <Text>{'Confidence · ' + current.product.confidence}</Text>}
                  {current.product.summaries.map(({ title, text }, i) => (
                    <Text key={'summary-' + i}>{title + '\n' + text}</Text>
                  ))}
                </>
              )}
            </>
          )}
          {!loading && <ListItem onPress={retry}>Refresh forecasts</ListItem>}
        </>
      )}
      <FieldGroup.SectionFooter>
        <Text>
          Requires internet. Tap a shaded area or choose a region to read its bulletin. Each colour shows the highest
          regional danger. Check the current Avalanche Canada bulletin before heading out.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
