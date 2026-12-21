import { ArrowDown, ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { StyledSelect } from '@/components/ui/styled-select'
import { cn } from '@/lib/utils'
import type { GroundChoice, GroundLayerId } from './groundLayers'
import type { RegionalGroundState } from './useRegionalGround'

/** What the Layers pane's terrain group needs to offer the ground the road reads. */
export interface GroundEntry {
  /** The stored choice, or the terrain alone. */
  choice: GroundChoice
  /** The read layers in the order each point asks them. */
  order: readonly GroundLayerId[]
  /** Each layer's name and cell size, as its row shows them. */
  layers: Record<GroundLayerId, { name: string; detail: string }>
  regional: RegionalGroundState
  /** Why the regional DEM cannot be read beside this terrain; the rows are then not offered. */
  unavailable?: string | null
  disabled?: boolean
  onChange: (choice: GroundChoice) => void
}

const ORDINALS = ['1st', '2nd', '3rd']

/**
 * The ground the road reads, in the Layers pane: each layer with whether it is read and its place in
 * the order, and which answers where two both have ground. A point is read from the first layer that
 * has ground there, so the roads keep their sections where the terrain has no cells.
 */
export function GroundSourcesField({ ground }: { ground: GroundEntry }) {
  const { choice, order, layers, regional, unavailable, disabled, onChange } = ground
  if (unavailable)
    return (
      <p className="text-2xs text-muted-foreground" data-testid="road-ground-sources">
        The road reads this terrain. {unavailable}
      </p>
    )
  const listed = choice.priority === 'listed'
  const toggle = (id: GroundLayerId, read: boolean) =>
    onChange({ ...choice, read: choice.order.filter((layer) => (layer === id ? read : choice.read.includes(layer))) })
  const move = (id: GroundLayerId, by: -1 | 1) => {
    const at = choice.order.indexOf(id)
    const next = [...choice.order]
    next.splice(at, 1)
    next.splice(at + by, 0, id)
    onChange({ ...choice, order: next, read: next.filter((layer) => choice.read.includes(layer)) })
  }
  const both = choice.read.length > 1
  return (
    <div
      className="space-y-1.5 border-t pt-1.5"
      data-testid="road-ground-sources"
      role="group"
      aria-label="Ground the road reads"
    >
      <p className="flex items-center gap-1 text-xs font-medium">
        Ground the road reads
        <InfoTip label="About the ground the road reads">
          Sections, the profile, quantities and route searches read the first layer that has ground at each point. With
          both read, a road that runs off the terrain keeps its sections, read from the regional DEM there: about 20 m
          cells from mixed sources, its vertical datum unverified, so expect a step of a metre or two where it meets the
          terrain. The layers are never merged, and nothing here changes the terrain.
        </InfoTip>
      </p>
      <ul className="space-y-0.5">
        {choice.order.map((id, index) => {
          const read = choice.read.includes(id)
          const place = order.indexOf(id)
          const layer = layers[id]
          const lastRead = read && choice.read.length === 1
          return (
            <li key={id} className="flex min-w-0 items-center gap-1.5 text-xs" data-ground-layer={id}>
              <input
                type="checkbox"
                className="shrink-0"
                checked={read}
                disabled={disabled || lastRead}
                aria-label={`Read ${layer.name}`}
                title={lastRead ? 'The road reads at least one layer' : undefined}
                onChange={(event) => toggle(id, event.target.checked)}
              />
              <span className={cn('min-w-0 flex-1 truncate', !read && 'text-muted-foreground')} title={layer.name}>
                {layer.name}
              </span>
              <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{layer.detail}</span>
              <span
                className="w-6 shrink-0 text-right text-2xs text-muted-foreground tabular-nums"
                title={read && both ? 'Its place in the reading order' : undefined}
              >
                {read && both && place >= 0 ? ORDINALS[place] : ''}
              </span>
              {listed && (
                <span className="flex shrink-0">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    disabled={disabled || index === 0}
                    aria-label={`Read ${layer.name} earlier`}
                    title="Read earlier"
                    onClick={() => move(id, -1)}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    disabled={disabled || index === choice.order.length - 1}
                    aria-label={`Read ${layer.name} later`}
                    title="Read later"
                    onClick={() => move(id, 1)}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <label className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
        <span className="shrink-0">Where both have ground</span>
        <StyledSelect
          className="min-w-0 flex-1"
          aria-label="Where both have ground, read"
          value={choice.priority}
          disabled={disabled || !both}
          onChange={(event) => onChange({ ...choice, priority: event.target.value === 'listed' ? 'listed' : 'finer' })}
        >
          <option value="finer">The finer cells</option>
          <option value="listed">The one listed first</option>
        </StyledSelect>
      </label>
      {regional.state !== 'off' && (
        <p
          className={cn('text-2xs', regional.state === 'failed' ? 'text-danger' : 'text-muted-foreground')}
          data-testid="road-ground-regional-state"
          role={regional.state === 'failed' ? 'alert' : undefined}
        >
          {regional.state === 'loading'
            ? 'Loading the regional DEM round the roads…'
            : regional.state === 'failed'
              ? `The regional DEM did not load: ${regional.message}`
              : `The regional DEM is read round the roads${regional.missingTiles ? '; some of its tiles were missing' : ''}.`}
        </p>
      )}
    </div>
  )
}
