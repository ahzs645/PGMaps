import { ListItem, Slider, Text } from '@expo/ui'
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
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { tuningFor } from './walkability'
import type { Model, Edits } from './model'

export function MobilityEditor({
  model,
  edits,
  change,
}: {
  model: Model
  edits: Edits
  change: (value: Edits) => void
}) {
  const [factor, select] = useState(0)
  const [options, show] = useState(false)
  const tuning = tuningFor(model, edits)
  const update = (v: WalkabilitySurfaceTuning) => change({ ...edits, surface: encodeWalkabilitySurfaceTuning(v) ?? '' })
  const { ref, label, method } = WALKABILITY_FACTOR_GROUPS[factor]
  const weight = tuning.factorWeights[ref] ?? 1
  const setWeight = (weight: number) => update({ ...tuning, factorWeights: { ...tuning.factorWeights, [ref]: weight } })
  return (
    <>
      <Text textStyle={{ fontWeight: '600' }}>Mobility Index · 30 m grid</Text>
      <Menu
        title="Grid weights"
        options={['Follow model weights', 'Study factors']}
        value={tuning.enabled ? 1 : 0}
        onChange={(n) => update({ ...tuning, enabled: n === 1 })}
      />
      {tuning.enabled ? (
        <>
          <Text>The grid follows study factors. The model weights below control the area rankings.</Text>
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
              <ListItem testID="toggle-study-factor" onPress={() => setWeight(weight ? 0 : 1)}>
                {(weight ? 'Exclude ' : 'Include ') + label}
              </ListItem>
            </>
          )}
          <ListItem onPress={() => show(!options)}>{options ? 'Hide grid options' : 'Grid options'}</ListItem>
          {options
            ? HEATMAP_OPTIONS.map((o) => (
                <ListItem
                  key={o.key}
                  trailing={tuning.options[o.key] ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                  onPress={() =>
                    update({
                      ...tuning,
                      options: normalizeHeatmapOptions({ ...tuning.options, [o.key]: !tuning.options[o.key] }),
                    })
                  }
                >
                  {o.label}
                </ListItem>
              ))
            : null}
          <ListItem onPress={() => update(createReportFidelityWalkabilitySurfaceTuning())}>
            Restore study factors
          </ListItem>
        </>
      ) : (
        <Text>Changes to walkability factors below update the grid and area rankings together.</Text>
      )}
    </>
  )
}
