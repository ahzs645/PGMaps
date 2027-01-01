import { ListItem, Slider, Switch, Text } from '@expo/ui'
import { useState } from 'react'
import {
  WALKABILITY_FACTOR_GROUPS,
  HEATMAP_OPTIONS,
  isFactorDroppedByOptions,
  normalizeHeatmapOptions,
} from '@/maps/pgdata/walkabilityFactors'
import {
  encodeWalkabilitySurfaceTuning,
  createReportFidelityWalkabilitySurfaceTuning,
  type WalkabilitySurfaceTuning,
} from '@/maps/scorebuilder/lib/walkabilitySurface'
import { Menu } from '../tools/controls'
import { tuningFor } from './walkability'
import type { Model, Edits } from './model'
import { RowContent } from '../components/native/RowContent'

export function MobilityEditor({
  model,
  edits,
  change,
}: {
  model: Model
  edits: Edits
  change: (value: Edits) => void
}) {
  const tuning = tuningFor(model, edits)
  const update = (v: WalkabilitySurfaceTuning) => change({ ...edits, surface: encodeWalkabilitySurfaceTuning(v) ?? '' })
  return <StudyFactors tuning={tuning} update={update} model />
}

export function StudyFactors({
  tuning,
  update,
  model = false,
}: {
  tuning: WalkabilitySurfaceTuning
  update: (value: WalkabilitySurfaceTuning) => void
  model?: boolean
}) {
  const [factor, select] = useState(0)
  const [options, show] = useState(false)
  const [previous, remember] = useState<Record<string, number>>({})
  const { ref, label, method } = WALKABILITY_FACTOR_GROUPS[factor]
  const weight = tuning.factorWeights[ref] ?? 1
  const setWeight = (next: number) => {
    if (!next && weight) remember((old) => ({ ...old, [ref]: weight }))
    update({ ...tuning, factorWeights: { ...tuning.factorWeights, [ref]: next } })
  }
  return (
    <>
      <RowContent>
        <Text textStyle={{ fontWeight: '600' }}>Mobility Index · 30 m grid</Text>
        {model ? (
          <Menu
            title="Grid weights"
            options={['Follow model weights', 'Study factors']}
            value={tuning.enabled ? 1 : 0}
            onChange={(n) => update({ ...tuning, enabled: n === 1 })}
          />
        ) : null}
      </RowContent>
      {tuning.enabled ? (
        <>
          <RowContent>
            {model ? (
              <Text>The grid follows study factors. The model weights below control the area rankings.</Text>
            ) : null}
            <Menu
              title="Study factor"
              options={WALKABILITY_FACTOR_GROUPS.map((f) => f.ref + ' · ' + f.label)}
              value={factor}
              onChange={select}
            />
            <Text>{label + ' · ' + method}</Text>
            {isFactorDroppedByOptions(ref, tuning.options) ? (
              <Text>Excluded by grid options</Text>
            ) : (
              <>
                <Text>{'Weight · ' + weight + '×'}</Text>
                <Slider
                  testID="study-factor"
                  min={0}
                  max={2}
                  step={0.25}
                  value={weight}
                  onValueChange={(n) => setWeight(Math.round(n * 4) / 4)}
                />
                <Switch
                  label="Include study factor"
                  testID="toggle-study-factor"
                  value={weight !== 0}
                  onValueChange={(on) => setWeight(on ? (previous[ref] ?? 1) : 0)}
                />
              </>
            )}
          </RowContent>
          <ListItem onPress={() => show(!options)}>{options ? 'Hide grid options' : 'Grid options'}</ListItem>
          {options ? (
            <RowContent>
              {HEATMAP_OPTIONS.map((o) => (
                <Switch
                  key={o.key}
                  label={o.label}
                  value={tuning.options[o.key]}
                  onValueChange={(enabled) =>
                    update({
                      ...tuning,
                      options: normalizeHeatmapOptions({ ...tuning.options, [o.key]: enabled }),
                    })
                  }
                />
              ))}
            </RowContent>
          ) : null}
          <ListItem onPress={() => update(createReportFidelityWalkabilitySurfaceTuning())}>
            Restore study factors
          </ListItem>
        </>
      ) : (
        <RowContent>
          <Text>Changes to walkability factors below update the grid and area rankings together.</Text>
        </RowContent>
      )}
    </>
  )
}
