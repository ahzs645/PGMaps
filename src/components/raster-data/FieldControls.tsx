import { ToggleRow } from '@/components/ui/toggle-row'
import { RampField } from '@/components/ui/ramp-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { FIELD_RAMPS, USUAL_SUN, type FieldLook } from './fieldLook'

const RANGES = [
  { value: 'whole', label: 'Whole grid' },
  { value: 'view', label: 'What’s on screen' },
] as const

/** The colours, stretch and light of a field of readings. */
export function FieldControls({ look, onLook }: { look: FieldLook; onLook: (look: FieldLook) => void }) {
  const set = (change: Partial<FieldLook>) => onLook({ ...look, ...change })
  return (
    <div className="space-y-3 text-xs">
      <RampField
        label="Colours"
        value={look.ramp}
        ramps={FIELD_RAMPS}
        reverse={look.reverse}
        onReverseChange={(reverse) => set({ reverse })}
        onChange={(ramp) => set({ ramp })}
      />
      <div>
        <p className="mb-1 font-medium">Spread colours over</p>
        <SegmentedControl<FieldLook['range']>
          label="Spread colours over"
          value={look.range}
          options={RANGES}
          onChange={(range) => set({ range })}
        />
      </div>
      <ToggleRow
        label="Equalise"
        description="Brings out faint detail"
        active={look.equalise}
        onClick={() => set({ equalise: !look.equalise })}
      />
      <ToggleRow
        label="Hillshade"
        description="Lit from one side, as if they were hills"
        active={look.sun !== null}
        onClick={() => set({ sun: look.sun === null ? USUAL_SUN : null })}
      />
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2">
        {look.sun !== null && (
          <>
            <span>Light from</span>
            <Slider
              aria-label="Light from"
              min={0}
              max={345}
              step={15}
              value={[look.sun]}
              onValueChange={([sun]) => set({ sun })}
              formatValue={(sun) => `${sun} degrees`}
            />
            <span className="w-10 text-right tabular-nums">{look.sun}°</span>
          </>
        )}
        <span>Opacity</span>
        <Slider
          aria-label="Opacity"
          min={10}
          max={100}
          step={5}
          value={[Math.round(look.opacity * 100)]}
          onValueChange={([percent]) => set({ opacity: percent / 100 })}
          formatValue={(percent) => `${percent} percent`}
        />
        <span className="w-10 text-right tabular-nums">{Math.round(look.opacity * 100)}%</span>
      </div>
    </div>
  )
}
