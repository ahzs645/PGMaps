import {
  CLIMATE_HEALTH_CATEGORIES,
  CLIMATE_HEALTH_CATEGORY_LABELS,
} from '@/maps/scorebuilder/constants/climateHealthMetrics'
import { FieldGroup, ListItem, Slider, Text } from '@expo/ui'
import { MINIMUM_DATA_COVERAGE } from '@/maps/scorebuilder/types'
import { Fragment, useState } from 'react'
import { Alert } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import { Menu } from '../tools/controls'
import type { ToolProps } from '../tools/registry'
import { SeriesChart } from '../widgets/SeriesChart'
import { baseEdits, inputsDate, methods, type Model, type Edits, type Results } from './model'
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
  const { key, label } = factors[selected]
  const value = edits.weights[key] ?? weights[key]
  const norm = edits.normal ?? settings.normalization
  const options = Object.keys(methods) as (keyof typeof methods)[]
  const method = edits.additive ? 'additive' : settings.aggregation
  const climate = method === 'climateHealthCategories'
  const categoryWeights = edits.categories ?? settings.climateHealth?.categoryWeights
  const standard = method === 'additive' || method === 'cumulativeBurden'
  const top = results.slice(0, 10)
  const saved = host.models?.[slug]
  const save = async (e?: Edits) => {
    try {
      await host.saveModel(slug, e)
      if (!e) change(baseEdits)
      Alert.alert(e ? 'Model saved on this device' : 'Published model restored')
    } catch {
      Alert.alert('Could not save model')
    }
  }
  function update(w: number) {
    if (!w && !factors.some((f) => f.key !== key && (edits.weights[f.key] ?? weights[f.key]) !== 0)) return
    change({ ...edits, weights: { ...edits.weights, [key]: w } })
  }
  return (
    <>
      <FieldGroup.Section title="Index Lab">
        <Text>
          {(edits === baseEdits ? 'Published' : edits === saved ? 'Saved' : 'Edited') +
            ' · ' +
            method.replace(/([A-Z])/g, ' $1').toLowerCase() +
            ' · ' +
            results.length +
            ' of ' +
            model.rows.length +
            ' areas'}
        </Text>
        {updatingGrid ? <Text>Recalculating the grid… Showing the last available map.</Text> : null}
        <ListItem
          testID="edit-model"
          onPress={() => {
            if (compact) host.reader?.choose('full')
            toggle(!editing)
          }}
        >
          {editing ? 'Close editor' : 'Edit model'}
        </ListItem>
        {!compact && (includeSparse || results.length !== model.rows.length) ? (
          <ListItem testID="coverage-filter" onPress={() => onIncludeSparse(!includeSparse)}>
            {(includeSparse ? 'Hide' : 'Include') +
              ' areas below ' +
              Math.round(100 * MINIMUM_DATA_COVERAGE) +
              '% coverage'}
          </ListItem>
        ) : null}
        {editing ? (
          <>
            {hasMobilityGrid(slug) ? <MobilityEditor model={model} edits={edits} change={change} /> : null}
            {settings.aggregation !== 'additive' ? (
              <ListItem testID="switch-formula" onPress={() => change({ ...edits, additive: !edits.additive })}>
                {edits.additive ? 'Use original formula' : 'Switch to weighted sum'}
              </ListItem>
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
                  <>
                    <Text>Normalization</Text>
                    <Menu
                      title="Normalization"
                      options={Object.values(methods)}
                      value={options.indexOf(norm)}
                      onChange={(i) => change({ ...edits, normal: options[i] })}
                    />
                  </>
                ) : null}
                <Text>Factor</Text>
                <Menu title="Factor" options={factors.map((f) => f.label)} value={selected} onChange={pick} />
                <Text>{label + ' · ' + value + ' (published ' + weights[key] + ')'}</Text>
                <Slider
                  testID="factor-weight"
                  value={value}
                  min={method === 'additive' ? -100 : 0}
                  max={100}
                  step={1}
                  onValueChange={(v) => update(Math.round(v))}
                />
                <ListItem testID="increase-weight" onPress={() => update(Math.min(100, value + 5))}>
                  Increase weight by 5
                </ListItem>
              </>
            ) : (
              <Text>This formula uses its own rules. Switch to a weighted sum to adjust individual factors.</Text>
            )}
            <ListItem testID="save-model" onPress={() => void save(edits)}>
              Save model on device
            </ListItem>
            <ListItem onPress={() => change(saved ?? baseEdits)}>Discard edits</ListItem>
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
        {!compact ? (
          <FieldGroup.SectionFooter>
            <Text>
              {'PGMaps-derived scores · Input snapshot ' +
                inputsDate() +
                '. Relative to the full study area. ' +
                (factors.some((f) => f.key.startsWith('cimd')) ? 'CIMD composites are derived by PGMaps. ' : '') +
                'Tap an area for rank and coverage.'}
            </Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {!compact && top.length > 0 && layer ? (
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
