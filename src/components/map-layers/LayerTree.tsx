/**
 * A map's Layers list as a tree (docs/shared-ui.md, **Layers lists**): rows with an eye and quiet actions, groups that
 * fold and switch all their rows, the basemap with a way to change it. The road designer's Layers and the visual
 * quality plan's both build from these; a tool hands rows and groups, never its own tree markup.
 */
import { createContext, useContext, useId, useState, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import { ChevronRight, Eye, EyeOff, Map as MapIcon, MoreHorizontal } from 'lucide-react'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/** Row actions share one quiet look and one column, so the icons line up down the tree. */
export const layerRowActionClass = 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground [&_svg]:size-3.5'

/** Rename and remove wait for the pointer, the keyboard or an open row; a touch screen always shows them. */
export const layerQuietActionClass =
  'opacity-0 focus-visible:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100 touch:opacity-100'

/** The eye on a row: shows or hides what the row names (a layer, a road, a whole group). */
export function LayerEye({
  visible,
  label,
  onToggle,
  disabled,
  title,
}: {
  visible: boolean
  /** What it shows or hides, for its name: "all design roads" gives "Hide all design roads". */
  label: string
  onToggle: () => void
  disabled?: boolean
  title?: string
}) {
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      className={layerRowActionClass}
      aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
      title={title ?? (visible ? 'Hide' : 'Show')}
      disabled={disabled}
      onClick={onToggle}
    >
      {visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
    </Button>
  )
}

/**
 * A disclosure row with its actions beside the toggle so each action has its own focus target.
 * A row with nothing under it has no chevron, and `editor` stands in for the name while it is edited.
 */
export function LayerBranch({
  name,
  detail,
  icon,
  open,
  toggle,
  onPress,
  actions,
  children,
  muted,
  guide = true,
  editor,
  tag,
  title = name,
  lead,
  rowProps,
  dropAt,
}: {
  name: string
  detail?: string
  icon: ReactNode
  open: boolean
  toggle: () => void
  /** A click on the name of a row with nothing under it. The row's eye does the same from the keyboard. */
  onPress?: () => void
  actions?: ReactNode
  children: ReactNode
  muted?: boolean
  /** False sets the body under the row's name with no rule: a row's own details, not more rows. */
  guide?: boolean
  editor?: ReactNode
  /** What the row is, at its right end: a layer's role while it is folded. */
  tag?: string
  title?: string
  /** Before the row's toggle: the grip that moves it. */
  lead?: ReactNode
  /** On the row itself: where a dragged row is dropped. */
  rowProps?: HTMLAttributes<HTMLDivElement>
  /** A dragged row would land here: a line over or under this one. */
  dropAt?: 'above' | 'below' | null
}) {
  const id = useId()
  const expandable = children != null && children !== false
  const chevron = expandable ? (
    <ChevronRight aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')} />
  ) : (
    <span className="size-3.5 shrink-0" aria-hidden="true" />
  )
  const label = (
    <>
      <span className={cn('flex min-w-0 items-center gap-1.5', muted && 'text-muted-foreground')}>
        {icon}
        <span className="truncate">{name}</span>
      </span>
      {detail && <span className="shrink-0 text-2xs text-muted-foreground">{detail}</span>}
      {tag && <span className="ml-auto shrink-0 pl-1 pr-0.5 text-2xs text-muted-foreground">{tag}</span>}
    </>
  )
  const rowClass = 'flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1 text-left text-xs touch:min-h-11'
  return (
    <>
      <div className="group/row relative flex min-w-0 items-center rounded-sm hover:bg-accent" {...rowProps}>
        {dropAt && (
          <span
            className={cn(
              'pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-primary',
              dropAt === 'above' ? 'top-0' : 'bottom-0',
            )}
            aria-hidden="true"
          />
        )}
        {lead}
        {editor ? (
          <div className={cn(rowClass, 'py-0.5')}>
            {chevron}
            {editor}
          </div>
        ) : expandable ? (
          <button
            type="button"
            className={cn(rowClass, 'py-1.5 focus-visible:outline focus-visible:outline-primary')}
            aria-expanded={open}
            aria-controls={id}
            onClick={toggle}
            title={title}
          >
            {chevron}
            {label}
          </button>
        ) : (
          <div className={cn(rowClass, 'py-1.5', onPress && 'cursor-pointer')} title={title} onClick={onPress}>
            {chevron}
            {label}
          </div>
        )}
        {actions && <div className="flex shrink-0">{actions}</div>}
      </div>
      {expandable && (
        <div id={id} hidden={!open} className={guide ? 'ml-2.5 border-l border-border pl-2' : 'pl-6'}>
          {open && children}
        </div>
      )}
    </>
  )
}

/** A background the plan draws for context, shown and hidden from the Layers list. */
export type MapLayerSwitch = {
  key: string
  name: string
  /** What it is, as the row's tooltip. */
  description: string
  visible: boolean
  /** Why it cannot be shown now, when it cannot. */
  unavailable?: string
  /** A short word on what it holds now, beside its name ("Loading…", "12 near the scene"). */
  status?: string
  /** How the map draws it, before its name: the legend's swatch. */
  swatch?: ReactNode
  onVisibleChange: (visible: boolean) => void
  /**
   * Shown only by its own eye: a group's eye or *Hide all* hides it, but nothing turns it on for it. For layers that
   * read imagery from the network (Sentinel-2, canopy height, the Wayback timeline), which stay the person's choice.
   */
  alone?: boolean
}

/** Hides or shows a list of layers as one switch: showing passes over the layers that are shown only by their own eye. */
export function setLayersShown(layers: readonly MapLayerSwitch[], visible: boolean) {
  for (const layer of layers) {
    if (layer.unavailable || (visible && layer.alone) || layer.visible === visible) continue
    layer.onVisibleChange(visible)
  }
}

/** Shows these layers and hides the rest of the list. One layer asked for by name is shown even if it is `alone`. */
export function showOnlyLayers(all: readonly MapLayerSwitch[], keep: readonly MapLayerSwitch[]) {
  const kept = new Set(keep.map((layer) => layer.key))
  setLayersShown(
    all.filter((layer) => !kept.has(layer.key)),
    false,
  )
  if (keep.length !== 1) setLayersShown(keep, true)
  else if (!keep[0].visible && !keep[0].unavailable) keep[0].onVisibleChange(true)
}

/** Every layer the list switches, so a row's menu reaches past its own group (*Show only this layer*). */
const LayerListContext = createContext<readonly MapLayerSwitch[] | null>(null)
export const LayerListProvider = LayerListContext.Provider

/** A row's options: a quiet ⋯ before its eye. A right-click on the row opens the same menu. */
function LayerRowMenu({ name, items }: { name: string; items: readonly (ActionMenuItem | false)[] }) {
  return (
    <ActionMenu
      label={`Options for ${name}`}
      items={items}
      width={264}
      trigger={<MoreHorizontal className="size-3.5" aria-hidden="true" />}
      triggerTitle="Options"
      triggerClassName={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-md aria-expanded:opacity-100 touch:size-10',
        layerRowActionClass,
        layerQuietActionClass,
      )}
    />
  )
}
function openRowMenu(event: MouseEvent<HTMLElement>) {
  const menu = event.currentTarget.querySelector<HTMLElement>('[aria-haspopup="menu"]')
  if (!menu) return
  event.preventDefault()
  if (menu.getAttribute('aria-expanded') !== 'true') menu.click()
}

