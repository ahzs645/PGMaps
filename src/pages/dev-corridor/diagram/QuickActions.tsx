import { useRef, type ReactNode } from 'react'
import { Copy, EyeOff, Focus, Layers, LocateFixed, MapPin, Pencil, Trash2, X } from 'lucide-react'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button } from '@/components/ui/button'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { XY } from '../city/sceneData'
import { createItem, nextId } from './items'
import { layerNames, type Layer } from './model'
import { geographic, siteFor } from './site'
import { errorText, type Diagram } from './useDiagram'

export type Anchor = { screen: XY; at?: XY }
export function QuickActions({
  d,
  anchor,
  compact,
  close,
}: {
  d: Diagram
  anchor: Anchor | null
  compact: boolean
  close: () => void
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const { p, item, picked, building, tree } = d
  const at = anchor?.at
  const name =
    picked.length > 1
      ? picked.length + ' objects'
      : item?.name || building?.name || (building ? 'Building' : tree?.species || (tree ? 'Tree' : 'Site diagram'))
  function go(action: () => void) {
    close()
    try {
      action()
    } catch (error) {
      d.report(errorText(error))
    }
  }
  function row(label: string, action: () => void, icon?: ReactNode) {
    return (
      <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => go(action)}>
        {icon}
        {label}
      </Button>
    )
  }
  const keys: Layer[] = ['sun', 'wind', 'rings', 'grid']
  if (p.site.source !== 'blank') keys.push('buildings', 'trees', 'roads', 'water', 'parks', 'contours')
  return (
    <>
      <span
        ref={ref}
        aria-hidden="true"
        className="pointer-events-none absolute size-px"
        style={{ left: anchor?.screen[0], top: anchor?.screen[1] }}
      />
      <AnchoredPopover
        anchorRef={ref}
        open={!!anchor}
        onClose={close}
        initialFocus
        role="dialog"
        ariaLabel="Diagram actions"
        width={254}
        className="p-1"
      >
        <div className="flex items-center gap-2 pl-2">
          <strong className="min-w-0 flex-1 truncate text-sm">{name}</strong>
          <Button size="icon-sm" variant="ghost" aria-label="Close actions" onClick={close}>
            <X />
          </Button>
        </div>
        {d.drawing ? (
          <>
            {d.canFinish && row('Finish drawing', d.finish)}
            {row('Cancel drawing', () => d.mode('select'))}
          </>
        ) : item ? (
          <>
            {row('Edit object properties', () => d.panelAt('objects'), <Pencil />)}
            {row('Zoom to selection', () => d.viewer.current?.focus(d.ids), <Focus />)}
            {row('Duplicate', d.duplicate, <Copy />)}
            {row('Select layer', () => d.selectGroup(item.group), <Layers />)}
            {row('Isolate layer', () => d.showGroups(item.group))}
            {row('Show all objects', () => d.showGroups())}
            {row(item.note ? 'Remove from notes' : 'Add to notes', () => d.modify({ note: !item.note }))}
            {row('Delete selection', d.remove, <Trash2 />)}
          </>
        ) : building || tree ? (
          <>
            {row(building ? 'Building properties' : 'Tree details', () => d.panelAt('context'), <Pencil />)}
            {row(building ? 'Hide building' : 'Hide tree', () => d.hide(d.selected), <EyeOff />)}
          </>
        ) : at ? (
          <>
            {row('Add pin here', () => d.add([createItem(p, 'pin', d.group.id, nextId(), at)]), <MapPin />)}
            {row(
              'Centre site here',
              () =>
                d.site(
                  siteFor('Custom site', ...geographic(p.site, at), p.site.source === 'blank' ? 'blank' : undefined),
                ),
              <LocateFixed />,
            )}
          </>
        ) : null}
        {p.hiddenOrder.length > 0 && (
          <>
            {row('Unhide last', () => d.unhide(false))}
            {row('Unhide all', () => d.unhide(true))}
          </>
        )}
        {row('Fit site', () => d.viewer.current?.action('fit'), <Focus />)}
        {compact && (
          <div className="grid grid-cols-2">
            {row('Plan view', () => d.viewer.current?.action('top'))}
            {!d.flat && row('Isometric', () => d.viewer.current?.action('iso'))}
            {row('Zoom in', () => d.viewer.current?.action('in'))}
            {row('Zoom out', () => d.viewer.current?.action('out'))}
            {!d.flat && row(d.orbit ? 'Stop orbit' : 'Orbit', () => d.spin(!d.orbit))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-1 border-y py-1">
          {keys.map((key) => (
            <ToggleRow key={key} label={layerNames[key]} active={p.style.show[key]} onClick={() => d.toggle(key)} />
          ))}
          <ToggleRow label="Shadows" active={p.style.groundShadows || p.style.faceShadows} onClick={d.shadows} />
          <ToggleRow label="Notes" active={p.style.hud} onClick={() => d.style({ hud: !p.style.hud })} />
        </div>
        {row('Sun & shadow', () => d.panelAt('sun'))}
        {row('Edit context', () => d.panelAt('context'))}
        {row('Change style', () => d.dialog('styles'))}
        {d.available && row('A3 shadow study', () => d.dialog('board'))}
        {row('Find tools', () => d.dialog('find'))}
      </AnchoredPopover>
    </>
  )
}
