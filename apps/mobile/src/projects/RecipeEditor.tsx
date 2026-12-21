import { Column, ListItem, TextInput, useNativeState } from '@expo/ui'
import { useState, useRef, useEffect } from 'react'
import { Alert } from 'react-native'
import { SCORE_BUILDER_DATASETS } from '@/maps/scorebuilder/lib/datasetCatalog'
import { CENSUS_COMPOSER_PRESETS, censusPresetToMetricRecipe } from '@/maps/scorebuilder/lib/censusComposer'
import {
  slugifyMetricId,
  pointFilters,
  pointOperations,
  pointFilterOperators,
  pointFilterDraft,
  type PointFilterDraft,
} from '@/maps/scorebuilder/lib/customRecipes'
import { recipeFormulaPreview, type MetricRecipe, type MetricRecipeSource } from '@/maps/scorebuilder/lib/metricRecipes'
import { MAX_USER_DATASET_FILE_BYTES, parseUserDatasetText } from '@/maps/scorebuilder/lib/parseUserDataset'
import type { ScoreBuilderRegion } from '@/maps/scorebuilder/types'
import { Supporting } from '../components/native/Supporting'
import { Menu } from '../components/native/Menu'
import { reader } from '../maps/source'
import { readDocument } from '../native/documents'
import type { Model, Edits } from './model'
import type { PaintedLayer } from './sources'
import { editRecipe, type RecipeColumn } from './recipeColumns'
import { layerBoundaries } from './projectStudy'
import { censusValues, pointSource, pointValues } from './recipeInputs'
import { RowContent } from '../components/native/RowContent'

type Props = {
  source: Model
  model: Model
  edits: Edits
  change: (e: Edits) => void
  selectFactor: (i: number) => void
  layer?: PaintedLayer
  regions?: ScoreBuilderRegion[]
}
const formats = ['count', 'density', 'ratio', 'percent', 'index'] as const
type FilterRow = PointFilterDraft & { id: number }
function RecipeFilter({
  row,
  index,
  update,
  remove,
}: {
  row: FilterRow
  index: number
  update: (patch: Partial<PointFilterDraft>) => void
  remove: () => void
}) {
  const field = useNativeState(row.field)
  const value = useNativeState(row.value)
  const list = row.operator === 'in' || row.operator === 'notIn'
  const label = 'Filter ' + (index + 1)
  return (
    <Column spacing={4}>
      <TextInput
        value={field}
        placeholder="Optional filter field"
        accessibilityLabel={label + ' field'}
        onChangeText={(field) => update({ field })}
        returnKeyType="done"
      />
      {row.field.trim() ? (
        <>
          <Menu
            title={label}
            testID={'recipe-operator-' + index}
            value={pointFilterOperators.findIndex((o) => o.value === row.operator)}
            options={pointFilterOperators.map((o) => o.label)}
            onChange={(i) => update({ operator: pointFilterOperators[i].value })}
          />
          {row.operator !== 'exists' ? (
            <TextInput
              value={value}
              placeholder={list ? 'Comma-separated values' : 'Value'}
              accessibilityLabel={label + ' value'}
              onChangeText={(value) => update({ value })}
              returnKeyType="done"
            />
          ) : null}
        </>
      ) : null}
      <ListItem testID={'recipe-filter-remove-' + index} onPress={remove}>
        {'Remove filter ' + (index + 1)}
      </ListItem>
    </Column>
  )
}

