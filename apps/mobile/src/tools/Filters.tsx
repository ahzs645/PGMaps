import { FieldGroup, ListItem, Slider, Text } from '@expo/ui'
import { useMemo, useState } from 'react'
import { dailyCounts, matches, type MapFilter } from '@/lib/mapApps/insights'
import { resultSubtitle } from '@/lib/mapApps/featureDetails'
import { SeriesChart } from '../widgets/SeriesChart'
import { Supporting } from '../components/native/Supporting'
import { Keep, Menu, NoData } from './controls'
import type { ToolProps } from './registry'

function ShowResults({ host, filter }: { host: ToolProps; filter: MapFilter }) {
  const selection = filter.kind === 'ev' && !filter.speed && !filter.connector ? undefined : filter
  const items = host.available.filter((p) => matches(p, filter))
  return (
    <>
      <FieldGroup.Section>
        {items.length ? (
          <ListItem testID="apply-map-filter" onPress={() => host.apply(selection)}>
            {'Show ' + items.length.toLocaleString() + ' on map'}
          </ListItem>
        ) : (
          <Text>No matching records. Try another filter.</Text>
        )}
        <ListItem onPress={() => host.apply(undefined)}>Clear tool filters</ListItem>
      </FieldGroup.Section>
      {items.length ? (
        <FieldGroup.Section title="Matching results">
          {items.slice(0, 12).map((p, i) => (
            <ListItem
              key={i}
              onPress={() => host.inspect(p)}
              supportingText={<Supporting>{resultSubtitle(filter.kind, p)}</Supporting>}
            >
              {p.title}
            </ListItem>
          ))}
          {items.length > 12 ? <ListItem onPress={() => host.apply(selection, true)}>See all matches</ListItem> : null}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}

export function Chargers(props: ToolProps) {
  const current = props.filter?.kind === 'ev' ? props.filter : undefined
  const [connector, setConnector] = useState(current?.connector ?? '')
  const [speed, setSpeed] = useState(current?.speed ?? '')
  const types = ['', ...new Set(props.available.flatMap((p) => p.facts?.charger?.connectors ?? []).sort())]
  const speeds = ['', 'DC fast', 'Level 2']
  if (!props.available.some((p) => p.facts?.charger)) return <NoData {...props} />
  return (
    <>
      <FieldGroup.Section title="Connector">
        <Menu
          title="Connector"
          options={types.map((t) => t || 'All connectors')}
          value={Math.max(0, types.indexOf(connector))}
          onChange={(i) => setConnector(types[i])}
        />
        <Menu
          title="Charging level"
          options={speeds.map((t) => t || 'All levels')}
          value={speeds.indexOf(speed)}
          onChange={(i) => setSpeed(speeds[i])}
        />
        <FieldGroup.SectionFooter>
          <Text>
            Connector and charging level apply to the station. Individual port speeds and live availability are unknown.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <ShowResults host={props} filter={{ kind: 'ev', connector, speed }} />
    </>
  )
}

export function Crime(props: ToolProps) {
  const current = props.filter?.kind === 'crime' ? props.filter : undefined
  const dates = useMemo(
    () => [...new Set(props.available.flatMap((p) => (p.facts?.day ? [p.facts.day] : [])))].sort(),
    [props.available],
  )
  const categories = useMemo(() => ['', ...new Set(props.available.map((p) => p.title))].sort(), [props.available])
  const years = useMemo(() => ['', ...new Set(dates.map((day) => day.slice(0, 4)).reverse())], [dates])
  const focus = props.colourChoice?.kind === 'crime' ? props.colourChoice : undefined
  const [category, setCategory] = useState(focus?.category ?? current?.category ?? '')
  const [pickedFrom, setFrom] = useState(current?.from)
  const [pickedTo, setTo] = useState(current?.to)
  const from = pickedFrom && dates.includes(pickedFrom) ? pickedFrom : dates[0]
  const to = pickedTo && dates.includes(pickedTo) ? pickedTo : dates[dates.length - 1]
  const saved = props.places[0]?.facts?.trend
  if (props.downloaded && saved)
    return (
      <SeriesChart
        title={saved.from + ' – ' + saved.to}
        dates={saved.dates}
        first={saved.values}
        names={[saved.category || 'All categories']}
        unit="reports"
        caption={
          (saved.coverage ?? 'Source coverage unknown. Older trends may contain only the latest 2,000 reports.') +
          ' Saved totals every ' +
          saved.stride +
          (saved.stride === 1 ? ' day.' : ' days.') +
          ' The first and last periods may be incomplete. Individual reports and locations are only available online.'
        }
      />
    )
  if (!dates.length) return <NoData {...props} />
  const coverage = props.crime?.coverage ?? 'Source coverage unknown.'
  const selectedYear = from.slice(0, 4) === to.slice(0, 4) ? from.slice(0, 4) : ''
  const filter: MapFilter = { kind: 'crime', category, from, to }
  const {
    dates: periods,
    values,
    stride,
  } = dailyCounts(
    props.available.filter((p) => matches(p, filter)),
    from,
    to,
  )
  return (
    <>
      <FieldGroup.Section title="Category and dates">
        <Text>{coverage}</Text>
        <Menu
          title="Report year"
          options={years.map((y) => y || 'All years')}
          value={Math.max(0, years.indexOf(selectedYear))}
          onChange={(i) => {
            const selected = dates.filter((d) => d.startsWith(years[i]))
            setFrom(selected[0])
            setTo(selected[selected.length - 1])
            props.setMapChoice(undefined)
          }}
        />
        <Menu
          title="Category"
          options={categories.map((c) => c || 'All categories')}
          value={Math.max(0, categories.indexOf(category))}
          onChange={(i) => {
            setCategory(categories[i])
            props.setMapChoice(undefined)
          }}
        />
        <Text>{'From ' + from}</Text>
        {dates.length > 1 ? (
          <Slider
            testID="range-start"
            min={0}
            max={dates.length - 1}
            step={1}
            value={Math.max(0, dates.indexOf(from))}
            onValueChange={(i) => {
              setFrom(dates[Math.round(i)] > to ? to : dates[Math.round(i)])
              props.setMapChoice(undefined)
            }}
          />
        ) : null}
        <Text>{'Through ' + to}</Text>
        {dates.length > 1 ? (
          <Slider
            testID="range-end"
            min={0}
            max={dates.length - 1}
            step={1}
            value={Math.max(0, dates.indexOf(to))}
            onValueChange={(i) => {
              setTo(dates[Math.round(i)] < from ? from : dates[Math.round(i)])
              props.setMapChoice(undefined)
            }}
          />
        ) : null}
      </FieldGroup.Section>
      {props.crime?.partial ? (
        <FieldGroup.Section>
          <Text>Some reports are missing. Reload before comparing or saving totals.</Text>
        </FieldGroup.Section>
      ) : (
        <SeriesChart
          title={stride === 1 ? 'Daily reports' : 'Reports per ' + stride + ' days'}
          key={from + to + category}
          index={focus && periods.includes(focus.from) ? periods.indexOf(focus.from) : undefined}
          dates={periods}
          onSelect={(i) => {
            const end = new Date(Date.parse(periods[i]) + (stride - 1) * 86400000).toISOString().slice(0, 10)
            props.setMapChoice({ kind: 'crime', from: periods[i], to: end > to ? to : end, category })
          }}
          first={values}
          names={[category || 'All categories']}
          unit="reports"
          caption={
            from +
            ' – ' +
            to +
            '. Tap a bar to highlight its period on the map. Counts follow your search. The first and last periods may be incomplete.'
          }
        />
      )}
      <ShowResults host={props} filter={filter} />
      {!props.crime?.partial && (
        <Keep
          host={props}
          label="Save trend offline"
          snapshot={{ kind: 'crime', trend: { category, from, to, dates: periods, values, stride, coverage } }}
        />
      )}
    </>
  )
}
