import type { ComponentProps } from 'react'
import {
  PourPointFields as SharedPoint,
  WatershedFields as SharedWatersheds,
} from '@/components/watershed/WatershedControls'
export type { PourPointOptions } from '@/components/watershed/WatershedControls'
import type { ReactNode } from 'react'
import { Field, NumberField, RoadSelect } from './Controls'
import type { DepressionPolicy } from './drainagePolicies'
import { DRAINAGE_FIELDS } from './roadFieldDefinitions'

/**
 * The drainage inputs the road's check (Drainage view, `DrainagePanel.tsx`) and Existing-ground
 * drainage (the plan card, `GroundDrainagePanel.tsx`) share: one set of labels, options, defaults
 * and ranges for the routing they have in common. Each tool keeps its own state; these only draw
 * and report a change, and each field renders bare so the panel lays it out in its own grid.
 */

/** The routing settings both tools route with. `reachM` is the road's buffer or the area's margin. */
export interface DrainageRoutingValues {
  streamThresholdHa: number
  reachM: number
  workingResolutionM?: number
  depressionPolicy?: DepressionPolicy
}

const DEPRESSION_OPTIONS = [
  {
    value: 'fill-all',
    label: 'Fill all depressions',
    title: 'Fill every depression before routing. Potential ponding is still reported.',
  },
  {
    value: 'preserve',
    label: 'Preserve depressions',
    title: 'Keep natural sinks: flow that reaches one stops there.',
  },
  {
    value: 'depth-limited',
    label: 'Fill shallow basins',
    title: 'Fill a connected depression only when its spill depth is within the limit; deeper basins remain.',
  },
]
const GRID_OPTIONS = [
  { value: 'automatic', label: 'Use source resolution', title: 'The terrain source resolution, at least 1 m.' },
  {
    value: 'custom',
    label: 'Set working resolution',
    title: 'A coarser cell size. It cannot add terrain detail, and the cell budget may coarsen it further.',
  },
]
/** A depth-limited policy starts at this spill depth, m. */
const DEFAULT_BASIN_FILL_M = 0.5

const twoPlaces = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
/** One line naming the routing choices, for a folded section's summary. */
export function routingSummary(value: DrainageRoutingValues) {
  const fmt = (v: number) => twoPlaces.format(v)
  const depression =
    value.depressionPolicy?.mode === 'preserve'
      ? 'depressions kept'
      : value.depressionPolicy?.mode === 'depth-limited'
        ? `basins filled to ${fmt(value.depressionPolicy.maxDepthM)} m`
        : 'depressions filled'
  return [
    `streams from ${fmt(value.streamThresholdHa)} ha`,
    `${fmt(value.reachM)} m upslope`,
    depression,
    value.workingResolutionM === undefined ? 'source cells' : `${fmt(value.workingResolutionM)} m cells`,
  ].join(' · ')
}

/**
 * Stream threshold, upslope reach, depression treatment and working grid, as four fields (six
 * with a depth limit or a requested cell). `onChange` gets only what changed; an `undefined`
 * working resolution means the source's.
 */
export function DrainageRoutingFields({
  value,
  onChange,
  reach,
  customCellM,
  updateOn,
}: {
  value: DrainageRoutingValues
  onChange: (patch: Partial<DrainageRoutingValues>) => void
  /** The reach field's range and what it is measured from (the road's catch lines or the area's boundary). */
  reach: { min: number; max: number; hint: ReactNode }
  /** The cell a newly set working resolution starts at, m. */
  customCellM: number
  updateOn?: 'change' | 'commit'
}) {
  const policy = value.depressionPolicy
  return (
    <>
      <NumberField
        {...DRAINAGE_FIELDS.streamThresholdHa}
        value={value.streamThresholdHa}
        updateOn={updateOn}
        hint="Contributing area at which a flow line is drawn as a stream."
        onChange={(streamThresholdHa) => onChange({ streamThresholdHa })}
      />
      <NumberField
        label={DRAINAGE_FIELDS.bufferM.label}
        step={DRAINAGE_FIELDS.bufferM.step}
        min={reach.min}
        max={reach.max}
        value={value.reachM}
        updateOn={updateOn}
        hint={reach.hint}
        onChange={(reachM) => onChange({ reachM })}
      />
      <Field label="Depression treatment">
        <RoadSelect
          ariaLabel="Depression treatment"
          className="h-8 w-full"
          value={policy?.mode ?? 'fill-all'}
          options={DEPRESSION_OPTIONS}
          onValueChange={(mode) =>
            onChange({
              depressionPolicy:
                mode === 'depth-limited'
                  ? {
                      mode,
                      maxDepthM: policy?.mode === 'depth-limited' ? policy.maxDepthM : DEFAULT_BASIN_FILL_M,
                    }
                  : { mode: mode as 'fill-all' | 'preserve' },
            })
          }
        />
      </Field>
      {policy?.mode === 'depth-limited' && (
        <NumberField
          label="Maximum basin fill (m)"
          value={policy.maxDepthM}
          min={0}
          max={1000}
          step={0.05}
          updateOn={updateOn}
          onChange={(maxDepthM) => onChange({ depressionPolicy: { mode: 'depth-limited', maxDepthM } })}
        />
      )}
      <Field label="Working grid">
        <RoadSelect
          ariaLabel="Working grid"
          className="h-8 w-full"
          value={value.workingResolutionM === undefined ? 'automatic' : 'custom'}
          options={GRID_OPTIONS}
          onValueChange={(choice) => onChange({ workingResolutionM: choice === 'automatic' ? undefined : customCellM })}
        />
      </Field>
      {value.workingResolutionM !== undefined && (
        <NumberField
          label="Requested grid cell (m)"
          value={value.workingResolutionM}
          min={1}
          max={100_000}
          step={1}
          updateOn={updateOn}
          onChange={(workingResolutionM) => onChange({ workingResolutionM })}
        />
      )}
    </>
  )
}

// Retain the road editor's unit labels and numeric feedback in both road panels.
export function PourPointFields(props: Omit<ComponentProps<typeof SharedPoint>, 'numberField'>) {
  return <SharedPoint {...props} numberField={NumberField} />
}
export function WatershedFields(props: Omit<ComponentProps<typeof SharedWatersheds>, 'numberField'>) {
  return <SharedWatersheds {...props} numberField={NumberField} />
}
