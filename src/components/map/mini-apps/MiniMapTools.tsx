import {
  isValidElement,
  lazy,
  Suspense,
  useContext,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Camera, Check, Layers, MapPin, MapPinPlus, NotebookPen, Pentagon, Route } from 'lucide-react'
import { useMap } from '@/components/ui/map-context'
import { MapControls } from '@/components/ui/map-controls'
import { MapControlOverflow, type MapControlOverflowItem } from '@/components/ui/map-control-overflow'
import { MapToolToggle } from '@/components/ui/map-tool-toggle'
import { cn } from '@/lib/utils'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button } from '@/components/ui/button'
import { BasemapThumbnailLabel } from '@/components/ui/basemap-thumbnail'
import { PLAIN_MAP_RASTER_TILES } from '@/lib/geo/basemapThumbnail'
import { readInterfaceTheme, saveInterfaceTheme } from '@/lib/interfaceTheme'
import { accents, basemaps, mapActions, mapAppearances, rasterFor, type MapAppearance } from '@/lib/mapApps/controls'
import { ExplorerCommands, useMiniDisplay, type CreateAction } from './display'
import { MiniBasemap } from './MiniBasemap'

const MiniFieldOverlay = lazy(() => import('@/maps/explorer/components/MiniFieldOverlay'))
const icons = { point: MapPin, photo: Camera, line: Route, polygon: Pentagon }

function Appearance({
  label,
  value,
  select,
}: {
  label: string
  value?: MapAppearance
  select(value: MapAppearance): void
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-3 gap-1">
        {mapAppearances.map((o) => (
          <Button
            key={o.value}
            size="sm"
            variant={(value ?? 'system') === o.value ? 'default' : 'outline'}
            aria-pressed={(value ?? 'system') === o.value}
            onClick={() => select(o.value)}
          >
            {o.label}
          </Button>
        ))}
      </div>
    </fieldset>
  )
}

function LayerPicker({ local, notes, toggle }: { local: boolean; notes: boolean; toggle?: () => void }) {
  const { settings, change, theme, mapTheme } = useMiniDisplay()
  const [palette, setPalette] = useState(readInterfaceTheme)
  const [error, setError] = useState(false)
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Basemap</legend>
        {local ? (
          <p className="text-sm">Using the project map. Return to an online map to switch styles.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {basemaps.map(({ value, label }) => {
              const active = value === (settings.baseLayer ?? 'streets')
              return (
                <Button
                  key={value}
                  size="sm"
                  variant="outline"
                  aria-pressed={active}
                  aria-label={label}
                  className="min-h-12 justify-start px-2 aria-pressed:border-primary aria-pressed:bg-primary/10"
                  onClick={() => change({ baseLayer: value })}
                >
                  <BasemapThumbnailLabel
                    label={label}
                    tiles={rasterFor(value)?.tiles ?? PLAIN_MAP_RASTER_TILES[mapTheme]}
                  />
                  {active && <Check className="ml-auto size-3.5 text-primary" />}
                </Button>
              )
            })}
          </div>
        )}
        {toggle && (
          <Button
            size="sm"
            variant="outline"
            className="mt-2 w-full justify-start"
            aria-pressed={notes}
            onClick={toggle}
          >
            <NotebookPen /> Field notes and photos {notes && <Check className="ml-auto" />}
          </Button>
        )}
      </fieldset>
      {!theme.forcedTheme && (
        <>
          <Appearance
            label="Map appearance"
            value={settings.mapAppearance}
            select={(mapAppearance) => change({ mapAppearance })}
          />
          <Appearance label="App appearance" value={theme.theme} select={theme.setTheme} />
        </>
      )}
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Accent colour</legend>
        <div className="grid grid-cols-4 gap-1">
          {accents.map((o) => {
            const selected = palette.light.primary === o.light && palette.dark.primary === o.dark
            return (
              <Button
                size="sm"
                key={o.value}
                aria-pressed={selected}
                className="h-auto flex-col gap-1 p-1 text-xs"
                variant={selected ? 'outline' : 'ghost'}
                onClick={() => {
                  const prev = readInterfaceTheme()
                  const next = {
                    ...prev,
                    light: { ...prev.light, primary: o.light },
                    dark: { ...prev.dark, primary: o.dark },
                  }
                  try {
                    saveInterfaceTheme(next)
                    setPalette(next)
                    setError(false)
                  } catch {
                    setError(true)
                  }
                }}
              >
                <span
                  style={{ backgroundColor: theme.resolvedTheme === 'dark' ? o.dark : o.light }}
                  className="size-5 rounded-full"
                />
                {o.label}
              </Button>
            )
          })}
        </div>
        {error && <p role="alert">The browser blocked saving this accent.</p>}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        Map appearance applies to Streets. Imagery and terrain require a connection.
      </p>
    </>
  )
}

