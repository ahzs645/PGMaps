import { Focus, Scan } from 'lucide-react'
import type { Map } from 'maplibre-gl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { IMAGERY_LAYERS, ImageryLegend, type ImagerySelection } from '../imagery'
import { NOAA, REGIONS, seasonal, type Index, type OceanOptions, type Region } from './enso'
import { IndexHistory } from './IndexHistory'

interface Props {
  map: Map | null
  value: OceanOptions
  onChange: (next: OceanOptions) => void
  selection: ImagerySelection
  onSelectionChange: (next: ImagerySelection) => void
}

const descriptions: Record<Index, string> = {
  sst: 'Monthly mean sea surface temperature.',
  anom: 'Monthly sea surface temperature difference from the 1991–2020 average.',
  oni: 'Oceanic Niño Index. Three-month mean anomaly in Niño 3.4, relative to a shifting 30-year average.',
  roni: 'Relative Oceanic Niño Index. Three-month Niño 3.4 anomaly adjusted for tropical mean temperatures.',
}

const oceanMaps = IMAGERY_LAYERS.filter(({ id }) => id === 'sst' || id === 'sst-anomaly')

export function OceanPanel({ map, value, onChange, selection, onSelectionChange }: Props) {
  const { enabled, region, index } = value
  const update = (next: OceanOptions, focus = false) => {
    onChange(next)
    // Changing to ONI or RONI also selects Niño 3.4. Keep the new outline in view.
    if (focus || (next.enabled && next.region !== region)) {
      const [w, s, e, n] = REGIONS[next.region].bounds
      map?.fitBounds([w, s, e, n], { padding: 48, maxZoom: 5, duration: 750, pitch: 0, bearing: 0 })
    }
  }
  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center gap-3">
        <ToggleRow
          active={enabled}
          icon={Scan}
          label="Niño outline"
          tone="cyan"
          onClick={() => onChange({ ...value, enabled: !enabled })}
        />
        <TextButton disabled={!map} className="shrink-0" onClick={() => update({ ...value, enabled: true }, true)}>
          <Focus className="size-3.5" aria-hidden="true" /> Show on map
        </TextButton>
      </div>
      <SegmentedControl<Region>
        label="Niño region"
        size="sm"
        value={region}
        options={[
          { value: '1+2', label: '1+2' },
          { value: '3', label: '3' },
          { value: '3.4', label: '3.4' },
          { value: '4', label: '4' },
        ]}
        onChange={(next) =>
          update({ ...value, region: next, index: next !== '3.4' && seasonal(index) ? 'anom' : index })
        }
      />
      <p className="flex justify-between gap-1">
        <strong>Niño {region}</strong>
        <span className="text-[var(--ws-dim)]">{REGIONS[region].extent}</span>
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {oceanMaps.map(({ id, defaultOpacity }) => (
          <ToggleRow
            key={id}
            tone="cyan"
            layout="tile"
            label={id === 'sst' ? 'SST map' : 'Anomaly map'}
            active={selection[id] !== undefined}
            onClick={() => {
              const next = { ...selection }
              if (selection[id] !== undefined) delete next[id]
              else next[id] = defaultOpacity
              onSelectionChange(next)
            }}
          />
        ))}
      </div>
      {oceanMaps.map((layer) => (selection[layer.id] ? <ImageryLegend key={layer.id} layer={layer} /> : null))}
      <p className="text-[11px] leading-4 text-[var(--ws-dim)]">
        Daily NASA maps follow the map clock. NOAA indices below have separate dates.
      </p>
      <SegmentedControl<Index>
        label="NOAA index"
        size="sm"
        value={index}
        options={[
          { value: 'anom', label: 'Anomaly' },
          { value: 'sst', label: 'SST' },
          { value: 'oni', label: 'ONI', title: 'Oceanic Niño Index · Niño 3.4' },
          { value: 'roni', label: 'RONI', title: 'Relative Oceanic Niño Index · Niño 3.4' },
        ]}
        onChange={(next) => update({ ...value, index: next, region: seasonal(next) ? '3.4' : region })}
      />
      <IndexHistory key={region + index} region={region} index={index} />
      <p className="text-[11px] leading-4 text-[var(--ws-dim)]">
        {descriptions[index]}{' '}
        <ExternalLink className="text-[11px]" href={NOAA + '/indicators/sst'}>
          NOAA NCEI
        </ExternalLink>
      </p>
    </div>
  )
}
