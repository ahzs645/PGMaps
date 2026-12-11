import { FieldGroup, Text } from '@expo/ui'
import { stationKey } from '@/lib/mapApps/colours'
import { useState, useMemo } from 'react'
import type { Place } from '@/lib/mapApps/places'
import { SeriesChart } from '../widgets/SeriesChart'
import { Keep, Compare, Menu, NoData, PlaceActions, usePlaces, useRead } from './controls'
import { history, windowed } from './stationData'
import type { ToolProps } from './registry'

const station = (p: Place) => !!p.facts?.station
const regional = (p: Place) => p.facts?.station?.network === 'BC ENV'
export function AirHistory(props: ToolProps) {
  const pair = usePlaces(props, station, regional)
  const { first: a, second: b } = pair
  const one = useRead(props.downloaded ? undefined : a, history)
  const two = useRead(props.downloaded ? undefined : b, history)
  const choice = props.colourChoice?.kind === 'air' ? props.colourChoice : undefined
  const [window, setWindow] = useState(() => Math.max(0, [0, 7, 30].indexOf(choice?.days ?? 0)))
  const days = [0, 7, 30][window]
  const first = useMemo(
    () => (props.downloaded && a?.facts?.hours?.length ? new Map(a.facts.hours) : one.value),
    [a, one.value, props.downloaded],
  )
  const second = useMemo(
    () => (props.downloaded && b?.facts?.hours?.length ? new Map(b.facts.hours) : two.value),
    [b, two.value, props.downloaded],
  )
  const series = useMemo(() => (first ? windowed(first, second, days) : undefined), [first, second, days])
  if (!a) return <NoData {...props} />
  return (
    <>
      {props.downloaded && !first ? (
        <FieldGroup.Section>
          <Text>This area has station snapshots only. Save a station history online to include hourly readings.</Text>
        </FieldGroup.Section>
      ) : null}
      {one.status}
      {two.status}
      {series ? (
        <SeriesChart
          key={stationKey(a) + '-' + (b ? stationKey(b) : '') + '-' + window}
          index={choice && series.dates.includes(choice.date) ? series.dates.indexOf(choice.date) : undefined}
          {...series}
          control={
            <Menu
              title="Period"
              options={['24 hours', '7 days', '30 days']}
              value={window}
              onChange={(i) => {
                setWindow(i)
                props.setMapChoice(undefined)
              }}
            />
          }
          onSelect={(i) =>
            props.setMapChoice({
              kind: 'air',
              date: series.dates[i],
              days,
              readings: {
                [stationKey(a)]: series.first[i],
                ...(b && series.second ? { [stationKey(b)]: series.second[i] } : {}),
              },
            })
          }
          title={days ? 'Daily mean' : 'Hourly readings'}
          names={[a.title, b?.title ?? '']}
          unit="µg/m³"
          caption={
            [...new Set([a, b].flatMap((p) => (p ? [regional(p) ? 'B.C. ENV' : 'AQmap'] : [])))].join(' and ') +
            ' · UTC. Tap a bar to colour the charted stations. Grey marks stations without a chart reading.' +
            (days ? ' Averages use available hours, including partial days.' : '')
          }
        />
      ) : null}
      <Compare
        pair={{
          ...pair,
          setPrimary: (p) => {
            props.setMapChoice(undefined)
            pair.setPrimary(p)
          },
          setOther: (p) => {
            props.setMapChoice(undefined)
            pair.setOther(p)
          },
        }}
        label="Station"
      />
      {first && (!b || second) ? (
        <Keep
          host={props}
          label="Save station history offline"
          snapshot={{
            kind: 'air',
            stations: [{ place: a, hours: first }, ...(b && second ? [{ place: b, hours: second }] : [])],
          }}
        />
      ) : null}
      {[a, b].map((p, i) =>
        p ? (
          <FieldGroup.Section title={p.title + ' · ' + p.layer} key={i}>
            <Text>{'Snapshot · ' + p.detail.join(' · ')}</Text>
            <PlaceActions p={p} host={props} />
          </FieldGroup.Section>
        ) : null,
      )}
    </>
  )
}
