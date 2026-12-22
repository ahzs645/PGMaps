import { FlipHorizontal2, RotateCcw } from 'lucide-react'
import {
  RELIEF_PRESETS,
  RELIEF_VIEWS,
  reliefViewInfo,
  type ReliefSettingName,
  type ReliefSettings,
} from '@pgmaps/geo-toolkit/terrain/relief'
import { COLOR_RAMPS, COLOR_RAMP_KIND_LABELS } from '@pgmaps/geo-toolkit/scales/colorRamps'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { RampField } from '@/components/ui/ramp-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import {
  applyPreset,
  changeLook,
  changeSettings,
  flipLight,
  presetInUse,
  resetView,
  type ReliefLensState,
} from '@/features/relief-lens/reliefLensState'

type Change = (next: (state: ReliefLensState) => ReliefLensState) => void

const metres = (value: number) => `${value} m`
const degrees = (value: number) => `${value}°`

/** The number settings, in the order they are listed; a view shows only those it reads. */
const SLIDERS: ReadonlyArray<{
  name: Exclude<ReliefSettingName, 'featureShading' | 'positionScale' | 'featurePower'>
  label: string
  min: number
  max: number
  step: number
  show: (value: number) => string
  description?: string
}> = [
  { name: 'sunAzimuth', label: 'Light from', min: 0, max: 355, step: 5, show: degrees },
  { name: 'sunAltitude', label: 'Light height', min: 5, max: 80, step: 5, show: degrees },
  { name: 'exaggeration', label: 'Height exaggeration', min: 0.5, max: 8, step: 0.5, show: (v) => `×${v}` },
  {
    name: 'radius',
    label: 'Radius',
    min: 2,
    max: 100,
    step: 1,
    show: metres,
    description: 'About the width of what you are looking for.',
  },
  { name: 'dominanceInner', label: 'Look from', min: 2, max: 60, step: 1, show: metres },
  { name: 'dominanceOuter', label: 'Look to', min: 5, max: 100, step: 1, show: metres },
  { name: 'dominanceEye', label: 'Eye height', min: 0.5, max: 10, step: 0.1, show: metres },
  { name: 'featureMin', label: 'Smallest feature', min: 0, max: 50, step: 1, show: metres },
  { name: 'featureMax', label: 'Largest feature', min: 5, max: 200, step: 5, show: metres },
  { name: 'positionLightness', label: 'Lightness', min: 0.4, max: 3, step: 0.1, show: (v) => v.toFixed(1) },
]

const POSITION_SCALES: ReadonlyArray<{ value: ReliefSettings['positionScale']; label: string }> = [
  { value: 'colours', label: 'All, in colour' },
  { value: 'strongest', label: 'Strongest' },
  { value: 'small', label: '1–5 m' },
  { value: 'medium', label: '5–50 m' },
  { value: 'broad', label: '50–500 m' },
]

const RAMP_OPTIONS = COLOR_RAMPS.map(({ id, label, colors, kind }) => ({
  id,
  label,
  colors,
  group: COLOR_RAMP_KIND_LABELS[kind],
}))

export function ReliefViewSection({ state, change }: { state: ReliefLensState; change: Change }) {
  const { settings } = state
  const info = reliefViewInfo(settings.view)
  const preset = presetInUse(state)
  return (
    <SidebarSection title="View" className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Presets">
        {RELIEF_PRESETS.map((entry) => (
          <Button
            key={entry.id}
            size="sm"
            variant={preset?.id === entry.id ? 'default' : 'outline'}
            aria-pressed={preset?.id === entry.id}
            title={entry.summary}
            onClick={() => change((current) => applyPreset(current, entry))}
          >
            {entry.label}
          </Button>
        ))}
      </div>
      <SelectField
        label="All views"
        value={settings.view}
        onChange={(event) =>
          change((current) => changeSettings(current, { view: event.target.value as ReliefSettings['view'] }))
        }
      >
        {RELIEF_VIEWS.map((view) => (
          <option key={view.id} value={view.id}>
            {view.label}
          </option>
        ))}
      </SelectField>
      <p className="text-xs text-muted-foreground" data-testid="relief-summary">
        {info.summary} <InfoTip label={`About ${info.label}`}>{info.method}</InfoTip>
      </p>
    </SidebarSection>
  )
}

