import { useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { PathPreviewSwatch } from './tool-rail'
import { Brushes } from './catalog'
import { type PathStyle, pathTypes, areaTypes, type AreaStyle } from './document'
import { Action, Choose, Color, Slider, Surface } from './fields'
import type { MapEditorController } from './use-map-editor'
import { Styles, Details } from './Items'
import { useRoute } from './services'

export function DrawActions({ ed }: { ed: MapEditorController }) {
  const n = ed.points.length
  const path = ed.drawing === 'paths'
  const poly = ed.area.type.startsWith('polygon')
  return (
    <div className="lab-row">
      <Action onClick={() => ed.setPoints((p) => p.slice(0, -1))} disabled={!n}>
        Undo point
      </Action>
      {(path || (poly && ed.drawing === 'areas')) && (
        <Action primary disabled={n < (path ? 2 : 3)} onClick={() => ed.finish()}>
          {path ? 'Finish path' : ed.area.type === 'polygon-hole' && !ed.outer.length ? 'Start hole' : 'Finish area'}
        </Action>
      )}
      <Action onClick={ed.cancel}>Cancel</Action>
    </div>
  )
}
export function PathFlyout({ editor: ed }: { editor: MapEditorController }) {
  const selected = ed.selected && 'fillColors' in ed.selected ? ed.selected : null
  const [route, set] = useState('Walk')
  const { snap, busy } = useRoute(ed)
  const v = selected ?? ed.path
  const update = (p: Partial<PathStyle>) => {
    if (selected) ed.update(selected, { ...p, styleId: undefined }, true)
    ed.setPath((m) => ({ ...m, ...p }))
  }
  return (
    <div className="lab-stack">
      {ed.drawing ? (
        <DrawActions ed={ed} />
      ) : (
        <Action primary onClick={() => ed.begin('paths')}>
          Add path
        </Action>
      )}
      <p className="lab-hint">
        {selected ? 'Drag a vertex to adjust the path.' : 'Click the map to add at least two points.'}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {(Object.keys(pathTypes) as PathStyle['type'][]).map((type) => {
          const key = type.toLowerCase()
          return (
            <PathPreviewSwatch
              key={type}
              label={pathTypes[type]}
              curved={key.includes('curve')}
              dashed={key.includes('dashed')}
              arrow={key.includes('arrow')}
              color={v.fillColors[0]}
              selected={type === v.type}
              onClick={() => update({ type })}
            />
          )
        })}
      </div>
      <Slider label="Path width" min={1} max={24} value={v.width} set={(width) => update({ width })} />
      {v.fillColors.map((c, i) => (
        <Color
          key={i}
          label={i ? 'Stop ' + (i + 1) : 'Path color'}
          value={c}
          set={(val) => update({ fillColors: v.fillColors.map((x, n) => (n === i ? val : x)) })}
        />
      ))}
      <div className="lab-row">
        <Action
          disabled={v.fillColors.length >= 8}
          onClick={() => update({ fillColors: [...v.fillColors, ed.doc.theme.primaryColor] })}
        >
          Add gradient stop
        </Action>
        {v.fillColors.length > 1 && (
          <Action onClick={() => update({ fillColors: v.fillColors.slice(0, -1) })}>Remove last</Action>
        )}
      </div>
      <SegmentedControl
        label="Line style"
        value={v.line}
        options={(['Flat', 'Cased', 'Glow'] as const).map((value) => ({ value, label: value }))}
        onChange={(line) => update({ line })}
      />
      {v.line === 'Cased' && <Color label="Casing" value={v.casing} set={(casing) => update({ casing })} />}
      <Choose label="Brush" value={v.brush} options={Brushes} set={(brush) => update({ brush })} />
      <Slider
        label="Brush exaggeration"
        min={0.5}
        max={2}
        step={0.1}
        value={v.force}
        set={(force) => update({ force })}
      />
      {selected && (
        <>
          <Choose label="Route mode" options={['Walk', 'Drive']} value={route} set={set} />
          <Action disabled={busy || selected.points.length > 50} onClick={() => snap(selected, route)}>
            {busy ? 'Routing…' : 'Snap to roads'}
          </Action>
          <p className="lab-hint">
            Sends up to 50 waypoints to the public routing service. Undo restores the original.
          </p>
          <Details ed={ed} item={selected} />
        </>
      )}
      <Styles ed={ed} k="paths" />
    </div>
  )
}
const shapes = {
  circle: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20',
  square: 'M3 3H21V21H3Z',
  polygon: 'M1 12 9 2 22 7 19 20 6 22Z',
  ellipse: 'M12 5a11 7 0 1 0 0 14 11 7 0 1 0 0-14',
  rectangle: 'M1 5H23V19H1Z',
  'polygon-hole': 'M1 12 9 2 22 7 19 20 6 22Z M8 11 14 8 16 15 9 16Z',
}
export function Areas({ ed }: { ed: MapEditorController }) {
  const selected = ed.selected && 'holes' in ed.selected ? ed.selected : null
  const v = selected ?? ed.area
  const update = (p: Partial<AreaStyle>) => {
    if (selected) ed.update(selected, { ...p, styleId: undefined }, true)
    ed.setArea((m) => ({ ...m, ...p }))
  }
  return (
    <div className="lab-stack">
      {!selected && (
        <div className="lab-grid">
          {(Object.keys(areaTypes) as AreaStyle['type'][]).map((type) => (
            <button
              aria-label={areaTypes[type]}
              aria-pressed={v.type === type}
              key={type}
              onClick={() => {
                update({ type })
                ed.begin('areas')
              }}
            >
              <svg width="30" height="30" viewBox="0 0 24 24">
                <path
                  fill={v.fill}
                  fillOpacity=".6"
                  stroke={v.stroke}
                  strokeWidth="1.4"
                  fillRule="evenodd"
                  d={shapes[type]}
                />
              </svg>
              {areaTypes[type]}
            </button>
          ))}
        </div>
      )}
      {ed.drawing ? (
        <DrawActions ed={ed} />
      ) : (
        <div className="lab-row">
          <Action
            primary
            onClick={() => {
              if (selected) ed.navigate('areas')
              else ed.begin('areas')
            }}
          >
            {selected ? 'New area' : 'Draw area'}
          </Action>
          <Action onClick={() => ed.begin('building')}>Select building</Action>
        </div>
      )}
      <p className="lab-hint">
        {selected
          ? 'Drag the handles to reshape the area.'
          : ed.drawing === 'building'
            ? 'Select a visible building at street level.'
            : v.type.startsWith('polygon')
              ? ed.outer.length
                ? 'Draw the hole inside the outer ring.'
                : 'Click at least three corners on the map.'
              : v.type === 'circle' || v.type === 'ellipse'
                ? 'Choose the center, then the edge.'
                : 'Choose opposite corners.'}
      </p>
      <Color label="Area fill" value={v.fill} set={(fill) => update({ fill })} />
      <Slider label="Fill opacity" unit="%" value={v.opacity} set={(opacity) => update({ opacity })} />
      <Color label="Area outline" value={v.stroke} set={(stroke) => update({ stroke })} />
      <Slider label="Border width" max={12} value={v.width} set={(width) => update({ width })} />
      {v.type !== 'circle' && v.type !== 'ellipse' && (
        <Slider label="Corner radius" max={1} step={0.05} value={v.radius} set={(radius) => update({ radius })} />
      )}
      <Surface value={v} set={update} />
      {selected && (
        <>
          <Slider
            label="Building height"
            value={selected.height}
            max={Math.max(500, selected.height)}
            unit=" m"
            set={(height) => ed.update(selected, { height })}
          />
          <Details ed={ed} item={selected} />
        </>
      )}
      <Styles ed={ed} k="areas" />
    </div>
  )
}
