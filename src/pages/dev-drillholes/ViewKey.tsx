import { ColorField } from '@/components/ui/color-field'
import { MapLegendPanel } from '@/components/ui/map-panels'
import { NOT_DETECTED } from '@/lib/drillholes/grades'
import { rangeOf, type Key } from './paints'
import { rockFill } from './patterns'
import type { RockColors } from './useRockColors'

/** What the colours are, as one strip in the corner of the 3D view; pressed, every key by name. */
export function ViewKey({ name, keys, rocks }: { name: string; keys: readonly Key[]; rocks: RockColors }) {
  const grades = keys.filter(({ least }) => least)
  const rock = keys.filter(({ group }) => group !== undefined)
  const measured = grades.filter(({ least }) => least !== NOT_DETECTED)
  return (
    <MapLegendPanel
      width="fit"
      role="group"
      aria-label="Key"
      collapsible
      defaultCollapsed
      title={
        <span className="flex items-center gap-1.5">
          {/* The dropdown above the view names the metal, and a phone has room for one of the two. */}
          {measured.length ? <span className="sr-only">{name}</span> : name}
          <span className="flex overflow-hidden rounded-sm" aria-hidden>
            {[...rock, ...grades].map(({ label, color }) => (
              <span key={label} className="h-2 w-2.5" style={{ background: color }} />
            ))}
          </span>
          {measured.length > 0 && (
            <span className="font-normal tabular-nums text-muted-foreground">
              {rangeOf(measured.map(({ least = '' }) => least))}
            </span>
          )}
        </span>
      }
      className="bottom-5 right-1 data-[collapsed]:bottom-1 max-h-[calc(100%_-_1.5rem)] py-1.5 workspace-desktop:bottom-5 workspace-desktop:data-[collapsed]:bottom-1 workspace-desktop:py-1.5"
    >
      <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs tabular-nums">
        {keys.map((key) => (
          <li key={key.label} className="flex items-center gap-1.5">
            <Swatch {...key} rocks={rocks} />
            {key.label}
          </li>
        ))}
      </ul>
    </MapLegendPanel>
  )
}

/** A key's sample. A rock's is a button that changes its colour everywhere on the page. */
function Swatch({ label, color, group, thick, dashed, rocks }: Key & { rocks: RockColors }) {
  if (group !== undefined)
    return (
      <span className="relative inline-flex">
        <ColorField
          size="sm"
          value={color ?? null}
          onChange={(next) => rocks.choose(group, next)}
          label={`Colour for ${label}`}
          resettable={rocks.isChosen(group)}
          side="top"
        />
        {rocks.marked && color && (
          <span
            className="pointer-events-none absolute left-px top-px size-3 rounded-sm"
            style={rockFill(group, color, true)}
            aria-hidden
          />
        )}
      </span>
    )
  if (thick === undefined) return <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
  const ink = color ?? 'currentColor'
  return (
    <span
      className="w-5 rounded-[1px]"
      style={{
        height: thick,
        background: dashed ? `repeating-linear-gradient(90deg, ${ink} 0 5px, transparent 5px 7.5px)` : ink,
      }}
      aria-hidden
    />
  )
}
