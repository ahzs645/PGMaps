import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState } from 'react'
import { ageLabels, censusLabels, inspectionCounts, inspectionLabels } from '@/lib/mapApps/colours'
import { align, months } from '@/lib/mapApps/insights'
import type { Place } from '@/lib/mapApps/places'
import { SeriesChart } from '../widgets/SeriesChart'
import { Compare, Menu, NoData, PlaceActions, usePlaces } from './controls'
import type { ToolProps } from './registry'

const canue = (p: Place) => !!p.facts?.air
const basin = (p: Place) => !!p.facts?.drought?.length
const census = (p: Place) => !!p.facts?.census
const food = (p: Place) => p.layer === 'Food'
const titles = (a: Place, b?: Place) => [a.title, b?.title ?? '']

export function Canue(props: ToolProps) {
  const pair = usePlaces(props, canue)
  const choice = props.colourChoice?.kind === 'canue' ? props.colourChoice : undefined
  const index = choice?.series ?? 0
  const month = choice?.index ?? 0
  const fixed = choice?.fixed ?? false
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  const measures = a.facts!.air!
  const current = measures[index]
  return (
    <>
      <SeriesChart
        control={
          <Menu
            title="Variable"
            options={measures.map((s) => s.label)}
            value={index}
            onChange={(series) => props.setMapChoice({ kind: 'canue', fixed, series, index: month })}
          />
        }
        index={month}
        onSelect={(i) => props.setMapChoice({ kind: 'canue', fixed, series: index, index: i })}
        title={current.label}
        dates={months}
        first={current.values}
        second={b?.facts?.air?.[index].values}
        names={titles(a, b)}
        unit={current.unit}
        caption="Tap a bar or slide to map that month in 2023. Grid cells are grouped by centroid within census areas."
      />
      <FieldGroup.Section title="Map colours">
        <Menu
          title="Scale"
          value={fixed ? 1 : 0}
          options={['Compare areas this month', 'Compare months on one scale']}
          onChange={(i) => props.setMapChoice({ kind: 'canue', fixed: i === 1, series: index, index: month })}
        />
      </FieldGroup.Section>
      <Compare pair={pair} label="Dissemination area" />
      <FieldGroup.Section title={a.title}>
        <PlaceActions p={a} host={props} />
      </FieldGroup.Section>
    </>
  )
}

export function BasinHistory(props: ToolProps) {
  const pair = usePlaces(props, basin)
  const date = props.colourChoice?.kind === 'drought' ? props.colourChoice.date : ''
  const year = date.slice(0, 4)
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  const all = align(a.facts!.drought!, b?.facts?.drought)
  const years = [...new Set(all.dates.map((d) => d.slice(0, 4)))].reverse()
  const selected = years.includes(year) ? year : years[0]
  const dates = all.dates.filter((d) => d.startsWith(selected))
  const inYear = (_: unknown, i: number) => all.dates[i].startsWith(selected)
  return (
    <>
      <SeriesChart
        control={
          <Menu
            title="Year"
            options={years}
            value={years.indexOf(selected)}
            onChange={(i) => props.setMapChoice({ kind: 'drought', date: years[i] + '-01-01', annual: true })}
          />
        }
        index={dates.includes(date) ? dates.indexOf(date) : dates.length - 1}
        onSelect={(i) => props.setMapChoice({ kind: 'drought', date: dates[i] })}
        key={selected}
        title="Drought level"
        dates={dates}
        first={all.first.filter(inYear)}
        second={all.second?.filter(inYear)}
        names={titles(a, b)}
        unit=""
        maximum={5}
        caption="By report start date. Blank periods have no published level. The rating scale changed over time. Compare basins within one year."
      />
      <FieldGroup.Section>
        <ListItem onPress={() => props.setMapChoice({ kind: 'drought', date: dates.at(-1)!, annual: true })}>
          {props.colourChoice?.kind === 'drought' && props.colourChoice.annual && year === selected
            ? '✓ Highest level in ' + selected
            : 'Show highest level in ' + selected}
        </ListItem>
      </FieldGroup.Section>
      <Compare pair={pair} label="Basin" />
      <FieldGroup.Section title={a.title}>
        <PlaceActions p={a} host={props} />
      </FieldGroup.Section>
    </>
  )
}

