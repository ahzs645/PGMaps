import {
  CLIMATE_HEALTH_CATEGORIES,
  CLIMATE_HEALTH_CATEGORY_LABELS,
} from '@/maps/scorebuilder/constants/climateHealthMetrics'
import { Button, Column, FieldGroup, ListItem, Slider, Switch, Text } from '@expo/ui'
import { MINIMUM_DATA_COVERAGE } from '@/maps/scorebuilder/types'
import { Fragment, useState } from 'react'
import { Alert } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { FlexibleRow } from '../components/native/FlexibleRow'
import { Supporting } from '../components/native/Supporting'
import { Menu } from '../tools/controls'
import type { ToolProps } from '../tools/registry'
import { SeriesChart } from '../widgets/SeriesChart'
import { baseEdits, inputsDate, methods, modelTerms, type Model, type Edits, type Results } from './model'
import { MobilityEditor } from './MobilityEditor'
import { hasMobilityGrid } from './walkability'
import type { PaintedLayer } from './sources'

export function ModelEditor({
  compact,
  updatingGrid,
  model,
  edits,
  change,
  results,
  includeSparse,
  onIncludeSparse,
  host,
  slug,
  layer,
}: {
  updatingGrid?: boolean
  compact: boolean
  model: Model
  edits: Edits
  change: (e: Edits) => void
  results: Results
  includeSparse: boolean
  onIncludeSparse: (include: boolean) => void
  host: ToolProps
  slug: string
  layer?: PaintedLayer
}) {
  const [selected, pick] = useState(0)
  const [open, toggle] = useState(false)
  const editing = !compact && open
  const [rank, choose] = useState(0)
  const { settings, weights, factors } = model
  const terms = modelTerms(model, edits)
  const { key, weight: value, effect, share } = terms[selected]
  const canExclude = terms.some((t) => t.key !== key && t.weight !== 0 && t.effect.counted)
  const [previous, remember] = useState<Record<string, number>>({})
  const norm = edits.normal ?? settings.normalization
  const options = Object.keys(methods) as (keyof typeof methods)[]
  const method = edits.additive ? 'additive' : settings.aggregation
  const climate = method === 'climateHealthCategories'
  const categoryWeights = edits.categories ?? settings.climateHealth?.categoryWeights
  const standard = method === 'additive' || method === 'cumulativeBurden' || method === 'geometric'
  const top = results.slice(0, 10)
  const saved = host.models?.[slug]
  const save = async (e?: Edits) => {
    try {
      await host.saveModel(slug, e)
      if (!e) {
        remember({})
        change(baseEdits)
      }
      Alert.alert(e ? 'Model saved on this device' : 'Published model restored')
    } catch {
      Alert.alert('Could not save model')
    }
  }
  function update(w: number) {
    if (!w && !canExclude) return
    if (!w) remember((old) => ({ ...old, [key]: value }))
    change({ ...edits, weights: { ...edits.weights, [key]: w } })
  }
  const state = edits === baseEdits ? 'Published' : edits === saved ? 'Saved' : 'Edited'
  const coverage = results.length.toLocaleString() + ' of ' + model.rows.length.toLocaleString() + ' areas'
  const pending = updatingGrid ? ' · Recalculating grid…' : ''
  function editModel() {
    if (compact) host.reader?.choose('full')
    toggle(!editing)
  }
  if (compact) {
    return (
      <FieldGroup.Section>
        <FlexibleRow
          trailing={<Button variant="outlined" testID="edit-model" label="Edit model" onPress={editModel} />}
        >
          <Column spacing={3}>
            <Text textStyle={{ fontWeight: '600' }}>{edits === baseEdits ? 'Index Lab' : 'Index Lab · ' + state}</Text>
            <Supporting>{coverage + ' ranked' + pending}</Supporting>
          </Column>
        </FlexibleRow>
      </FieldGroup.Section>
    )
  }
  return (
    <>
      <FieldGroup.Section title="Index Lab">
        <ListItem
          testID="edit-model"
          onPress={editModel}
          supportingText={
            <Supporting>
              {[state, method.replace(/([A-Z])/g, ' $1').toLowerCase(), coverage].join(' · ') + pending}
            </Supporting>
          }
        >
          {editing ? 'Close editor' : 'Edit model'}
        </ListItem>
        {includeSparse || results.length !== model.rows.length ? (
          <Switch
            testID="coverage-filter"
            label={'Include areas below ' + Math.round(100 * MINIMUM_DATA_COVERAGE) + '% coverage'}
            value={includeSparse}
            onValueChange={onIncludeSparse}
          />
        ) : null}
        {editing ? (
          <>
            {hasMobilityGrid(slug) ? (
              <MobilityEditor key="mobility-grid" model={model} edits={edits} change={change} />
            ) : null}
            {settings.aggregation !== 'additive' ? (
              <Switch
                testID="switch-formula"
                label="Use weighted sum"
                value={!!edits.additive}
                onValueChange={(additive) => change({ ...edits, additive })}
              />
            ) : null}
            {climate
              ? CLIMATE_HEALTH_CATEGORIES.map((category) => (
                  <Fragment key={category}>
                    <Text>{CLIMATE_HEALTH_CATEGORY_LABELS[category] + ' · ' + categoryWeights[category]}</Text>
                    <Slider
                      testID={'climate-weight-' + category}
                      value={categoryWeights[category]}
                      min={0}
                      max={100}
                      step={0.1}
                      onValueChange={(value) => {
                        const categories = { ...categoryWeights, [category]: Math.round(value * 10) / 10 }
                        if (Object.values(categories).some((v) => v > 0)) change({ ...edits, categories })
                      }}
                    />
                  </Fragment>
                ))
              : null}
            {standard || climate ? (
              <>
                {standard ? (
                  <Column spacing={4}>
                    <Supporting>Normalization</Supporting>
                    <Menu
                      title="Normalization"
                      options={Object.values(methods)}
                      value={options.indexOf(norm)}
                      onChange={(i) => change({ ...edits, normal: options[i] })}
                    />
                  </Column>
                ) : null}
                <Column spacing={4}>
                  <Supporting>Factor</Supporting>
                  <Menu title="Factor" options={factors.map((f) => f.label)} value={selected} onChange={pick} />
                </Column>
                {effect.usesWeight ? (
                  <>
                    <Switch
                      testID="include-factor"
                      label="Include factor"
                      value={value !== 0}
                      disabled={value !== 0 && !canExclude}
                      onValueChange={(on) => update(on ? (previous[key] ?? weights[key]) : 0)}
                    />
                    {value !== 0 ? (
                      <>
                        {effect.usesSign ? (
                          <SegmentedPicker
                            label="Effect of higher values"
                            options={[
                              { value: 'up', label: 'Raises score' },
                              { value: 'down', label: 'Lowers score' },
                            ]}
                            value={value > 0 ? 'up' : 'down'}
                            onChange={(sign) => update(Math.abs(value) * (sign === 'up' ? 1 : -1))}
                          />
                        ) : (
                          <Supporting>{effect.summary}</Supporting>
                        )}
                        <Text>{'Weight · ' + Math.abs(value) + ' (' + share + '% of total weight)'}</Text>
                        <Slider
                          testID="factor-weight"
                          value={Math.abs(value)}
                          min={1}
                          max={100}
                          step={1}
                          onValueChange={(v) => update(Math.sign(value) * Math.round(v))}
                        />
                        <Supporting>{'Published weight · ' + weights[key]}</Supporting>
                      </>
                    ) : null}
                  </>
                ) : (
                  <Supporting>{effect.summary}</Supporting>
                )}
              </>
            ) : (
              <Text>This formula uses its own rules. Switch to a weighted sum to adjust individual factors.</Text>
            )}
            <ListItem testID="save-model" onPress={() => void save(edits)}>
              Save model on device
            </ListItem>
            <ListItem
              onPress={() => {
                remember({})
                change(saved ?? baseEdits)
              }}
            >
              Discard edits
            </ListItem>
            <ListItem
              testID="reset-model"
              onPress={() =>
                saved
                  ? Alert.alert('Remove saved model?', 'The published values will be restored.', [
                      { text: 'Cancel' },
                      { text: 'Restore', onPress: () => void save() },
                    ])
                  : change(baseEdits)
              }
            >
              Restore published model
            </ListItem>
          </>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>
            {'PGMaps-derived scores · Input snapshot ' +
              inputsDate() +
              '. Relative to the full study area. ' +
              (factors.some((f) => f.key.startsWith('cimd')) ? 'CIMD composites are derived by PGMaps. ' : '') +
              'Tap an area for rank and coverage.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {top.length > 0 && layer ? (
        <SeriesChart
          title="Highest scores"
          dates={top.map((r) => r.region.name)}
          first={top.map((r) => r.score)}
          names={['Score']}
          unit="/ 100"
          minimum={0}
          maximum={100}
          index={Math.min(rank, top.length - 1)}
          onSelect={(i) => {
            choose(i)
            const id = top[i]?.region.id.split(':').at(-1)
            const f = layer.source?.features.find((f) => String(f.properties?.[layer.style.layer.idProperty]) === id)
            const view = f && cameraFor(f.geometry)
            if (view) host.preview(view)
          }}
          caption="Select a bar to locate the area on the map."
        />
      ) : null}
    </>
  )
}
