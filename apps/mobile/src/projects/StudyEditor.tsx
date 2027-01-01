import { ListItem, Switch, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { MAX_USER_DATASET_FILE_BYTES } from '@/maps/scorebuilder/lib/parseUserDataset'
import { recipeBoundaryLabel } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { Supporting } from '../components/native/Supporting'
import { readDocument } from '../native/documents'
import type { ToolProps } from '../tools/registry'
import { countMetric, importPointCounts, studyInView } from './projectStudy'
import { recipePlan } from './recipeColumns'
import type { Edits, Model } from './model'
import type { PaintedLayer } from './sources'
import { RowContent } from '../components/native/RowContent'

function AreaSelection({
  model,
  edits,
  layer,
  host,
  apply,
  cancel,
}: {
  model: Model
  edits: Edits
  layer?: PaintedLayer
  host: ToolProps
  apply: (ids?: string[]) => void
  cancel: () => void
}) {
  const [ids, set] = useState(() => new Set(edits.study))
  const [query, find] = useState('')
  const [limit, more] = useState(8)
  const search = useNativeState('')
  const found = model.rows.filter(({ region }) =>
    (region.name + ' ' + region.id.split(':').at(-1)).toLowerCase().includes(query.trim().toLowerCase()),
  )
  async function selectExtent() {
    if (!layer) return
    try {
      const view = await host.currentView()
      if (!view) throw Error('Wait for the map to finish moving.')
      set(new Set(studyInView(model, layer, view.bounds)))
    } catch (error) {
      Alert.alert('Could not select areas', String(error))
    }
  }
  return (
    <>
      <RowContent>
        <Supporting>
          Choose at least two areas. PGMaps recalculates all scores against the selection. Changing the coverage filter
          only hides results.
        </Supporting>
      </RowContent>
      {layer ? (
        <ListItem testID="study-in-view" onPress={() => void selectExtent()}>
          Select areas in map view
        </ListItem>
      ) : null}
      <RowContent>
        <TextInput
          value={search}
          accessibilityLabel="Find study area"
          placeholder="Find by name or code"
          returnKeyType="done"
          onChangeText={(value) => {
            find(value)
            more(8)
          }}
        />
        {found.slice(0, limit).map(({ region: { id, name } }, i) => (
          <Switch
            key={id}
            testID={'study-area-' + i}
            value={ids.has(id)}
            label={name}
            onValueChange={(included) =>
              set((current) => {
                const next = new Set(current)
                if (included) next.add(id)
                else next.delete(id)
                return next
              })
            }
          />
        ))}
        {!found.length ? <Text>No matches</Text> : null}
      </RowContent>
      {found.length > limit ? <ListItem onPress={() => more(limit + 10)}>Show more areas</ListItem> : null}
      {ids.size ? <ListItem onPress={() => set(new Set())}>Clear selection</ListItem> : null}
      <ListItem
        testID="apply-study"
        onPress={ids.size < 2 ? undefined : () => apply(ids.size === model.rows.length ? undefined : [...ids])}
      >
        {'Apply selection · ' + ids.size.toLocaleString()}
      </ListItem>
      <ListItem onPress={cancel}>Cancel selection</ListItem>
    </>
  )
}

export function StudyEditor({
  model,
  edits,
  change,
  layer,
  host,
  canImport,
  selectFactor,
}: {
  model: Model
  edits: Edits
  change: (next: Edits) => void
  layer?: PaintedLayer
  host: ToolProps
  canImport: boolean
  selectFactor: (index: number) => void
}) {
  const [choosing, choose] = useState(false)
  const [loading, busy] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [edits, model])
  const { key } = countMetric
  async function add() {
    if (!layer || loading) return
    task.current?.abort()
    const controller = (task.current = new AbortController())
    const { signal } = controller
    busy(true)
    try {
      const data = await readDocument('lab', async (file, name) => {
        if (file.size > MAX_USER_DATASET_FILE_BYTES)
          throw Error('Choose a file up to ' + MAX_USER_DATASET_FILE_BYTES / 1024 / 1024 + ' MB.')
        return importPointCounts(model, layer, await file.text(), name, signal)
      })
      if (!data || signal.aborted) return
      Alert.alert(
        'Add point count?',
        [
          data.matched.toLocaleString() + ' areas contain points. The new factor starts at weight 10.',
          ...data.warnings,
          'Only area totals are kept when you save the model.',
        ].join('\n'),
        [
          { text: 'Cancel' },
          {
            text: 'Add factor',
            onPress: () => {
              if (signal.aborted) return
              selectFactor(model.factors.length)
              change({ ...edits, points: data.counts, weights: { ...edits.weights, [key]: 10 } })
            },
          },
        ],
      )
    } catch (error) {
      if (!signal.aborted) Alert.alert('Could not import points', String(error))
    } finally {
      if (task.current === controller) busy(false)
    }
  }
  function remove() {
    const weights = { ...edits.weights }
    delete weights[key]
    try {
      recipePlan(model, edits.recipes ?? [])
    } catch {
      Alert.alert('Keep the point count', 'A custom formula still uses it. Change that formula first.')
      return
    }
    if (
      !model.factors.some((f) => weights[f.key] ?? model.weights[f.key]) &&
      !edits.recipes?.some(({ recipe }) => weights[recipe.id])
    ) {
      Alert.alert('Include another factor first')
      return
    }
    selectFactor(0)
    change({ ...edits, weights, points: undefined })
  }
  const label = recipeBoundaryLabel(model.rows[0].region.level)
  return (
    <>
      <ListItem
        testID="model-study"
        onPress={() => choose(!choosing)}
        supportingText={
          <Supporting>
            {label +
              ' · ' +
              (edits.study
                ? edits.study.length.toLocaleString() + ' selected'
                : 'All ' + model.rows.length.toLocaleString())}
          </Supporting>
        }
      >
        {choosing ? 'Close selection' : 'Study area'}
      </ListItem>
      {choosing ? (
        <AreaSelection
          model={model}
          edits={edits}
          host={host}
          layer={layer}
          cancel={() => choose(false)}
          apply={(study) => {
            change({ ...edits, study })
            choose(false)
          }}
        />
      ) : null}
      {edits.study ? (
        <ListItem
          testID="full-study"
          onPress={() => {
            change({ ...edits, study: undefined })
            choose(false)
          }}
        >
          Use full study area
        </ListItem>
      ) : null}
      {edits.points ? (
        <ListItem testID="drop-points" onPress={remove}>
          Remove imported point count
        </ListItem>
      ) : canImport && layer ? (
        <ListItem
          testID="model-import"
          onPress={loading ? undefined : () => void add()}
          supportingText={
            <Supporting>Count points per area from CSV, TSV or GeoJSON. Coordinates stay on this device.</Supporting>
          }
        >
          {loading ? 'Counting points…' : 'Import point data'}
        </ListItem>
      ) : (
        <RowContent>
          <Supporting>
            {!canImport
              ? 'Choose weighted sum to import point data.'
              : 'Show the index score layer to import point data.'}
          </Supporting>
        </RowContent>
      )}
    </>
  )
}
