import { useMemo } from 'react'
import { FieldGroup, ListItem, Text, Picker, Switch } from '@expo/ui'
import { assessmentAverages, assessmentYears } from '@/lib/mapApps/assessmentHistory'
import { SeriesChart } from '../widgets/SeriesChart'
import type { Workspace } from '../maps/useMapWorkspace'

export function AssessmentHistory({ w, parcel = false }: { w: Workspace; parcel?: boolean }) {
  const history = parcel ? w.selected?.facts?.assessmentHistory : undefined
  const rows = useMemo(
    () => (parcel ? [] : assessmentAverages(w.results, (p) => p.facts?.assessmentHistory)),
    [parcel, w.results],
  )
  const dates = history ? assessmentYears(history.length) : rows.map((r) => r.year)
  const year = w.colourChoice?.kind === 'assessment' ? w.colourChoice.year : undefined
  const selected = year === undefined ? -1 : dates.indexOf(year)
  const i = selected < 0 ? dates.length - 1 : selected
  const title = parcel ? 'Assessment history' : 'Average assessment history'
  return (
    <>
      {dates.length ? (
        <SeriesChart
          dates={dates.map(String)}
          first={history ?? rows.map((r) => r.average)}
          names={[parcel ? 'Assessed value' : 'Average assessed value']}
          title={title}
          unit="CAD"
          index={i}
          onSelect={(index) => w.setMapChoice({ kind: 'assessment', year: dates[index] })}
          caption={
            (parcel ? '' : rows[i].count.toLocaleString() + ' parcels with values in ' + dates[i] + '. ') +
            'Tap a year to colour the map. Parcels without history keep the current value.'
          }
        />
      ) : parcel ? (
        <FieldGroup.Section title={title}>
          <Text>No annual history is available for this parcel.</Text>
        </FieldGroup.Section>
      ) : null}
      {year !== undefined && (
        <FieldGroup.Section>
          <ListItem onPress={() => w.setMapChoice(undefined)}>Show current assessments</ListItem>
        </FieldGroup.Section>
      )}
    </>
  )
}

export function Amendments({ w }: { w: Workspace }) {
  const state = w.assessment
  if (!state) return null
  return (
    <FieldGroup.Section title="Zoning amendments">
      <Switch label="Show amendments" testID="assessment-amendments" value={state.shown} onValueChange={state.toggle} />
      {state.shown && !state.highlighted ? (
        state.failed ? (
          <ListItem onPress={state.retry}>Unable to open amendments · Retry</ListItem>
        ) : (
          <Text>Loading zoning amendments…</Text>
        )
      ) : null}
      {state.highlighted ? (
        <>
          <Picker
            accessibilityLabel="Adoption year"
            testID="amendment-year"
            selectedValue={state.year}
            onValueChange={state.choose}
          >
            <Picker.Item value="all" label="All years" />
            {state.highlighted.years.map((y) => (
              <Picker.Item key={y} value={y} label={y} />
            ))}
          </Picker>
          <Switch label="Include civic address matches" value={state.addresses} onValueChange={state.include} />
          <Text>
            {state.highlighted.count +
              ' highlighted footprints. Purple shows affected exhibits and PID or legal description matches. Orange shows address candidates that need verification.'}
          </Text>
        </>
      ) : null}
      {state.review ? (
        <ListItem onPress={() => state.display(undefined)}>{'Hide ' + state.review.label}</ListItem>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>Choose a property to see dated records, zoning and boundary comparisons.</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
