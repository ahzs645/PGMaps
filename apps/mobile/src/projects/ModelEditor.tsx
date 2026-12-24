import {
  CLIMATE_HEALTH_CATEGORIES,
  CLIMATE_HEALTH_CATEGORY_LABELS,
} from '@/maps/scorebuilder/constants/climateHealthMetrics'
import { Button, Column, FieldGroup, ListItem, Slider, Switch, Text } from '@expo/ui'
import { MINIMUM_DATA_COVERAGE } from '@/maps/scorebuilder/types'
import { Fragment, useMemo, useState } from 'react'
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
import { AnalysisPanel } from './AnalysisPanel'
import { acceptsStudy } from './projectStudy'
import { StudyEditor } from './StudyEditor'
import { BoundaryEditor } from './BoundaryEditor'
import { RecipeEditor } from './RecipeEditor'
import type { ScoreBuilderRegion } from '@/maps/scorebuilder/types'
import type { ClusterExportColumns } from '@/maps/scorebuilder/lib/spatialPatternView'

export function ModelEditor({
  compact,
  captured,
  locate,
  updatingGrid,
  model,
  publishedModel,
  originalModel,
  saved: savedProject,
  regions,
  clusters,
  clusterLegend,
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
  captured?: string
  locate?: (id: string) => void
  compact: boolean
  model: Model
  publishedModel?: Model
  originalModel: Model
  saved?: Edits
  regions?: ScoreBuilderRegion[]
  clusters?: ClusterExportColumns | null
  clusterLegend?: import('@/lib/mapApps/labMapImage').MapImageLegend | null
  edits: Edits
  change: (e: Edits) => void
  results: Results
  includeSparse: boolean
  onIncludeSparse: (include: boolean) => void
  host: ToolProps
  slug: string
  layer?: PaintedLayer
}) {
  const [selection, pick] = useState(0)
  const [open, toggle] = useState(false)
  const editing = !compact && open
  const [rank, choose] = useState(0)
  const { settings, weights, factors } = model
  const terms = modelTerms(model, edits)
  const selected = selection < terms.length ? selection : 0
  const { key, weight: value, effect, shareText } = terms[selected]
  const canExclude = terms.some((t) => t.key !== key && t.weight !== 0 && t.effect.counted)
  const [previous, remember] = useState<Record<string, number>>({})
  const norm = edits.normal ?? settings.normalization
  const options = Object.keys(methods) as (keyof typeof methods)[]
  const method = edits.additive ? 'additive' : settings.aggregation
  const climate = method === 'climateHealthCategories'
  const categoryWeights = edits.categories ?? settings.climateHealth?.categoryWeights
  const standard = method === 'additive' || method === 'cumulativeBurden' || method === 'geometric'
  const top = results.slice(0, 10)
  const stored = host.models?.[slug]
  const snapshot = captured ?? inputsDate()
  const saved = useMemo(
    () =>
      publishedModel ? savedProject : stored && acceptsStudy(originalModel, stored, captured) ? stored : undefined,
    [stored, publishedModel, originalModel, captured, savedProject],
  )
  const save = async (e?: Edits) => {
    try {
      const next = e && { ...e, captured: snapshot }
      await host.saveModel(slug, next)
      if (next && next !== e) change(next)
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
  const pending = (edits.study ? ' · Custom area' : '') + (updatingGrid ? ' · Recalculating grid…' : '')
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
            <Supporting>{coverage + ' ranked' + pending + ' · ' + snapshot}</Supporting>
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
        {stored && !saved ? (
          <Supporting>
            Saved inputs have changed. Field opened the published model. Save again to replace the old edit.
          </Supporting>
        ) : null}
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
            {publishedModel ? (
              <BoundaryEditor
                original={originalModel}
                model={model}
                edits={edits}
                change={(next) => {
                  pick(0)
                  remember({})
                  choose(0)
                  change(next)
                }}
              />
            ) : null}
            {publishedModel ? (
              <StudyEditor
                key={publishedModel.slug}
                model={publishedModel}
                edits={edits}
                layer={layer}
                change={change}
                host={host}
                canImport={method === 'additive' || method === 'geometric'}
                selectFactor={pick}
              />
            ) : null}
            {hasMobilityGrid(model.slug) ? (
              <MobilityEditor key="mobility-grid" model={model} edits={edits} change={change} />
            ) : null}
            {settings.aggregation !== 'additive' ? (
              <Switch
                testID="switch-formula"
                label="Use weighted sum"
                value={!!edits.additive}
                disabled={!!edits.points || !!edits.recipes?.length}
                onValueChange={(additive) => change({ ...edits, additive })}
              />
            ) : null}
            {method === 'additive' || method === 'geometric' ? (
              <RecipeEditor
                key={model.slug + '-' + (edits.recipes?.length ?? 0)}
                source={publishedModel ?? originalModel}
                model={model}
                edits={edits}
                change={change}
                selectFactor={pick}
                layer={layer}
                regions={regions}
              />
            ) : (
              <Supporting>Switch to a weighted sum to create custom metrics.</Supporting>
            )}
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
                  <Supporting>
                    {'Factors · ' + terms.filter((t) => t.weight !== 0).length + ' of ' + factors.length + ' included'}
                  </Supporting>
                  <Menu
                    testID="model-factor"
                    title="Factor"
                    options={terms.map((t) => (t.weight ? t.label : 'Off · ' + t.label))}
                    value={selected}
                    onChange={pick}
                  />
                </Column>
                {effect.usesWeight ? (
                  <>
                    <Switch
                      testID="include-factor"
                      label="Include factor"
                      value={value !== 0}
                      disabled={value !== 0 && !canExclude}
                      onValueChange={(on) => update(on ? (previous[key] ?? (weights[key] || 10)) : 0)}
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
                        <Text>{'Weight · ' + Math.abs(value) + (shareText ? ' (' + shareText + ')' : '')}</Text>
                        <Slider
                          testID="factor-weight"
                          value={Math.abs(value)}
                          min={1}
                          max={100}
                          step={1}
                          onValueChange={(v) => update(Math.sign(value) * Math.round(v))}
                        />
                        <Supporting>{'Published weight · ' + (weights[key] ?? 0)}</Supporting>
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
                stored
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
              snapshot +
              (edits.study ? '. Scores are relative to the selected areas. ' : '. Relative to the full study area. ') +
              (factors.some((f) => f.key.startsWith('cimd')) ? 'CIMD composites are derived by PGMaps. ' : '') +
              'Tap an area for rank and coverage.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {editing && results.length ? (
        <AnalysisPanel
          host={host}
          clusterLegend={clusterLegend}
          model={model}
          edits={edits}
          layer={layer}
          regions={regions}
          clusters={clusters}
          results={results}
          captured={snapshot}
        />
      ) : null}
      {top.length > 0 && (layer || locate) ? (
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
            if (locate && id) return locate(id)
            if (!layer) return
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
