import type { ReactNode, ComponentType } from 'react'
import { Button } from '@/components/ui/button'
import { FormField, NumberField as SharedNumberField } from '@/components/ui/form-field'
import { AppSelect, compactSelectTriggerClass, workspaceSelectContentClass } from '@/components/ui/select'
import { DEFAULT_WATERSHED_MIN_AREA_HA, MAX_POUR_POINT_SNAP_M, type PourPoint } from '@/lib/watershed/catchments'
import type { SnapPolicy } from '@/lib/watershed/drainagePolicies'
import type { Coordinate } from '@/lib/watershed/surfaceGrid'

interface NumericFieldProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  updateOn?: 'change' | 'commit'
  onChange: (value: number) => void
}

function NumericField({ onChange, ...props }: NumericFieldProps) {
  return <SharedNumberField {...props} precision={6} stepMode="increment" onValueChange={onChange} />
}
const SNAP_OPTIONS = [
  {
    value: 'max-accumulation',
    label: 'Greatest contributing area',
    title: 'The cell within the snap distance that drains the most area. Ties go to the nearest.',
  },
  {
    value: 'lowest-elevation',
    label: 'Lowest elevation',
    title: 'The lowest cell within the snap distance, on the chosen surface before depression filling.',
  },
]
/** Watershed polygons on or off, and the smallest kept. Off is `undefined`. */
export function WatershedFields({
  minAreaHa,
  onChange,
  note,
  updateOn,
  numberField: NumberField = NumericField,
}: {
  numberField?: ComponentType<NumericFieldProps>
  minAreaHa: number | undefined
  onChange: (minAreaHa: number | undefined) => void
  /** What the partition splits, shown while it is on. */
  note?: ReactNode
  updateOn?: 'change' | 'commit'
}) {
  return (
    <div className="space-y-2">
      <label className="flex min-h-8 items-center gap-2 touch:min-h-10">
        <input
          type="checkbox"
          aria-label="Delineate watershed polygons"
          checked={minAreaHa !== undefined}
          onChange={(event) => onChange(event.target.checked ? DEFAULT_WATERSHED_MIN_AREA_HA : undefined)}
        />
        Delineate watershed polygons
      </label>
      {minAreaHa !== undefined && (
        <>
          {note && <p className="text-muted-foreground">{note}</p>}
          <NumberField
            label="Minimum watershed (ha)"
            value={minAreaHa}
            min={0.01}
            max={100_000}
            step={0.1}
            updateOn={updateOn}
            onChange={onChange}
          />
        </>
      )}
    </div>
  )
}

export type PourPointOptions = Pick<PourPoint, 'snapRadiusM' | 'snapPolicy'> & { surface?: PourPoint['surface'] }

/**
 * Picking a pour point on the plan, its snap, and the point once set (longitude and latitude,
 * editable, and Remove). The road check also chooses the surface it is read on.
 */
export function PourPointFields({
  options,
  onOptions,
  surfaces = false,
  point,
  onPoint,
  picking,
  onPick,
  disabled,
  disabledReason,
  updateOn,
  numberField: NumberField = NumericField,
}: {
  numberField?: ComponentType<NumericFieldProps>
  options: PourPointOptions
  onOptions: (patch: Partial<PourPointOptions>) => void
  /** Offer existing ground or the design surface (the road check only). */
  surfaces?: boolean
  point: Coordinate | undefined
  /** A typed coordinate, or `undefined` to remove the point. */
  onPoint: (point: Coordinate | undefined) => void
  picking: boolean
  onPick: () => void
  disabled?: boolean
  /** Why picking is off, said under the button. */
  disabledReason?: string
  updateOn?: 'change' | 'commit'
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] items-end gap-2">
        {surfaces && (
          <FormField label="Catchment surface">
            <AppSelect
              triggerAriaLabel="Catchment surface"
              triggerClassName={compactSelectTriggerClass + ' h-8 w-full'}
              contentClassName={workspaceSelectContentClass}
              value={options.surface ?? 'design'}
              onValueChange={(surface) => onOptions({ surface: surface as PourPoint['surface'] })}
              options={[
                { value: 'existing', label: 'Existing ground' },
                { value: 'design', label: 'Design surface' },
              ]}
            />
          </FormField>
        )}
        <NumberField
          label="Pour-point snap (m)"
          value={options.snapRadiusM}
          min={0}
          max={MAX_POUR_POINT_SNAP_M}
          step={1}
          updateOn={updateOn}
          onChange={(snapRadiusM) => onOptions({ snapRadiusM })}
        />
        <FormField label="Outlet snap policy">
          <AppSelect
            triggerAriaLabel="Outlet snap policy"
            triggerClassName={compactSelectTriggerClass + ' h-8 w-full'}
            contentClassName={workspaceSelectContentClass}
            value={options.snapPolicy ?? 'max-accumulation'}
            onValueChange={(snapPolicy) => onOptions({ snapPolicy: snapPolicy as SnapPolicy })}
            options={SNAP_OPTIONS}
          />
        </FormField>
        <Button
          size="sm"
          className="h-auto min-h-8 min-w-0 whitespace-normal py-1.5 touch:min-h-10"
          variant={picking ? 'default' : 'outline'}
          aria-pressed={picking}
          disabled={disabled && !picking}
          onClick={onPick}
        >
          {picking ? 'Cancel point selection' : point ? 'Move pour point on plan' : 'Select pour point on plan'}
        </Button>
      </div>
      {disabled && !picking && disabledReason && <p className="text-muted-foreground">{disabledReason}</p>}
      {picking && <p role="status">Tap a terrain location on the plan to set the pour point.</p>}
      {point && (
        <div className="grid grid-cols-2 items-end gap-2">
          <NumberField
            label="Pour-point longitude"
            value={point[0]}
            min={-180}
            max={180}
            step={0.00001}
            updateOn={updateOn}
            onChange={(lon) => onPoint([lon, point[1]])}
          />
          <NumberField
            label="Pour-point latitude"
            value={point[1]}
            min={-84.99999}
            max={84.99999}
            step={0.00001}
            updateOn={updateOn}
            onChange={(lat) => onPoint([point[0], lat])}
          />
        </div>
      )}
      {point && (
        <Button size="sm" variant="ghost" className="touch:min-h-10" onClick={() => onPoint(undefined)}>
          Remove pour point
        </Button>
      )}
    </div>
  )
}
