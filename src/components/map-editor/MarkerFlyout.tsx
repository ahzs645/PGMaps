import { useState, useEffect } from 'react'
import { Plus, MapPin } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { MarkerTypes } from './catalog'
import { type MarkerStyle, assetURL } from './document'
import { EditorMarkerView, markerGroup } from './editor-core'
import { DEFAULT_MARKER_ICONS, IconifyIcon, searchIconify } from './iconify'
import type { MapEditorController } from './use-map-editor'
import { Action, Color, Photo, Slider, Text } from './fields'
import { Details, Styles } from './Items'

export function MarkerFlyout({ editor: ed }: { editor: MapEditorController }) {
  const placed = ed.selected && 'lngLat' in ed.selected ? ed.selected : null
  const v = placed ?? ed.marker
  const [query, search] = useState('')
  const [icons, setIcons] = useState(DEFAULT_MARKER_ICONS)
  const group = markerGroup(v.type)
  const update = (patch: Partial<MarkerStyle>) => {
    if (placed) ed.update(placed, { ...patch, styleId: undefined }, true)
    ed.setMarker((m) => ({ ...m, ...patch }))
  }
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      searchIconify(query).then((values) => {
        if (live) setIcons(values)
      })
    }, 280)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query])
  const choices: readonly (readonly [MarkerStyle['type'], string])[] =
    group === 'Icon' ? [...MarkerTypes.Icon, ['badge', 'Badge']] : MarkerTypes[group]
  const image = assetURL(ed.doc.studio, v.imageUrl)
  return (
    <div className="lab-stack">
      <div className="lab-row">
        <Action primary onClick={() => ed.begin('markers')}>
          <MapPin />
          Place on map
        </Action>
        <Action onClick={() => ed.place()}>
          <Plus />
          At center
        </Action>
        {placed && <Action onClick={() => ed.navigate('markers')}>New marker</Action>}
      </div>
      {placed ? (
        <p className="lab-hint">
          Editing {ed.selection.length} · {placed.lngLat[1].toFixed(5)}, {placed.lngLat[0].toFixed(5)} · Drag to move
        </p>
      ) : (
        <p className="lab-hint">
          {ed.drawing ? 'Click the map to place your marker.' : 'Choose a symbol, then place it on the map.'}
        </p>
      )}
      <SegmentedControl
        label="Marker family"
        value={group}
        options={(['Icon', 'Point', 'Photo'] as const).map((g) => ({ value: g, label: g }))}
        onChange={(g) => update({ type: MarkerTypes[g][0][0], imageUrl: g === 'Photo' ? v.imageUrl : '' })}
      />
      <div className="lab-grid">
        {choices.map(([type, label]) => (
          <button key={type} aria-label={label} aria-pressed={type === v.type} onClick={() => update({ type })}>
            <EditorMarkerView small style={{ ...v, type, imageUrl: image }} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <SegmentedControl
        size="sm"
        label="Marker finish"
        value={v.finish}
        options={(['Flat', 'Sticker', 'Stamp'] as const).map((value) => ({ value, label: value }))}
        onChange={(finish) => update({ finish })}
      />
      <Slider label="Marker size" unit=" px" value={v.size} set={(size) => update({ size })} min={32} max={120} />
      <Color
        label={group === 'Point' ? 'Symbol color' : 'Fill color'}
        value={v.color1}
        set={(color1) => update({ color1 })}
      />
      <Color
        label={group === 'Point' ? 'Point edge' : 'Icon color'}
        value={v.color2}
        set={(color2) => update({ color2 })}
      />
      {v.finish !== 'Flat' && <Color label="Border color" value={v.border} set={(border) => update({ border })} />}
      <Color label="Label color" value={v.labelColor} set={(labelColor) => update({ labelColor })} />
      {group === 'Icon' && (
        <>
          <Text label="Search icons" value={query} set={search} />
          <div className="grid max-h-40 grid-cols-7 gap-1 overflow-auto">
            {icons.map((icon) => (
              <button
                type="button"
                className="grid h-8 place-items-center rounded hover:bg-muted aria-pressed:bg-secondary"
                key={icon}
                title={icon}
                aria-label={icon}
                aria-pressed={icon === v.iconDescription}
                onClick={() => update({ iconDescription: icon, imageUrl: '' })}
              >
                <IconifyIcon name={icon} className="size-5" />
              </button>
            ))}
          </div>
          {!icons.length && <p className="lab-hint">No icons found. Check the connection or clear the search.</p>}
        </>
      )}
      {group === 'Photo' && (
        <>
          <Photo ed={ed} value={v.imageUrl} set={(imageUrl) => update({ imageUrl })} />
          <Slider label="Crop zoom" min={1} max={5} step={0.1} value={v.zoom} set={(zoom) => update({ zoom })} />
          <Slider label="Horizontal position" value={v.x} set={(x) => update({ x })} />
          <Slider label="Vertical position" value={v.y} set={(y) => update({ y })} />
        </>
      )}
      {placed && <Details ed={ed} item={placed} />}
      <Styles ed={ed} k="markers" />
      <Action
        onClick={() =>
          ed.studio((s) => ({
            ...s,
            markers: s.markers.map((m) => ({
              ...m,
              color1: ed.doc.theme.primaryColor,
              color2: ed.doc.theme.backgroundColor,
            })),
          }))
        }
      >
        Recolor markers to theme
      </Action>
    </div>
  )
}
