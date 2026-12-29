import { SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import type { Slice } from '@/lib/drillholes/geometry'
import { LAYER_REACHES } from '@/lib/drillholes/layers'
import { REACHES } from '@/lib/drillholes/validation'
import { formatGrade, scaleOf } from '@/lib/drillholes/grades'

const WIDTHS = [10, 20, 50, 100, 200, 500]
/** Times the true height. */
const HEIGHTS = [1, 2, 5, 10, 20]
const SELECT = 'h-8 w-full rounded-md border bg-background px-2 text-xs'

/** The 3D view's settings, behind one button that counts those in force. */
export function ViewSettings({
  estimate,
  onEstimating,
  layers,
  onLayering,
  slice,
  onSlicing,
  onPreset,
  onSlice,
  onGround,
  onOnGround,
  tall,
  onTall,
  opacity,
  onOpacity,
}: {
  /** The estimate's metal and choices, null while it is off, or undefined where there is nothing to estimate from. */
  estimate:
    | {
        metal: number
        hasUncertain: boolean
        recordedOnly: boolean
        onRecordedOnly: (only: boolean) => void
        /** The grade class shown and up, 2 to 5. */
        from: number
        onFrom: (from: number) => void
        reach: number
        onReach: (reach: number) => void
      }
    | null
    | undefined
  onEstimating: (on: boolean) => void
  /** The layers' choices, null while they are off, or undefined with too few logs. */
  layers:
    | {
        /** Null until it is picked from how far apart the holes are. */
        reach: number | null
        onReach: (reach: number) => void
        /** Null where no faults are known. */
        faults: boolean | null
        onFaults: (step: boolean) => void
      }
    | null
    | undefined
  onLayering: (on: boolean) => void
  slice: Slice | null
  onSlicing: (on: boolean) => void
  onPreset: (preset: 'orbit' | 'plan' | 'along' | 'across') => void
  onSlice: (slice: Slice) => void
  /** Null where no recorded elevation is in doubt. */
  onGround: boolean | null
  onOnGround: (on: boolean) => void
  tall: number
  onTall: (times: number) => void
  /** Null without the ground. */
  opacity: number | null
  onOpacity: (share: number) => void
}) {
  return (
    <ToolbarPopover
      label="View settings"
      icon={<SlidersHorizontal className="size-3.5" aria-hidden />}
      buttonSize="field"
      count={Number(!!estimate) + Number(!!layers) + Number(!!slice) + Number(!!onGround) + Number(tall !== 1)}
      align="end"
      width={256}
    >
      <div className="space-y-3 overflow-hidden p-3 text-xs">
        <Setting name="Frame the chosen hole">
          <div className="grid grid-cols-4 gap-1">
            <Button size="xs" variant="outline" onClick={() => onPreset('orbit')}>
              3D
            </Button>
            <Button size="xs" variant="outline" onClick={() => onPreset('plan')}>
              Plan
            </Button>
            <Button size="xs" variant="outline" onClick={() => onPreset('along')}>
              Along
            </Button>
            <Button size="xs" variant="outline" onClick={() => onPreset('across')}>
              Across
            </Button>
          </div>
          <p className="text-2xs text-muted-foreground">
            Plan faces north. Across cuts through the marked depth or the midpoint.
          </p>
        </Setting>
        {estimate !== undefined && (
          <div className="space-y-2">
            <ToggleRow active={!!estimate} label="Estimate between holes" onClick={() => onEstimating(!estimate)} />
            {estimate && (
              <div className="grid grid-cols-2 gap-2">
                <StyledSelect
                  aria-label="Lowest grade shown"
                  value={String(estimate.from)}
                  onChange={(event) => estimate.onFrom(Number(event.target.value))}
                  className={SELECT}
                >
                  {scaleOf(estimate.metal).breaks.map((least, index) => (
                    <option key={least} value={String(index + 2)}>
                      {formatGrade(estimate.metal, least)}+
                    </option>
                  ))}
                </StyledSelect>
                <StyledSelect
                  aria-label="Distance from holes"
                  value={String(estimate.reach)}
                  onChange={(event) => estimate.onReach(Number(event.target.value))}
                  className={SELECT}
                >
                  {REACHES.map((metres) => (
                    <option key={metres} value={String(metres)}>
                      Within {metres} m
                    </option>
                  ))}
                </StyledSelect>
                {estimate.hasUncertain && (
                  <div className="col-span-2">
                    <ToggleRow
                      active={estimate.recordedOnly}
                      label="Only recorded directions"
                      onClick={() => estimate.onRecordedOnly(!estimate.recordedOnly)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {layers !== undefined && (
          <div className="space-y-2">
            <ToggleRow active={!!layers} label="Layers between holes" onClick={() => onLayering(!layers)} />
            {layers && (
              <>
                <StyledSelect
                  aria-label="How far layers reach from holes"
                  value={String(layers.reach ?? '')}
                  onChange={(event) => layers.onReach(Number(event.target.value))}
                  className={SELECT}
                >
                  {LAYER_REACHES.map((metres) => (
                    <option key={metres} value={String(metres)}>
                      Within {metres.toLocaleString('en-CA')} m of holes
                    </option>
                  ))}
                </StyledSelect>
                {layers.faults !== null && (
                  <ToggleRow
                    active={layers.faults}
                    label="Step beds at mapped faults"
                    onClick={() => layers.onFaults(!layers.faults)}
                  />
                )}
              </>
            )}
          </div>
        )}
        <div className="space-y-2">
          <ToggleRow active={!!slice} label="Slice" onClick={() => onSlicing(!slice)} />
          {slice && (
            <>
              <Setting name="Direction" value={`${slice.bearing}°`}>
                <Slider
                  aria-label="Slice direction"
                  min={0}
                  max={179}
                  step={1}
                  value={[slice.bearing]}
                  onValueChange={([bearing]) => onSlice({ ...slice, bearing })}
                  formatValue={(bearing) => `${bearing} degrees`}
                />
              </Setting>
              <StyledSelect
                aria-label="Slice width"
                value={String(slice.width)}
                onChange={(event) => onSlice({ ...slice, width: Number(event.target.value) })}
                className={SELECT}
              >
                {WIDTHS.map((width) => (
                  <option key={width} value={String(width)}>
                    {width} m wide
                  </option>
                ))}
              </StyledSelect>
            </>
          )}
        </div>
        {onGround !== null && (
          <ToggleRow active={onGround} label="Use ground height" onClick={() => onOnGround(!onGround)} />
        )}
        <Setting name="Heights">
          <SegmentedControl
            label="Heights"
            size="sm"
            value={String(tall)}
            onChange={(times) => onTall(Number(times))}
            options={HEIGHTS.map((times) => ({ value: String(times), label: times === 1 ? 'True' : `×${times}` }))}
          />
        </Setting>
        {opacity !== null && (
          <Setting name="Ground" value={opacity > 0 ? `${Math.round(opacity * 100)}%` : 'Hidden'}>
            <Slider
              aria-label="How solid the ground is"
              min={0}
              max={100}
              step={5}
              value={[Math.round(opacity * 100)]}
              onValueChange={([percent]) => onOpacity(percent / 100)}
              formatValue={(percent) => (percent ? `${percent}%` : 'Hidden')}
            />
          </Setting>
        )}
      </div>
    </ToolbarPopover>
  )
}

function Setting({ name, value, children }: { name: string; value?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="flex justify-between font-medium">
        {name}
        <span className="font-normal tabular-nums text-muted-foreground">{value}</span>
      </p>
      {children}
    </div>
  )
}