function RecipeForm({
  source,
  model,
  edits,
  change,
  selectFactor,
  layer,
  regions,
  close,
  column,
}: Props & { close: () => void; column?: RecipeColumn }) {
  const original = column?.recipe
  const [label, setLabel] = useState(original?.label ?? '')
  const name = useNativeState(label)
  const [expression, write] = useState(original?.expression ?? '')
  const formula = useNativeState(expression)
  const choices = model.factors.slice(0, original ? model.factors.findIndex((f) => f.key === original.id) : undefined)
  const [selected, pick] = useState(0)
  const [worse, flip] = useState(original?.direction === 'higherIsWorse')
  const [format, setFormat] = useState<MetricRecipe['format']>(original?.format ?? 'index')
  const [sourceId, chooseSource] = useState<MetricRecipeSource>(original?.source ?? 'custom')
  const [operation, op] = useState(
    Math.max(
      0,
      pointOperations.findIndex((o) => o.value === original?.operation),
    ),
  )
  const [preset, setPreset] = useState(
    Math.max(
      0,
      CENSUS_COMPOSER_PRESETS.findIndex((p) => p.numerator.vector === original?.censusNumerator?.vector),
    ),
  )
  const [filters, setFilters] = useState<FilterRow[]>(() =>
    (original?.filters ?? []).map((filter, id) => ({ ...pointFilterDraft(filter), id })),
  )
  const nextFilter = useRef(filters.length)
  const [property, setProperty] = useState(original?.propertyField ?? '')
  const [metres, setMetres] = useState(String(original?.radiusMeters ?? 800))
  const radius = useNativeState(metres),
    attribute = useNativeState(property)
  const [pending, setPending] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [source, edits])
  const area = source.rows[0].region
  const sources = [
    { id: 'custom' as const, label: 'Formula from factors' },
    { id: 'user.field' as const, label: 'Import points from a file' },
    ...SCORE_BUILDER_DATASETS.filter(
      (d) =>
        d.id === 'restaurants' ||
        (d.id === 'census' && area.source === 'census' && ['da', 'ct'].includes(area.level)) ||
        (d.id.startsWith('healthyplanPg.') &&
          ['ct', 'da', 'communityPolygon', 'elementarySchoolCatchment'].includes(area.level)),
    ),
  ]
  const derived = sourceId === 'custom'
  const census = sourceId === 'census'
  const action = pointOperations[operation]
  const near = action.value === 'countWithinCentroidRadius' || action.value === 'accessWithinCentroidRadius'
  const title =
    label.trim() || (census ? CENSUS_COMPOSER_PRESETS[preset].label : derived ? 'Custom formula' : action.label)
  const id = original?.id ?? slugifyMetricId(title)
  const recipe: MetricRecipe = census
    ? { ...censusPresetToMetricRecipe(CENSUS_COMPOSER_PRESETS[preset]), label: title, id }
    : {
        source: sourceId,
        id,
        label: title,
        direction: worse ? 'higherIsWorse' : 'higherIsBetter',
        proxyLevel: 'experimental',
        operation: derived ? 'derivedExpression' : action.value,
        expression: derived ? expression : undefined,
        format: derived ? format : action.format,
        radiusMeters: !derived && near ? Number(metres) : undefined,
        propertyField: !derived && action.value === 'averagePropertyInPolygon' ? property.trim() : undefined,
        filters: derived ? undefined : pointFilters(filters),
      }
  function apply(next: Edits) {
    const idx = original ? model.factors.findIndex((t) => t.key === original.id) : model.factors.length
    selectFactor(idx)
    change(next)
    close()
  }
  async function save() {
    if (pending) return
    task.current?.abort()
    const controller = (task.current = new AbortController())
    const { signal } = controller
    setPending(true)
    try {
      let values: Record<string, number> | undefined
      let warnings: string[] = []
      if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(id))
        throw Error('Start the name with a letter so it can be used in other formulas.')
      if (!derived) {
        const data = reader(signal)
        if (census) values = await censusValues(recipe, source, data)
        else {
          const boundaries = regions ?? (layer ? layerBoundaries(source, layer) : [])
          if (boundaries.length !== source.rows.length)
            throw Error('Show all index score boundaries before adding point data.')
          const parsed =
            sourceId === 'user.field'
              ? await readDocument('lab', async (file, name) => {
                  if (file.size > MAX_USER_DATASET_FILE_BYTES)
                    throw Error('Use a file of at most ' + MAX_USER_DATASET_FILE_BYTES / 1024 / 1024 + ' MB.')
                  return parseUserDatasetText(await file.text(), name)
                })
              : { collection: await pointSource(recipe, data), warnings: [] }
          if (!parsed || signal.aborted) return
          const result = await pointValues(recipe, boundaries, parsed.collection, signal)
          if (!result) return
          values = result.values
          warnings = parsed.warnings
        }
      }
      if (signal.aborted) return
      const next = editRecipe(source, edits, { recipe, values }, original?.id)
      if (warnings.length)
        Alert.alert('Review imported data', warnings.join('\n'), [
          { text: 'Cancel' },
          {
            text: 'Use data',
            onPress: () => {
              if (!signal.aborted) apply(next)
            },
          },
        ])
      else apply(next)
    } catch (error) {
      if (!signal.aborted) Alert.alert('Check this recipe', error instanceof Error ? error.message : String(error))
    } finally {
      if (task.current === controller) setPending(false)
    }
  }
  return (
    <>
      <RowContent>
        <Column spacing={5}>
          <Supporting>Recipe source</Supporting>
          <Menu
            title="Recipe source"
            testID="recipe-source"
            options={sources.map((s) => s.label)}
            value={Math.max(
              0,
              sources.findIndex((s) => s.id === sourceId),
            )}
            onChange={(i) => {
              if (sourceId !== sources[i].id) setFilters([])
              chooseSource(sources[i].id)
            }}
          />
          <TextInput
            value={name}
            placeholder="Name this factor"
            accessibilityLabel="Factor name"
            onChangeText={setLabel}
            returnKeyType="done"
          />
        </Column>
        {derived ? (
          <Column spacing={5}>
            <Supporting>
              Choose a factor to insert its identifier. Use arithmetic, parentheses, min, max or mean.
            </Supporting>
            <Menu
              title="Insert factor"
              testID="recipe-factor"
              value={selected}
              options={choices.map((f) => f.label)}
              onChange={pick}
            />
            <ListItem
              testID="recipe-insert"
              onPress={() => {
                const next = expression + choices[selected].key
                formula.set(next)
                write(next)
              }}
            >
              {'Insert ' + choices[selected].key}
            </ListItem>
            <TextInput
              value={formula}
              accessibilityLabel="Formula"
              placeholder="Enter a formula"
              onChangeText={write}
              returnKeyType="done"
            />
          </Column>
        ) : census ? (
          <Menu
            title="Census variable"
            testID="recipe-census"
            value={preset}
            options={CENSUS_COMPOSER_PRESETS.map((p) => p.label)}
            onChange={setPreset}
          />
        ) : (
          <Column spacing={6}>
            <Menu
              title="Operation"
              testID="recipe-operation"
              value={operation}
              options={pointOperations.map((o) => o.label)}
              onChange={op}
            />
            {near ? (
              <TextInput
                value={radius}
                placeholder="Radius in metres"
                accessibilityLabel="Radius in metres"
                onChangeText={setMetres}
                returnKeyType="done"
              />
            ) : null}
            {action.value === 'averagePropertyInPolygon' ? (
              <TextInput
                value={attribute}
                placeholder="Numeric field"
                accessibilityLabel="Numeric field"
                onChangeText={setProperty}
                returnKeyType="done"
              />
            ) : null}
            {filters.length > 1 ? <Supporting>Points must match every filter.</Supporting> : null}
            {filters.map((row, index) => (
              <RecipeFilter
                key={row.id}
                row={row}
                index={index}
                remove={() => setFilters((current) => current.filter((f) => f.id !== row.id))}
                update={(patch) =>
                  setFilters((current) => current.map((f) => (f.id === row.id ? { ...f, ...patch } : f)))
                }
              />
            ))}
            <ListItem
              testID="recipe-add-filter"
              onPress={() => {
                const id = nextFilter.current++
                setFilters((current) => [...current, { ...pointFilterDraft(), id }])
              }}
            >
              Add filter
            </ListItem>
            {sourceId === 'restaurants' ? (
              <Supporting>Filter by name or rating. Ratings are Low, Moderate, High and Unknown.</Supporting>
            ) : null}
            {sourceId === 'user.field' ? (
              <Supporting>
                Choose CSV, TSV or GeoJSON when applying. Only the recipe and regional totals stay on this device.
                Editing requires choosing the file again.
              </Supporting>
            ) : null}
          </Column>
        )}
        {!census ? (
          <Column spacing={4}>
            <Menu
              title="Direction"
              options={['Higher helps', 'Higher hurts']}
              value={worse ? 1 : 0}
              onChange={(n) => flip(n === 1)}
            />
            {derived ? (
              <Menu
                title="Format"
                value={formats.indexOf(format)}
                options={['Count', 'Density', 'Ratio', 'Percent', 'Index']}
                onChange={(i) => setFormat(formats[i])}
              />
            ) : null}
          </Column>
        ) : null}
        <Supporting>{recipeFormulaPreview(recipe)}</Supporting>
      </RowContent>
      <ListItem testID="recipe-apply" onPress={pending ? undefined : () => void save()}>
        {pending ? 'Calculating…' : original ? 'Apply recipe' : 'Add recipe metric'}
      </ListItem>
      {original ? (
        <ListItem
          testID="recipe-remove"
          onPress={() => {
            try {
              const next = editRecipe(source, edits, undefined, original.id)
              selectFactor(0)
              change(next)
              close()
            } catch {
              Alert.alert('Keep this factor', 'Another formula depends on it or it is the last weighted factor.')
            }
          }}
        >
          Remove this factor
        </ListItem>
      ) : null}
      <ListItem onPress={close}>Cancel</ListItem>
    </>
  )
}

export function RecipeEditor(props: Props) {
  const [editing, edit] = useState<string>()
  const columns = props.edits.recipes ?? []
  const current = columns.find((c) => c.recipe.id === editing)
  return (
    <>
      <ListItem
        testID="model-recipe"
        onPress={() => edit(editing ? undefined : ':new')}
        supportingText={<Supporting>Combine factors or measure new data by area.</Supporting>}
      >
        {editing ? 'Close recipe editor' : 'Create a metric'}
      </ListItem>
      {editing ? (
        <RecipeForm key={editing} {...props} column={current} close={() => edit(undefined)} />
      ) : (
        columns.map(({ recipe }, i) => (
          <ListItem
            key={recipe.id}
            testID={'edit-recipe-' + i}
            onPress={() => edit(recipe.id)}
            supportingText={<Supporting>{recipeFormulaPreview(recipe)}</Supporting>}
          >
            {'Edit ' + recipe.label}
          </ListItem>
        ))
      )}
      {columns.some((c) => c.values) ? (
        <RowContent>
          <Supporting>
            A web link opens the starting model. Ranked exports can include local area values and calculated scores.
          </Supporting>
        </RowContent>
      ) : null}
    </>
  )
}