/** A plan display layer as one row: its name, which a click shows or hides, its options and its eye. */
export function LayerSwitchRow({
  layer,
  group,
}: {
  layer: MapLayerSwitch
  /** The group it is listed in, for its menu. */
  group?: { name: string; layers: readonly MapLayerSwitch[] }
}) {
  const list = useContext(LayerListContext) ?? group?.layers ?? []
  const others = list.filter((other) => other.key !== layer.key && !other.unavailable)
  const beside = group?.layers.filter((other) => other.key !== layer.key && !other.unavailable) ?? []
  const toggle = () => layer.onVisibleChange(!layer.visible)
  return (
    <li data-base-layer={layer.key}>
      <LayerBranch
        name={layer.name}
        detail={layer.status}
        title={layer.unavailable ?? layer.description}
        icon={
          layer.swatch ? (
            <span className="flex w-5 shrink-0 items-center justify-center" aria-hidden="true">
              {layer.swatch}
            </span>
          ) : null
        }
        muted={!layer.visible || !!layer.unavailable}
        open={false}
        toggle={() => {}}
        onPress={layer.unavailable ? undefined : toggle}
        rowProps={{ onContextMenu: openRowMenu }}
        actions={
          <>
            {others.length > 0 && !layer.unavailable && (
              <LayerRowMenu
                name={layer.name}
                items={[
                  { id: 'only', label: 'Show only this layer', onSelect: () => showOnlyLayers(list, [layer]) },
                  {
                    id: 'others',
                    label: 'Hide all others',
                    disabled: !others.some((other) => other.visible),
                    onSelect: () => setLayersShown(others, false),
                  },
                  beside.length > 0 &&
                    beside.length < others.length && {
                      id: 'group',
                      label: `Hide others in ${group!.name}`,
                      disabled: !beside.some((other) => other.visible),
                      onSelect: () => setLayersShown(beside, false),
                    },
                  { type: 'separator', id: 'line' },
                  { id: 'all', label: 'Show all layers', onSelect: () => setLayersShown(list, true) },
                  { id: 'none', label: 'Hide all layers', onSelect: () => setLayersShown(list, false) },
                ]}
              />
            )}
            <LayerEye
              visible={layer.visible}
              label={layer.name}
              title={layer.unavailable ?? (layer.visible ? 'Hide layer' : 'Show layer')}
              disabled={!!layer.unavailable}
              onToggle={toggle}
            />
          </>
        }
      >
        {null}
      </LayerBranch>
    </li>
  )
}

