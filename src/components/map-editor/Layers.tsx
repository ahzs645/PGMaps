import { useState } from 'react'
import { LayerGroups, Brushes } from './catalog'
import { classify } from './basemap'
import { texture } from './document'
import type { MapEditorController } from './use-map-editor'
import { Action, Choose, Color, Slider, Surface, Toggle } from './fields'
import { ArticleStyle } from './Story'

export function Layers({ ed }: { ed: MapEditorController }) {
  const t = ed.doc.theme
  const [mode, setMode] = useState('All')
  const [key, select] = useState('Natural.Water')
  const [active, set] = useState<string[]>([])
  const v = t.layers[key] ?? {}
  const patch = (p: typeof v) => ed.theme({ layers: { ...t.layers, [key]: { ...v, ...p } } })
  const names = Object.entries(LayerGroups).flatMap(([g, names]) => names.map((name) => g + '.' + name))
  function refresh() {
    const map = ed.mapRef.current
    if (!map) return
    const groups = new Set(map.queryRenderedFeatures().map((f) => classify(f.layer)))
    set([...groups])
  }
  return (
    <div className="lab-stack">
      <Choose
        label="Layer browser"
        value={mode}
        options={['Essential', 'Active in view', 'All']}
        set={(v) => {
          setMode(v)
          if (v === 'Active in view') refresh()
        }}
      />
      <div className="lab-row">
        <Action onClick={() => ed.begin('inspect')}>Inspect map</Action>
        {mode === 'Active in view' && <Action onClick={refresh}>Refresh view</Action>}
      </div>
      {ed.drawing === 'inspect' && <p className="lab-hint">Select a location to list visible layers.</p>}
      {ed.inspected.length > 0 && (
        <div className="lab-row">
          {ed.inspected.map((l) => (
            <button
              key={l}
              className="lab-chip"
              onClick={() => {
                const layer = ed.mapRef.current?.getStyle().layers.find((a) => a.id === l)
                if (layer) select(classify(layer))
              }}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      <div className="lab-layer-list">
        {Object.keys(LayerGroups).map((g) => {
          const rows = names.filter(
            (k) =>
              k.startsWith(g + '.') &&
              (mode === 'All' ||
                (mode === 'Active in view'
                  ? active.includes(k)
                  : /Water|Grass|Building|Primary|Country|City|Land$|Path|Secondary|Terrain/.test(k))),
          )
          return rows.length ? (
            <div key={g}>
              <strong>{g}</strong>
              <div className="lab-row">
                {rows.map((k) => (
                  <button className="lab-chip" key={k} aria-pressed={k === key} onClick={() => select(k)}>
                    {k.split('.')[1]}
                  </button>
                ))}
              </div>
            </div>
          ) : null
        })}
      </div>
      <h3>{key.replace('.', ' · ')}</h3>
      <Toggle label="Visible" value={v.visible ?? true} set={(visible) => patch({ visible })} />
      <Color label="Layer color" value={v.color ?? t.primaryColor} set={(color) => patch({ color })} />
      <Color label="Outline or halo" value={v.outline ?? t.labelHaloColor} set={(outline) => patch({ outline })} />
      {/Road\.|Boundary\./.test(key) ? (
        <>
          <Slider label="Line width" max={24} value={v.width ?? 2} set={(width) => patch({ width })} />
          <Choose label="Line brush" value={v.brush ?? 'Clean'} options={Brushes} set={(brush) => patch({ brush })} />
        </>
      ) : /Natural\.|Land use\./.test(key) ? (
        <Surface
          value={v.surface ?? texture.parse({})}
          set={(p) => patch({ surface: texture.parse({ ...v.surface, ...p }) })}
        />
      ) : null}
      <Action
        onClick={() => {
          const next = { ...t.layers }
          delete next[key]
          ed.theme({ layers: next })
        }}
      >
        Reset layer
      </Action>
      <p className="lab-hint">
        Classes depend on the source tiles and zoom. Use Inspect map to find available features.
      </p>
      <Choose
        label="Label language"
        value={t.language}
        options={['Native + English', 'Native only', 'English only']}
        set={(language) => ed.theme({ language })}
      />
      <details className="lab-group">
        <summary>Terrain & lighting</summary>
        <div className="lab-stack">
          <Slider label="Relief height" max={4} step={0.1} value={t.relief} set={(relief) => ed.theme({ relief })} />
          <Slider label="Hillshade" value={t.hillshade} set={(hillshade) => ed.theme({ hillshade })} />
          <Slider label="Light direction" max={359} value={t.direction} set={(direction) => ed.theme({ direction })} />
          <Choose
            label="Light anchor"
            options={['map', 'viewport']}
            value={t.anchor}
            set={(anchor) => ed.theme({ anchor })}
          />
          <Color label="Highlight" value={t.highlight} set={(highlight) => ed.theme({ highlight })} />
          <Color label="Shadow" value={t.shadow} set={(shadow) => ed.theme({ shadow })} />
          <Action onClick={() => ed.mapRef.current?.easeTo({ pitch: 52 })}>Tilt map</Action>
        </div>
      </details>
      <details className="lab-group">
        <summary>Article style</summary>
        <ArticleStyle ed={ed} />
      </details>
    </div>
  )
}
