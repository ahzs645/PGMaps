import { Layers, Moon, Search, Sun, X } from 'lucide-react'
import { KeySwatch } from '@pgmaps/geo-toolkit/ui/key-swatch'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { cn } from '@/lib/utils'
import { TRIP_BASEMAPS, TRIP_PALETTES, type TripBasemapId } from './basemaps'
import type { TripLayer } from './catalogue'

/** A basemap in a few strokes of its own colours: the tiles are vectors, with no picture to fetch. */
function BasemapPicture({ id, dark, className }: { id: TripBasemapId; dark: boolean; className?: string }) {
  const c = TRIP_PALETTES[id][dark ? 'dark' : 'light']
  return (
    <svg viewBox="0 0 48 34" className={cn('rounded-md border border-border', className)} aria-hidden="true">
      <rect width="48" height="34" fill={c.ground} />
      <path d="M0 0h20c1 6-5 9-9 11S3 17 0 16z" fill={c.park} />
      <path d="M48 34H27c-1-6 5-6 8-9s7-5 13-4z" fill={c.water} />
      <path d="M-1 27C11 25 17 21 25 13S39 3 49 5" fill="none" stroke={c.roadCasing} strokeWidth="3.6" />
      <path d="M-1 27C11 25 17 21 25 13S39 3 49 5" fill="none" stroke={c.road} strokeWidth="2" />
      <path d="M17 35C18 28 15 24 19 18S30 8 28-1" fill="none" stroke={c.minor} strokeWidth="1" />
    </svg>
  )
}

/** Which basemap, light or dark, and the ways into the layers. */
export function MapChrome({
  basemap,
  onBasemap,
  panelOpen,
  onPanel,
  onSearch,
  count,
}: {
  basemap: TripBasemapId
  onBasemap: (id: TripBasemapId) => void
  panelOpen: boolean
  onPanel: () => void
  onSearch: () => void
  /** How many layers and kinds of place are on. */
  count: number
}) {
  const { resolvedTheme, setTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const label = TRIP_BASEMAPS.find(({ id }) => id === basemap)?.label
  return (
    <div className="flex items-start justify-end gap-2">
      <div className="flex items-center gap-1 rounded-xl border border-border bg-background/95 p-1 shadow-md backdrop-blur">
        <ActionMenu
          label="Basemap"
          triggerTitle="Basemap"
          triggerClassName="flex h-auto w-auto items-center gap-2 rounded-lg p-1 pr-2 text-xs font-medium hover:bg-accent"
          trigger={
            <>
              <BasemapPicture id={basemap} dark={dark} className="h-8 w-11" />
              {label}
            </>
          }
          items={TRIP_BASEMAPS.map((option) => ({
            id: option.id,
            label: option.label,
            preview: <BasemapPicture id={option.id} dark={dark} className="h-7 w-10" />,
            radio: true,
            checked: option.id === basemap,
            onSelect: () => onBasemap(option.id),
          }))}
        />
        <span className="flex flex-col">
          {(['light', 'dark'] as const).map((scheme) => {
            const Icon = scheme === 'light' ? Sun : Moon
            return (
              <button
                key={scheme}
                type="button"
                aria-pressed={dark === (scheme === 'dark')}
                aria-label={scheme === 'light' ? 'Light map' : 'Dark map'}
                title={scheme === 'light' ? 'Light' : 'Dark'}
                onClick={() => setTheme(scheme)}
                className="flex h-5 w-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-secondary aria-pressed:text-foreground touch:h-8 touch:w-9"
              >
                <Icon className="size-3.5" />
              </button>
            )
          })}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <Button
          size="icon"
          variant="outline"
          className="relative rounded-full bg-background/95 shadow-md"
          aria-label={count ? `Layers, ${count} on` : 'Layers'}
          aria-pressed={panelOpen}
          title="Layers"
          onClick={onPanel}
        >
          <Layers />
          {count > 0 && (
            <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground">
              {count}
            </span>
          )}
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="rounded-full bg-background/95 shadow-md max-md:hidden"
          aria-label="Search layers and places"
          title="Search layers and places (⌘K)"
          onClick={onSearch}
        >
          <Search />
        </Button>
      </div>
    </div>
  )
}

/** What each layer that is on looks like, with its choices, small enough to sit over the map. */
export function LegendPills({
  layers,
  choices,
  onChoice,
  onOff,
  zoom,
  failed,
}: {
  layers: readonly TripLayer[]
  choices: Readonly<Record<string, string>>
  onChoice: (id: string, value: string) => void
  onOff: (id: string) => void
  zoom: number
  /** Why a timed layer has nothing to show. */
  failed: string | null
}) {
  if (!layers.length) return null
  return (
    <ul className="flex flex-col items-end gap-1.5" aria-label="Layers on the map">
      {layers.map((layer) => {
        const far = layer.minZoom !== undefined && zoom < layer.minZoom - 0.5
        const broken = layer.draw.kind === 'timed' && failed
        return (
          <li
            key={layer.id}
            className="flex max-w-full flex-wrap items-center justify-end gap-2 rounded-full border border-border bg-background/95 py-1 pl-3 pr-1 text-xs shadow-md backdrop-blur"
          >
            <span className="font-medium">{layer.label}</span>
            {far || broken ? (
              <span role="status" className="text-muted-foreground">
                {far ? 'Zoom in to see it' : 'Could not be read'}
              </span>
            ) : (
              <KeySwatch
                {...layer.key}
                low={layer.low}
                high={layer.high}
                className="tabular-nums text-muted-foreground"
                barClassName="w-14"
              />
            )}
            {layer.choice && (
              <StyledSelect
                aria-label={layer.choice.label}
                value={choices[layer.id] ?? layer.choice.initial}
                onValueChange={(value) => onChoice(layer.id, value)}
                options={layer.choice.options}
                className="w-24 rounded-full border-none bg-secondary px-2 py-0.5 text-xs"
              />
            )}
            <button
              type="button"
              aria-label={`Turn off ${layer.label}`}
              onClick={() => onOff(layer.id)}
              className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:size-8"
            >
              <X className="size-3.5" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
