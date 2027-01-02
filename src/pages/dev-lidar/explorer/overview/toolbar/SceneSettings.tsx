import { useState } from 'react'
import { Settings } from 'lucide-react'
import { StyledSelect } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { SELECT } from '../../DisplayControls'
import { detailSource } from '../../local/detail/source'
import { LookPicker } from './LookPicker'
import type { SceneController } from '../../useScene'
import { num } from '../../viewState'

/** How the scene is drawn. None of it changes what is measured, so it is apart from the layers and their colours. */
export function SceneSettings({ c, className }: { c: SceneController; className: string }) {
  const { s, patch } = c
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null)
  const [container, setContainer] = useState<Element | null>(null)
  return (
    // An expanded viewer covers the page, so its settings have to open inside it.
    <Popover onOpenChange={() => setContainer(trigger?.closest('[data-fullscreen="true"]') ?? null)}>
      <PopoverTrigger ref={setTrigger} className={className} aria-label="Scene settings" title="Scene settings">
        <Settings className="size-4" aria-hidden />
        <span className="hidden [@container(min-width:47rem)]:inline">Settings</span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        container={container}
        aria-label="Scene settings"
        className="max-h-[min(70dvh,520px)] w-[292px] space-y-3 overflow-y-auto overscroll-contain text-xs"
      >
        <LookPicker c={c} />
        <SegmentedControl
          label="Point shape"
          value={s.shape}
          onChange={(shape) => patch({ shape })}
          size="sm"
          options={[
            { value: 'circle', label: 'Circles' },
            { value: 'square', label: 'Squares' },
          ]}
        />
        <NumericRangeField
          label={s.fill ? 'Smallest point' : 'Point size'}
          min={0}
          max={8}
          step={0.25}
          display={s.size ? s.size + ' px' : 'Auto'}
          value={s.size}
          onChange={(size) => patch({ size })}
        />
        <SegmentedControl
          label="Fill gaps between points"
          value={s.fill || 'off'}
          onChange={(fill) => patch({ fill: fill !== 'off' && fill })}
          size="sm"
          options={[
            { value: 'off', label: 'No fill' },
            { value: 'flat', label: 'Flat' },
            { value: 'round', label: 'Round' },
          ]}
        />
        {s.fill && (
          <>
            <NumericRangeField
              label="Fill size"
              min={0.25}
              max={4}
              step={0.25}
              display={s.growth + '×'}
              value={s.growth}
              onChange={(growth) => patch({ growth })}
            />
            <p className="text-[11px] text-muted-foreground">
              Points grow until they meet, so crowns look solid at any zoom. Gaps in the cloud can be hidden.
            </p>
          </>
        )}
        <label className="flex items-center justify-between gap-2">
          Draw limit
          <StyledSelect
            value={s.budget}
            className={SELECT}
            aria-label="Draw limit"
            onChange={(e) => patch({ budget: Number(e.target.value) })}
          >
            {[25000, 50000, 100000, 750000].map((n) => (
              <option key={n} value={n}>
                {n < 750000 ? num(n) : detailSource(c.opened) ? 'As you zoom in' : 'All loaded'}
              </option>
            ))}
          </StyledSelect>
        </label>
        <SegmentedControl
          label="Camera projection"
          value={s.projection}
          onChange={(projection) => patch({ projection })}
          size="sm"
          options={[
            { value: 'orthographic', label: 'Orthographic' },
            { value: 'perspective', label: 'Perspective' },
          ]}
        />
        {s.projection === 'perspective' && (s.mode !== 'points' || s.also.length > 0) && (
          <p className="text-[11px] text-muted-foreground">Voxels and surface cells are drawn without perspective.</p>
        )}
        <ToggleRow tone="teal" active={s.edl} onClick={() => patch({ edl: !s.edl })} label="Eye-dome lighting" />
        {s.edl && (
          <SegmentedControl
            label="Edges"
            value={s.outline ? 'outline' : 'soft'}
            onChange={(edges) => patch({ outline: edges === 'outline' })}
            size="sm"
            options={[
              { value: 'soft', label: 'Soft shading' },
              { value: 'outline', label: 'Dark outlines' },
            ]}
          />
        )}
        {s.edl && (
          <NumericRangeField
            label="Edge strength"
            min={0.25}
            max={4}
            step={0.25}
            display={s.strength + '×'}
            value={s.strength}
            onChange={(strength) => patch({ strength })}
          />
        )}
        <SegmentedControl
          label="Scene background"
          value={s.snow ? 'winter' : s.light ? 'light' : 'dark'}
          onChange={(v) => patch({ light: v === 'light', snow: v === 'winter' })}
          size="sm"
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
            { value: 'winter', label: 'Snow' },
          ]}
        />
        {s.snow && (
          <p className="text-[11px] text-muted-foreground">
            Decorative snowflakes stay out of exports and measurements.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
