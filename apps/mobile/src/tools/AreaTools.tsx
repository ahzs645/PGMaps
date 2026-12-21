import { CanueExplorer } from './CanueExplorer'
import { CensusVariables } from './CensusVariables'
import { droughtRangeLabel, reportsInRange } from '@/maps/drought/constants'
import { ReportDates } from './ReportDates'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState } from 'react'
import { ageLabels, censusLabels, inspectionCounts, inspectionLabels } from '@/lib/mapApps/colours'
import { align, months } from '@/lib/mapApps/insights'
import type { Place } from '@/lib/mapApps/places'
import { facilityInfo } from '@/lib/mapApps/facility'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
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
  const [expanded, expand] = useState(props.colourChoice?.kind === 'canueData')
  const choice = props.colourChoice?.kind === 'canue' ? props.colourChoice : undefined
  const index = choice?.series ?? 0
  const month = choice?.index ?? 0
  const fixed = choice?.fixed ?? false
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  const level = a.facts?.boundary
  const browse =
    level && !props.downloaded && a.facts?.geoUid ? (
      <FieldGroup.Section>
        <ListItem
          testID="canue-catalogue"
          onPress={() => {
            expand(!expanded)
            if (expanded) props.setMapChoice(undefined)
          }}
        >
          {expanded ? 'Return to 2023 air quality' : 'All datasets and years'}
        </ListItem>
      </FieldGroup.Section>
    ) : null
  if (browse && expanded && level)
    return (
      <>
        {browse}
        <CanueExplorer host={props} pair={pair} level={level} />
      </>
    )
  const measures = a.facts!.air!
  const current = measures[index]
  return (
    <>
      {browse}
      {a.facts?.annualPm25 !== undefined ? (
        <FieldGroup.Section>
          <ListItem onPress={() => props.setMapChoice(undefined)}>
            {choice?.annual ? 'Showing annual mean PM2.5' : 'Show annual mean PM2.5'}
          </ListItem>
        </FieldGroup.Section>
      ) : null}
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
        caption="Tap a bar or slide to map that month in 2023. Grid cells are grouped by centroid within the selected boundaries."
      />
      <FieldGroup.Section title="Map colours">
        <Menu
          title="Scale"
          value={fixed ? 1 : 0}
          options={['Compare areas this month', 'Compare months on one scale']}
          onChange={(i) => props.setMapChoice({ kind: 'canue', fixed: i === 1, series: index, index: month })}
        />
      </FieldGroup.Section>
      <Compare pair={pair} label="Area" />
      <FieldGroup.Section title={a.title}>
        <PlaceActions p={a} host={props} />
      </FieldGroup.Section>
    </>
  )
}

