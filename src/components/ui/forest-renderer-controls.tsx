import { ForestScenarioControls } from './forest-scenario-controls'
import { SegmentedControl } from './segmented-control'
import { ToggleRow } from './toggle-row'
import type { ForestView } from '@/lib/forestry/forestScene'

export function ForestRendererControls({
  value,
  change,
  compare,
  comparing,
  observations,
}: {
  value: ForestView
  change: (next: ForestView, comparing?: boolean) => void
  compare?: () => void
  comparing?: boolean
  observations?: React.ReactNode
}) {
  const modes = [
    { value: 'native', label: 'Native' },
    { value: 'smartimposter', label: 'SmartImposter' },
  ] as const
  return (
    <div className="space-y-2">
      <SegmentedControl
        size="sm"
        label="Tree renderer"
        value={comparing ? 'compare' : value.renderer}
        options={compare ? [...modes, { value: 'compare', label: 'Compare' } as const] : modes}
        onChange={(renderer) => {
          if (renderer === 'compare') compare?.()
          else if (renderer) change({ ...value, renderer })
        }}
      />
      {(value.renderer === 'smartimposter' || comparing) && (
        <>
          <ToggleRow
            label="Generated grass and understory"
            tone="teal"
            active={value.groundCover}
            onClick={() => change({ ...value, groundCover: !value.groundCover }, comparing)}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            {value.groundCover ? 'Illustrative cover. ' : ''}SmartImposter requires WebGPU.
          </p>
        </>
      )}
      <ForestScenarioControls
        observations={observations}
        scenario={value.scenario}
        change={(scenario) => change({ ...value, scenario }, comparing)}
      />
    </div>
  )
}