export function ReliefLookSection({ state, change }: { state: ReliefLensState; change: Change }) {
  const { settings } = state
  const info = reliefViewInfo(settings.view)
  const look = state.looks[settings.view] ?? {}
  const reads = (name: ReliefSettingName) => info.settings.includes(name)
  const set = (next: Partial<ReliefSettings>) => change((current) => changeSettings(current, next))
  return (
    <SidebarSection title="Light and contrast" className="space-y-3">
      {SLIDERS.filter((slider) => reads(slider.name)).map((slider) => (
        <NumericRangeField
          key={slider.name}
          label={slider.label}
          value={settings[slider.name]}
          min={slider.min}
          max={slider.max}
          step={slider.step}
          display={slider.show(settings[slider.name])}
          description={slider.description}
          onChange={(value) => set({ [slider.name]: value })}
        />
      ))}
      {reads('sunAzimuth') && (
        <div className="space-y-1">
          <Button size="sm" variant="outline" onClick={() => change(flipLight)}>
            <FlipHorizontal2 size={14} /> Light from the other side
          </Button>
          <p className="text-xs text-muted-foreground">
            A real bank swaps its lit side and stays put. If it vanishes, it was the light.
          </p>
        </div>
      )}
      {reads('featureShading') && (
        <>
          <ToggleRow
            label="Shade the shape of the land"
            active={settings.featureShading}
            onClick={() => set({ featureShading: !settings.featureShading })}
          />
          <SegmentedControl
            label="Spacing of sizes"
            options={[
              { value: '1', label: 'Even' },
              { value: '2', label: 'Finer when small' },
            ]}
            value={String(settings.featurePower)}
            onChange={(value) => set({ featurePower: Number(value) })}
          />
        </>
      )}
      {reads('positionScale') && (
        <SelectField
          label="Size shown"
          value={settings.positionScale}
          onChange={(event) => set({ positionScale: event.target.value as ReliefSettings['positionScale'] })}
        >
          {POSITION_SCALES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      {!(settings.view === 'topographic-position' && settings.positionScale === 'colours') && (
        <>
          <NumericRangeField
            label="Contrast"
            value={look.contrast ?? 1}
            min={0.4}
            max={3}
            step={0.1}
            display={`${Math.round((look.contrast ?? 1) * 100)}%`}
            onChange={(contrast) => change((current) => changeLook(current, { contrast }))}
          />
          <ToggleRow
            label="Fit contrast to the ground on show"
            active={state.autoContrast}
            onClick={() => change((current) => ({ ...current, autoContrast: !current.autoContrast }))}
          />
        </>
      )}
      {info.ramp.length > 0 && !(settings.view === 'topographic-position' && settings.positionScale === 'colours') && (
        <RampField
          label="Colours"
          value={look.ramp ?? 'own'}
          ramps={[{ id: 'own', label: 'This view’s own', colors: info.ramp }, ...RAMP_OPTIONS]}
          reverse={look.reverse ?? false}
          onReverseChange={(reverse) => change((current) => changeLook(current, { reverse }))}
          onChange={(id) => change((current) => changeLook(current, { ramp: id === 'own' ? undefined : id }))}
        />
      )}
      <Button size="sm" variant="ghost" onClick={() => change(resetView)}>
        <RotateCcw size={14} /> Reset this view
      </Button>
    </SidebarSection>
  )
}

export function ReliefWaterSection({
  state,
  change,
  ground,
}: {
  state: ReliefLensState
  change: Change
  /** The lowest and highest ground on show. */
  ground: readonly [number, number] | null
}) {
  const { waterLevel } = state
  const low = Math.floor(Math.min(ground?.[0] ?? Infinity, waterLevel ?? Infinity))
  const high = Math.ceil(Math.max(ground?.[1] ?? -Infinity, waterLevel ?? -Infinity))
  return (
    <SidebarSection title="Water level and glasses" className="space-y-3">
      <ToggleRow
        label="Colour the ground below a level"
        active={waterLevel !== null}
        disabled={waterLevel === null && !ground}
        onClick={() =>
          change((now) => ({
            ...now,
            waterLevel: now.waterLevel === null && ground ? Math.round(ground[0] + (ground[1] - ground[0]) / 4) : null,
          }))
        }
      />
      {waterLevel !== null && high > low && (
        <>
          <NumericRangeField
            label="Level"
            value={waterLevel}
            min={low}
            max={high}
            step={0.5}
            display={`${waterLevel.toFixed(1)} m`}
            description="Metres above sea level."
            onChange={(level) => change((now) => ({ ...now, waterLevel: level }))}
          />
          <p className="text-xs text-muted-foreground">
            Every spot below one flat height. It does not follow how water flows and is not a flood map.
          </p>
        </>
      )}
      <ToggleRow
        label="Red-cyan 3D"
        active={state.redCyan !== null}
        onClick={() => change((now) => ({ ...now, redCyan: now.redCyan ? null : { strength: 2, invert: false } }))}
      />
      {state.redCyan && (
        <>
          <p className="text-xs text-muted-foreground">Wear red-cyan glasses, red over the left eye.</p>
          <NumericRangeField
            label="Depth"
            value={state.redCyan.strength}
            min={0.5}
            max={4}
            step={0.5}
            display={`${state.redCyan.strength}`}
            onChange={(strength) => change((now) => ({ ...now, redCyan: now.redCyan && { ...now.redCyan, strength } }))}
          />
          <ToggleRow
            label="Swap high and low"
            active={state.redCyan.invert}
            onClick={() =>
              change((now) => ({ ...now, redCyan: now.redCyan && { ...now.redCyan, invert: !now.redCyan.invert } }))
            }
          />
        </>
      )}
    </SidebarSection>
  )
}
