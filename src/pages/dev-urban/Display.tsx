import { Bike, Boxes, BusFront, Grid2x2, Layers, Route, Signpost, Trees, TreePine } from 'lucide-react'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { panelToggle } from './panels'
import { metricGrid } from './Layers'
import type { Basemap, StudioLayers } from './style'
import type { ContextData, Study } from './types'

const maps = [
  { value: 'local', label: 'Local' },
  { value: 'streets', label: 'Streets' },
  { value: 'imagery', label: 'Satellite' },
] as const
const toggles = [
  { key: 'buildings', label: 'Buildings', icon: Boxes },
  { key: 'streets', label: 'Street network', icon: Route },
  { key: 'streetNames', label: 'Street names', icon: Signpost },
  { key: 'parks', label: 'Parks', icon: Trees },
  { key: 'trees', label: 'City trees', icon: TreePine },
  { key: 'stops', label: 'Bus stops', icon: BusFront },
  { key: 'cycling', label: 'Cycle network', icon: Bike },
  { key: 'grid', label: 'Metric grid', icon: Grid2x2 },
] as const

interface DisplayProps {
  study: Study
  value: StudioLayers
  basemap: Basemap
  onMap: (base: Basemap) => void
  opacity: number
  onOpacity: (value: number) => void
  onChange: (value: StudioLayers) => void
  unavailable: (keyof ContextData)[]
  retry: () => void
}

export function Display({
  study,
  value,
  basemap,
  onMap,
  opacity,
  onOpacity,
  onChange,
  unavailable,
  retry,
}: DisplayProps) {
  const disabled = (key: keyof StudioLayers) => {
    if (key === 'streetNames') return !value.streets || unavailable.includes('streets')
    return key !== 'grid' && key !== 'buildings' && unavailable.includes(key)
  }
  const count = toggles.filter(({ key }) => !disabled(key) && value[key]).length
  return (
    <CollapsibleSection
      icon={Layers}
      label="Map layers"
      toggleProps={panelToggle('layers')}
      summary={`${maps.find((m) => m.value === basemap)?.label} · ${count} ${count === 1 ? 'overlay' : 'overlays'}`}
      summaryWhenCollapsedOnly
      contentClassName="space-y-3 px-3 pb-3"
    >
      <SegmentedControl label="Basemap" value={basemap} onChange={onMap} options={maps} />
      <p className="text-xs text-muted-foreground">
        Streets and satellite imagery use online tiles. Street names apply to the local Prince George map.
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {toggles.map(({ key, label, icon }) => {
          const inactive = disabled(key)
          return (
            <ToggleRow
              key={key}
              label={key === 'grid' ? `${metricGrid(study.bounds).interval} m grid` : label}
              layout="tile"
              icon={icon}
              tone="teal"
              active={!inactive && value[key]}
              disabled={inactive}
              onClick={() => onChange({ ...value, [key]: !value[key] })}
            />
          )
        })}
      </div>
      {value.trees && !disabled('trees') && (
        <p className="text-xs text-muted-foreground">
          In 3D, City trees are drawn by type. Most heights are estimated from trunk diameter.
        </p>
      )}
      <NumericRangeField
        label="Building opacity"
        value={opacity}
        onChange={onOpacity}
        unit="%"
        min={10}
        max={100}
        step={5}
      />
      {unavailable.length > 0 && (
        <InlineAlert tone="warning">
          Unavailable layers include {unavailable.join(', ')}. <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      )}
    </CollapsibleSection>
  )
}