export function Census(props: ToolProps) {
  const pair = usePlaces(props, census)
  const choice = props.colourChoice?.kind === 'census' ? props.colourChoice : undefined
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  const age = !!choice?.ages
  const values = (p: Place) => (age ? (p.facts?.ages ?? [null, null, null]) : p.facts!.census!.slice(0, 3))
  return (
    <>
      <SeriesChart
        control={
          a.facts?.ages || age ? (
            <Menu
              title="Measure"
              options={['Population and housing', 'Age groups']}
              value={age ? 1 : 0}
              onChange={(value) => props.setMapChoice({ kind: 'census', ages: value === 1, index: 0 })}
            />
          ) : undefined
        }
        title={age ? 'Residents by age' : '2021 Census · counts'}
        dates={age ? ageLabels : censusLabels}
        index={choice?.index ?? 0}
        onSelect={(index) => props.setMapChoice({ kind: 'census', ages: age, index })}
        first={values(a)}
        second={b && values(b)}
        names={titles(a, b)}
        unit=""
        initial={0}
        caption="Small-area census counts can be rounded or suppressed. Age totals may differ from population."
      />
      <Compare pair={pair} label="Dissemination area" />
      {[a, b].map((p) =>
        p ? (
          <FieldGroup.Section key={p.title} title={p.title}>
            {p.detail.map((line) => (
              <Text key={line}>{line}</Text>
            ))}
            <PlaceActions p={p} host={props} />
          </FieldGroup.Section>
        ) : null,
      )}
    </>
  )
}

function InspectionList({ p, host }: { p: Place; host: ToolProps }) {
  const [index, setIndex] = useState(-1)
  const [limit, more] = useState(5)
  const rows = p.facts?.inspections
  return (
    <FieldGroup.Section title={p.title}>
      <Text>{p.detail[0]}</Text>
      <Text>{'Hazard rating · ' + (p.dining?.rating ?? 'Unknown')}</Text>
      <PlaceActions p={p} host={host} />
      {rows?.length ? (
        rows.slice(0, limit).map((r, i) => (
          <ListItem
            key={i}
            onPress={() => setIndex(i === index ? -1 : i)}
            supportingText={
              <Text>
                {[
                  (r.critical ?? 'Unknown') + ' critical · ' + (r.other ?? 'Unknown') + ' other',
                  ...(index === i ? (r.findings.length ? r.findings : ['No further details on file.']) : []),
                ].join('\n')}
              </Text>
            }
          >
            {r.date + ' · ' + r.rating}
          </ListItem>
        ))
      ) : rows ? (
        <Text>No inspection on file</Text>
      ) : (
        <ListItem onPress={() => host.inspect(p)}>View saved inspection summaries</ListItem>
      )}
      {rows && rows.length > limit ? (
        <ListItem onPress={() => more((n) => n + 10)}>Earlier inspections</ListItem>
      ) : null}
    </FieldGroup.Section>
  )
}

export function Inspections(props: ToolProps) {
  const pair = usePlaces(props, food)
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  return (
    <>
      {a.facts?.inspections || b ? (
        <SeriesChart
          index={props.colourChoice?.kind === 'food' ? props.colourChoice.index : 0}
          onSelect={(index) => props.setMapChoice({ kind: 'food', index })}
          title="Recorded inspections and violations"
          dates={inspectionLabels}
          first={inspectionCounts(a)}
          second={b && inspectionCounts(b)}
          names={b && a.title === b.title ? [a.detail[0], b.detail[0]] : titles(a, b)}
          unit=""
          initial={0}
          caption="Totals cover all inspections on file. Dates and numbers of visits can differ."
        />
      ) : null}
      <Compare pair={pair} label="Restaurant or facility" isSaved={props.isSaved} />
      <InspectionList key={'a' + pair.options.indexOf(a)} p={a} host={props} />
      {b ? <InspectionList key={'b' + pair.options.indexOf(b)} p={b} host={props} /> : null}
    </>
  )
}