export function BasinHistory(props: ToolProps) {
  const pair = usePlaces(props, basin)
  const choice = props.colourChoice?.kind === 'drought' ? props.colourChoice : undefined
  const date = choice?.date ?? ''
  const range = choice?.range
  const [editing, edit] = useState(!!range)
  const year = date.slice(0, 4)
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  const all = align(a.facts!.drought!, b?.facts?.drought)
  const years = [...new Set(all.dates.map((d) => d.slice(0, 4)))].reverse()
  const selected = years.includes(year) ? year : years[0]
  const readings = (p: Place) =>
    range ? reportsInRange(p.facts!.drought!, range) : p.facts!.drought!.filter(([d]) => d.startsWith(selected))
  const { dates, first, second } = align(readings(a), b ? readings(b) : undefined)
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="drought-range" onPress={() => edit(!editing)}>
          {range ? droughtRangeLabel(range) : 'Custom date range'}
        </ListItem>
        {range ? (
          <ListItem
            onPress={() => {
              props.setMapChoice(undefined)
              edit(false)
            }}
          >
            Return to annual view
          </ListItem>
        ) : null}
      </FieldGroup.Section>
      {editing ? (
        <ReportDates
          key={range ? range.from + range.to : 'all'}
          range={range ?? { from: '', to: '' }}
          setRange={(next) => {
            props.setMapChoice({ kind: 'drought', date, range: next })
            edit(false)
          }}
          hint="The map shows the highest reported level during these dates. Leave either date blank to include all earlier or later reports."
        />
      ) : null}
      {dates.length ? (
        <SeriesChart
          control={
            range ? undefined : (
              <Menu
                title="Year"
                options={years}
                value={years.indexOf(selected)}
                onChange={(i) => props.setMapChoice({ kind: 'drought', date: years[i] + '-01-01', annual: true })}
              />
            )
          }
          index={dates.includes(date) ? dates.indexOf(date) : dates.length - 1}
          onSelect={(i) => props.setMapChoice({ kind: 'drought', date: dates[i] })}
          key={range ? range.from + range.to : selected}
          title="Drought level"
          dates={dates}
          first={first}
          second={second}
          names={titles(a, b)}
          unit=""
          maximum={5}
          caption="Reports are labelled by start date. Blank periods have no published level. The rating scale changed over time."
        />
      ) : (
        <FieldGroup.Section>
          <Text>No reports overlap these dates for the selected basins.</Text>
        </FieldGroup.Section>
      )}
      {!range ? (
        <FieldGroup.Section>
          <ListItem onPress={() => props.setMapChoice({ kind: 'drought', date: dates.at(-1)!, annual: true })}>
            {props.colourChoice?.kind === 'drought' && props.colourChoice.annual && year === selected
              ? '✓ Highest level in ' + selected
              : 'Show highest level in ' + selected}
          </ListItem>
        </FieldGroup.Section>
      ) : null}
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
      <CensusVariables host={props} a={a} b={b} />
      {a.facts!.census!.length >= 4 ? (
        <FieldGroup.Section>
          <ListItem onPress={() => props.setMapChoice(undefined)}>
            {!age && choice?.index === 3 ? 'Showing population density' : 'Show population density'}
          </ListItem>
        </FieldGroup.Section>
      ) : null}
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
        index={choice?.index === 3 ? 0 : (choice?.index ?? 0)}
        onSelect={(index) => props.setMapChoice({ kind: 'census', ages: age, index })}
        first={values(a)}
        second={b && values(b)}
        names={titles(a, b)}
        unit=""
        initial={0}
        caption="Small-area census counts can be rounded or suppressed. Age totals may differ from population."
      />
      <Compare pair={pair} label="Area" />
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
  const { address, rating } = facilityInfo(p)
  return (
    <>
      <FieldGroup.Section title="Inspection history">
        <ListItem supportingText={address ? <Text>{address}</Text> : undefined}>{p.title}</ListItem>
        {rating ? <Text>{'Hazard rating · ' + rating}</Text> : null}
        {rows?.length ? (
          rows.slice(0, limit).map((r, i) => (
            <ListItem
              key={i}
              testID={'visit-' + i}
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
      <FieldGroup.Section>
        <PlaceActions p={p} host={host} />
      </FieldGroup.Section>
    </>
  )
}

export function Inspections(props: ToolProps) {
  const pair = usePlaces(props, food)
  const { first: a, second: b } = pair
  if (!a) return <NoData {...props} />
  const selected = props.selected === a
  const primary = <InspectionList key={'a' + pair.options.indexOf(a)} p={a} host={props} />
  const metric = props.colourChoice?.kind === 'food' ? props.colourChoice.index : undefined
  const counts = inspectionCounts(a)
  return (
    <>
      {selected && !b ? primary : null}
      <Compare pair={pair} label="Restaurant or facility" fixedFirst={selected} isSaved={props.isSaved} />
      {b ? (
        <SeriesChart
          categorical
          index={metric ?? 0}
          onSelect={(index) => props.setMapChoice({ kind: 'food', index })}
          title="All recorded visits"
          dates={inspectionLabels}
          first={counts}
          second={inspectionCounts(b)}
          names={a.title === b.title ? [a.detail[0] ?? a.title, b.detail[0] ?? b.title] : titles(a, b)}
          unit=""
          caption="Tap a bar to colour the map. Visit dates and totals can differ."
        />
      ) : a.facts?.inspections?.length ? (
        <FieldGroup.Section title="Map colours · all visits">
          {inspectionLabels.map((label, index) => (
            <ListItem
              testID={'inspection-metric-' + index}
              key={label}
              onPress={() => props.setMapChoice(metric === index ? undefined : { kind: 'food', index })}
              trailing={metric === index ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            >
              {(index ? label + ' violations' : label) + ' · ' + (counts[index] ?? 'Unknown')}
            </ListItem>
          ))}
          <FieldGroup.SectionFooter>
            <Text>Choose a total to colour the map. Tap it again to reset.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {!selected || b ? primary : null}
      {b ? <InspectionList key={'b' + pair.options.indexOf(b)} p={b} host={props} /> : null}
    </>
  )
}
