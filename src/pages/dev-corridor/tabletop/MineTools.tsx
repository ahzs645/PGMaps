import { Check, Layers3, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import type { Ground } from './catalogue'
import {
  keys,
  layers,
  photos,
  sceneDate,
  slopeRamp,
  truckNote,
  type Display,
  type LayerKey,
  type SiteMap,
  type Viewpoint,
} from './landmarks'

function LayerList({
  map,
  active,
  change,
  trucks,
  setTrucks,
}: {
  map: SiteMap
  active: LayerKey[]
  change: (keys: LayerKey[]) => void
  trucks: boolean
  setTrucks: (on: boolean) => void
}) {
  const choices = keys.filter((key) => map.features.some((way) => way.layer === key))
  return (
    <ToolbarPopover
      label="Map layers"
      icon={<Layers3 />}
      caption="Layers"
      count={active.length}
      buttonSize="sm"
      touchSize="sm"
      align="end"
      width={268}
    >
      <div className="tt-layer-list">
        <div>
          <strong>Mapped features</strong>
          <Button variant="ghost" size="xs" onClick={() => change(active.length ? [] : choices)}>
            {active.length ? 'Clear' : 'Show all'}
          </Button>
        </div>
        {choices.map((key) => {
          const on = active.includes(key)
          return (
            <Button
              key={key}
              size="sm"
              touchSize="default"
              variant="ghost"
              aria-pressed={on}
              onClick={() => change(on ? active.filter((k) => k !== key) : [...active, key])}
            >
              <i style={{ background: layers[key].color }} />
              {layers[key].label}
              {on && <Check />}
            </Button>
          )
        })}
        <p>
          OpenStreetMap · {map.retrieved}. Choose a layer, then tap a line or use the viewpoint list. Coverage varies.
        </p>
        <div>
          <strong>Illustration</strong>
        </div>
        <Button size="sm" touchSize="default" variant="ghost" aria-pressed={trucks} onClick={() => setTrucks(!trucks)}>
          <Truck />
          Haul trucks
          {trucks && <Check />}
        </Button>
        <p>{truckNote}</p>
      </div>
    </ToolbarPopover>
  )
}

export function MineTools({
  grid,
  display,
  setDisplay,
  map,
  stops,
  focus,
  whole,
  trucks,
}: {
  grid: Ground
  display: Display
  setDisplay: (d: Display) => void
  map: SiteMap | null
  stops: Viewpoint[]
  focus: (v: Viewpoint | undefined) => void
  whole?: () => void
  trucks: boolean
}) {
  const { surface } = display
  const paired = surface === 'surveys'
  const satellite = surface === 'earlier' || surface === 'later'
  const [earlier, later] = photos(grid.site)
  return (
    <>
      <div className="tt-tools">
        <SegmentedControl<'elevation' | 'slope' | 'satellite' | 'surveys' | 'bedrock'>
          label="Surface"
          value={satellite ? 'satellite' : surface}
          options={[
            { value: 'elevation', label: 'Elevation' },
            { value: 'slope', label: 'Slope' },
            { value: 'satellite', label: 'Satellite' },
            { value: 'bedrock', label: 'Bedrock' },
            ...(grid.site === 'milligan' ? [{ value: 'surveys' as const, label: 'Surveys' }] : []),
          ]}
          fullWidth={false}
          onChange={(value) =>
            setDisplay({
              ...display,
              focus:
                paired || value === 'surveys' || (value !== 'bedrock' && display.focus.startsWith('unit-'))
                  ? ''
                  : display.focus,
              surface: value === 'satellite' ? (satellite ? surface : 'later') : value,
            })
          }
        />
        {!paired && (
          <StyledSelect
            className="w-52 md:text-xs"
            aria-label="Site viewpoint"
            title="Jump to a site viewpoint"
            value={
              whole && display.focus === 'whole'
                ? 'whole'
                : stops.find((stop) => stop.key === display.focus)?.key || 'all'
            }
            onValueChange={(value) => (value === 'whole' ? whole?.() : focus(stops.find((stop) => stop.key === value)))}
          >
            <option value="all">{whole ? 'Site overview' : 'Whole model'}</option>
            {whole && <option value="whole">Whole model</option>}
            {stops
              .filter((stop) => !stop.key.startsWith('way-') && !stop.key.startsWith('unit-'))
              .map((stop) => (
                <option key={stop.key} value={stop.key}>
                  {stop.label}
                </option>
              ))}
            {surface === 'bedrock' && (
              <optgroup label="Bedrock units">
                {stops
                  .filter((stop) => stop.key.startsWith('unit-'))
                  .map((stop) => (
                    <option key={stop.key} value={stop.key}>
                      {stop.label}
                    </option>
                  ))}
              </optgroup>
            )}
            {display.layers.map((key) => (
              <optgroup key={key} label={layers[key].label}>
                {stops
                  .filter((stop) => stop.key.startsWith('way-') && stop.way?.layer === key)
                  .map((stop) => (
                    <option key={stop.key} value={stop.key}>
                      {stop.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </StyledSelect>
        )}
        {!paired && map && (
          <LayerList
            map={map}
            active={display.layers}
            trucks={trucks}
            setTrucks={(on) => setDisplay({ ...display, trucks: on })}
            change={(active) => {
              const selected = stops.find((stop) => stop.key === display.focus)?.way
              setDisplay({
                ...display,
                layers: active,
                focus: selected && !active.includes(selected.layer) ? '' : display.focus,
              })
            }}
          />
        )}
      </div>
      {satellite && (
        <div className="tt-dates">
          <SegmentedControl<'earlier' | 'later'>
            label="Sentinel-2 date"
            value={surface}
            fullWidth={false}
            size="sm"
            options={[
              { value: 'earlier', label: sceneDate(earlier) },
              { value: 'later', label: sceneDate(later) },
            ]}
            onChange={(value) => setDisplay({ ...display, surface: value })}
          />
          <span>
            10 m imagery · Fixed {grid.site === 'fording' ? '2016 sheet' : (grid.survey ?? 'mixed-date')} terrain
          </span>
        </div>
      )}
      {surface === 'slope' && (
        <div className="tt-gradient">
          <div>
            <i style={{ background: 'linear-gradient(to right,' + slopeRamp.join(',') + ')' }} />
            <span>0°</span>
            <span>10°</span>
            <span>20°</span>
            <span>30°</span>
            <span>40°+</span>
          </div>
          <span>Ground slope · Grey where unavailable</span>
        </div>
      )}
    </>
  )
}
