import {
  WALKABILITY_MODEL_PRESETS,
  activeWalkabilityPreset,
  walkabilityGridName,
} from '@/maps/pgdata/walkabilityPresets'
import { HEATMAP_DEFAULT_FACTOR_WEIGHTS } from '@/maps/pgdata/walkabilityFactors'
import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useState } from 'react'
import { StudyFactors } from '../projects/MobilityEditor'
import { presetTuning, type useWalkability } from './useWalkability'

export function WalkabilityControls({ state: s }: { state: NonNullable<ReturnType<typeof useWalkability>> }) {
  const [expanded, show] = useState(false)
  const emphasis = WALKABILITY_MODEL_PRESETS.filter((p) => p.weights)
  const model = activeWalkabilityPreset({
    heatmapOptionState: s.tuning.options,
    heatmapFactorWeights: s.tuning.factorWeights,
  })
  return (
    <FieldGroup.Section title="Walkability">
      <Switch testID="walkability-grid" label="30 m Mobility Index" value={s.enabled} onValueChange={s.toggle} />
      {s.enabled ? (
        <>
          {s.presets?.length ? (
            <Picker
              testID="walkability-preset"
              accessibilityLabel="Study preset"
              selectedValue={s.preset?.key ?? model?.key ?? ''}
              onValueChange={(key: string) => {
                const preset = s.presets?.find((p) => p.key === key)
                if (preset) return s.update(presetTuning(preset))
                const emphasisPreset = emphasis.find((p) => p.key === key)
                if (emphasisPreset)
                  s.update({
                    enabled: true,
                    options: emphasisPreset.options,
                    factorWeights: Object.fromEntries(
                      Object.keys(HEATMAP_DEFAULT_FACTOR_WEIGHTS).map((ref) => [
                        ref,
                        emphasisPreset.weights?.[ref] ?? 1,
                      ]),
                    ),
                  })
              }}
            >
              {emphasis.map((p) => (
                <Picker.Item key={p.key} label={p.label} value={p.key} />
              ))}
              {!s.preset && !model ? <Picker.Item label="Custom" value="" /> : null}
              {s.presets.map((preset) => (
                <Picker.Item key={preset.key} label={walkabilityGridName(preset)} value={preset.key} />
              ))}
            </Picker>
          ) : s.presets ? (
            <Text>Study presets unavailable. Adjust the factors below.</Text>
          ) : null}
          <ListItem onPress={() => show(!expanded)}>{expanded ? 'Hide study factors' : 'Edit study factors'}</ListItem>
          {expanded ? <StudyFactors tuning={s.tuning} update={s.update} /> : null}
          <FieldGroup.SectionFooter>
            <Text>
              {s.failed
                ? 'Grid unavailable. Showing community scores.'
                : s.pending
                  ? 'Calculating Mobility Index…'
                  : 'Tap an area for its community scores. Turn off the grid to map those scores.'}
            </Text>
            {model ? <Text>{model.description}</Text> : null}
          </FieldGroup.SectionFooter>
        </>
      ) : null}
    </FieldGroup.Section>
  )
}
