import { FieldGroup, ListItem, Slider, Text } from '@expo/ui'
import { useState } from 'react'
import { Alert } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import { Menu } from '../tools/controls'
import type { ToolProps } from '../tools/registry'
import { SeriesChart } from '../widgets/SeriesChart'
import { baseEdits, inputsDate, methods, type Model, type Edits, type Results } from './model'
import type { PaintedLayer } from './sources'

export function ModelEditor({
  model,
  edits,
  change,
  results,
  host,
  slug,
  layer,
}: {
  model: Model
  edits: Edits
  change: (e: Edits) => void
  results: Results
  host: ToolProps
  slug: string
  layer?: PaintedLayer
}) {
  const [selected, pick] = useState(0)
  const [editing, toggle] = useState(false)
  const [rank, choose] = useState(0)
  const { settings, weights, factors } = model
  const { key, label } = factors[selected]
  const value = edits.weights[key] ?? weights[key]
  const norm = edits.normal ?? settings.normalization
  const options = Object.keys(methods) as (keyof typeof methods)[]
  const method = edits.additive ? 'additive' : settings.aggregation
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
            ' areas'}
        </Text>
        <ListItem testID="edit-model" onPress={() => toggle(!editing)}>
          {editing ? 'Close editor' : 'Edit model'}
        </ListItem>
        {editing ? (
          <>
            {settings.aggregation !== 'additive' ? (
              <ListItem testID="switch-formula" onPress={() => change({ ...edits, additive: !edits.additive })}>
                {edits.additive ? 'Use original formula' : 'Switch to weighted sum'}
              </ListItem>
            ) : null}
            {standard ? (
              <>
                <Text>Normalization</Text>
                <Menu
                  title="Normalization"
                  options={Object.values(methods)}
                  value={options.indexOf(norm)}
                  onChange={(i) => change({ ...edits, normal: options[i] })}
                />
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
        <FieldGroup.SectionFooter>
          <Text>
            {'PGMaps-derived scores · Input snapshot ' +
              inputsDate +
              '. Relative to the full study area. CIMD composites are derived by PGMaps. Tap an area for rank and coverage.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {top.length && layer ? (
        <SeriesChart
          title="Highest scores"
          dates={top.map((r) => r.region.name)}
          first={top.map((r) => r.score)}
          names={['Score']}
          unit="/ 100"
          minimum={0}
          maximum={100}
          index={rank}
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