/**
 * The basemap as the first row of Base map: what the plan is drawn on, and *Change* to pick another from the same
 * pictures the map's Basemap button shows.
 */
export function BasemapRow({ choice, disabled }: { choice: BasemapChoice; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const current = choice.options.find((option) => option.value === choice.value) ?? choice.options[0]
  const hidden = choice.shown === false
  const name = (option: (typeof choice.options)[number]) =>
    option.name ??
    (typeof option.label === 'string' ? option.label : option.value[0].toUpperCase() + option.value.slice(1))
  return (
    <li data-base-layer="basemap" className="group/row flex min-w-0 items-center rounded-sm hover:bg-accent">
      <div
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1 py-1.5 text-left text-xs touch:min-h-11"
        title={choice.unavailable ?? current?.description}
      >
        <span className="size-3.5 shrink-0" aria-hidden="true" />
        <span className={cn('min-w-0 truncate', (choice.unavailable || hidden) && 'text-muted-foreground')}>
          Basemap: {current ? name(current) : choice.value}
          {hidden && ' (hidden)'}
        </span>
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            size="2xs"
            variant="ghost"
            className="mr-0.5 shrink-0 text-muted-foreground hover:text-foreground"
            disabled={disabled || !!choice.unavailable}
            title={choice.unavailable ?? 'Change the basemap'}
            aria-label="Change the basemap"
          >
            Change
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-1.5" aria-label="Basemap">
          <ul className="grid gap-1" role="list">
            {choice.options.map((option) => (
              <li key={option.value}>
                <button
                  type="button"
                  aria-pressed={option.value === choice.value}
                  className="flex w-full items-center gap-2 rounded-md p-1.5 text-left text-xs hover:bg-accent aria-[pressed=true]:bg-primary/10 aria-[pressed=true]:font-medium"
                  onClick={() => {
                    // Choosing a basemap shows it, as choosing it in the plan's Basemap button does.
                    choice.onChange(option.value)
                    choice.onShownChange?.(true)
                    setOpen(false)
                  }}
                >
                  <span className="min-w-0 flex-1">{option.label}</span>
                  {option.description && (
                    <span className="max-w-[45%] text-right text-2xs leading-tight text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      {choice.onShownChange && (
        <LayerEye
          visible={!hidden}
          label="the basemap"
          title={choice.unavailable ?? (hidden ? 'Show the basemap' : 'Hide the basemap: a plain background')}
          disabled={disabled || !!choice.unavailable}
          onToggle={() => choice.onShownChange?.(hidden)}
        />
      )}
    </li>
  )
}

/** The map's basemap, the same choice as its Basemap button, changed from the Base map group. */
export type BasemapChoice = {
  value: string
  /** `name` is the option in words, for a label that is a picture and a value that is not a word (`topo`). */
  options: ReadonlyArray<{ value: string; label: ReactNode; name?: string; description?: string }>
  onChange: (value: string) => void
  /**
   * Whether it is drawn; hidden, the map is drawn on a plain background (*None* in the road plan's Basemap button).
   * A map that always draws its basemap leaves both out, and its row has no eye.
   */
  shown?: boolean
  onShownChange?: (shown: boolean) => void
  /** Why it cannot be changed now (a project on the flat plane has no basemap). */
  unavailable?: string
}

/**
 * The Base map group: the basemap first, then the map's own backgrounds, with one eye for all of them (an imagery row
 * marked `alone` is hidden by it but shown again only by its own eye).
 */
export function BaseMapGroup({
  basemap,
  layers = [],
  disabled,
  defaultOpen = true,
}: {
  basemap?: BasemapChoice
  layers?: readonly MapLayerSwitch[]
  disabled?: boolean
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const { shown, set, switchable } = baseMapSwitch(basemap, layers)
  if (!basemap && !layers.length) return null
  return (
    <li>
      <LayerBranch
        name="Base map"
        icon={<MapIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        open={open}
        toggle={() => setOpen(!open)}
        muted={!shown}
        actions={
          switchable && (
            <LayerEye
              visible={shown}
              label="the base map"
              title={shown ? 'Hide the basemap and its layers' : 'Show the basemap and its layers'}
              onToggle={() => set(!shown)}
            />
          )
        }
      >
        <ul>
          {basemap && <BasemapRow choice={basemap} disabled={disabled} />}
          {layers.map((layer) => (
            <LayerSwitchRow key={layer.key} layer={layer} group={{ name: 'Base map', layers }} />
          ))}
        </ul>
      </LayerBranch>
    </li>
  )
}

/** Whether the base map reads as shown, and the switch *Hide all* and the group's eye use. */
export function baseMapSwitch(basemap: BasemapChoice | undefined, layers: readonly MapLayerSwitch[]) {
  const switchableLayers = layers.filter((layer) => !layer.unavailable)
  const basemapSwitchable = !!basemap?.onShownChange && !basemap.unavailable
  const shown = switchableLayers.some((layer) => layer.visible) || (basemapSwitchable && basemap.shown !== false)
  return {
    shown,
    /** How many switches it holds, for *Hide all*'s count. */
    count: switchableLayers.length + (basemapSwitchable ? 1 : 0),
    switchable: switchableLayers.length > 0 || basemapSwitchable,
    set: (visible: boolean) => {
      setLayersShown(layers, visible)
      if (basemapSwitchable) basemap.onShownChange?.(visible)
    },
  }
}

/** *Hide all* / *Show all* in a Layers pane's title bar: one eye for everything the list can hide. */
export function LayersHideAllButton({
  shown,
  onToggle,
  hideTitle,
  showTitle,
}: {
  /** Whether anything the list switches is shown. */
  shown: boolean
  onToggle: (visible: boolean) => void
  hideTitle: string
  showTitle: string
}) {
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="shrink-0 text-muted-foreground"
      aria-label={shown ? 'Hide all layers' : 'Show all layers'}
      title={shown ? hideTitle : showTitle}
      onClick={() => onToggle(!shown)}
    >
      {/* Like each row's eye: open while anything shows. */}
      {shown ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}
    </Button>
  )
}

/** A group of switches that folds, with one eye for all of them (an `alone` switch is shown again only by its own). */
export function LayerSwitchGroup({
  name,
  icon,
  layers,
  title,
  defaultOpen = true,
}: {
  name: string
  icon: ReactNode
  layers: readonly MapLayerSwitch[]
  title?: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const switchable = layers.filter((layer) => !layer.unavailable)
  const shown = switchable.some((layer) => layer.visible)
  const list = useContext(LayerListContext)
  if (!layers.length) return null
  return (
    <li>
      <LayerBranch
        name={name}
        title={title}
        icon={icon}
        open={open}
        toggle={() => setOpen(!open)}
        muted={!shown}
        rowProps={{ onContextMenu: openRowMenu }}
        actions={
          switchable.length > 0 && (
            <>
              {list && list.length > layers.length && (
                <LayerRowMenu
                  name={name}
                  items={[
                    { id: 'only', label: 'Show only this group', onSelect: () => showOnlyLayers(list, layers) },
                    { id: 'all', label: 'Show all in this group', onSelect: () => setLayersShown(layers, true) },
                    { id: 'none', label: 'Hide all in this group', onSelect: () => setLayersShown(layers, false) },
                  ]}
                />
              )}
              {/* A group of layers shown only by their own eyes has nothing for this one to show. */}
              {(shown || switchable.some((layer) => !layer.alone)) && (
                <LayerEye
                  visible={shown}
                  label={`every layer in ${name}`}
                  title={shown ? `Hide ${name.toLowerCase()}` : `Show ${name.toLowerCase()}`}
                  onToggle={() => setLayersShown(layers, !shown)}
                />
              )}
            </>
          )
        }
      >
        <ul>
          {layers.map((layer) => (
            <LayerSwitchRow key={layer.key} layer={layer} group={{ name, layers }} />
          ))}
        </ul>
      </LayerBranch>
    </li>
  )
}