// The notebook and basemap stay mounted when the control stack hides during a style change.
function ToolStack({ controls, items }: { controls: ReactNode; items: MapControlOverflowItem[] }) {
  if (isValidElement<ComponentProps<typeof MapControls>>(controls) && controls.type === MapControls) {
    const { children, showZoom = true, className, ...props } = controls.props
    return (
      <MapControls {...props} className={cn(className, 'items-end')} showZoom={false}>
        {children}
        <MapControlOverflow items={items} zoom={showZoom ? { priority: 1 } : undefined} />
      </MapControls>
    )
  }
  return (
    <>
      {controls}
      <MapControls position="top-right" className="items-end" showZoom={false}>
        <MapControlOverflow items={items} />
      </MapControls>
    </>
  )
}

export default function MiniMapTools({ controls, hidden }: { controls: ReactNode; hidden: boolean }) {
  const { isLoaded } = useMap()
  const explorer = useContext(ExplorerCommands)
  const { settings } = useMiniDisplay()
  const [menu, setMenu] = useState<'add' | 'layers' | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  const layers = useRef<HTMLButtonElement>(null)
  const [request, launch] = useState<{ action: CreateAction }>()
  const [show, setShow] = useState(true)
  const [editing, setEditing] = useState(false)
  const busy = explorer?.editing ?? editing
  function open(action: CreateAction) {
    setMenu(null)
    if (explorer) explorer.open(action)
    else {
      setShow(true)
      launch({ action })
    }
  }
  const items: MapControlOverflowItem[] = [
    {
      id: 'add',
      priority: 2,
      node: (
        <MapToolToggle
          ref={add}
          popup="dialog"
          icon={MapPinPlus}
          label="Add to map"
          active={menu === 'add'}
          onToggle={() => (busy ? open('notes') : setMenu(menu === 'add' ? null : 'add'))}
        />
      ),
    },
    {
      id: 'layers',
      priority: 3,
      node: (
        <MapToolToggle
          ref={layers}
          popup="dialog"
          icon={Layers}
          label="Map layers and appearance"
          active={menu === 'layers'}
          onToggle={() => setMenu(menu === 'layers' ? null : 'layers')}
        />
      ),
    },
  ]
  return (
    <>
      {hidden ? controls : <ToolStack controls={controls} items={items} />}
      <div hidden={hidden}>
        {!explorer?.local && <MiniBasemap base={settings.baseLayer ?? 'streets'} />}
        {!explorer && request && (
          <Suspense fallback={null}>
            <MiniFieldOverlay request={request} show={show} onEditing={setEditing} />
          </Suspense>
        )}
      </div>
      <AnchoredPopover
        anchorRef={add}
        open={menu === 'add'}
        onClose={() => setMenu(null)}
        initialFocus
        width={294}
        align="end"
        role="dialog"
        ariaLabel="Add to map"
        className="max-w-[calc(100vw-1rem)] p-2"
      >
        {mapActions.map(({ id, title, hint }) => {
          const Icon = icons[id]
          return (
            <Button
              key={id}
              aria-label={title}
              variant="ghost"
              className="h-auto w-full justify-start gap-3 whitespace-normal py-2 text-left"
              onClick={() => open(id)}
            >
              <Icon className="text-primary" />
              <span>
                {title}
                <span className="block text-xs font-normal text-muted-foreground">
                  {id === 'photo' ? 'Attach a picture to a point' : hint}
                </span>
              </span>
            </Button>
          )
        })}
        <Button variant="outline" size="sm" className="mt-1 w-full" onClick={() => open('notes')}>
          <NotebookPen />
          Field notes and photos
        </Button>
      </AnchoredPopover>
      <AnchoredPopover
        anchorRef={layers}
        suspendPlacement={!isLoaded && !hidden}
        open={menu === 'layers'}
        onClose={() => setMenu(null)}
        initialFocus
        width={332}
        align="end"
        role="dialog"
        ariaLabel="Map layers and appearance"
        className="max-w-[calc(100vw-1rem)] space-y-3 p-3"
      >
        {menu === 'layers' && (
          <LayerPicker
            local={!!explorer?.local}
            notes={explorer?.field ?? (!!request && show)}
            toggle={
              busy || explorer?.field ? undefined : explorer || !request ? () => open('notes') : () => setShow(!show)
            }
          />
        )}
      </AnchoredPopover>
    </>
  )
}
