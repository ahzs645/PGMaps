import { useState } from 'react'
import { Action, Choose, Slider, Text, Toggle } from './fields'
import { places } from './services'
import { Shortcuts } from './Story'
import type { MapEditorController } from './use-map-editor'
import { newMarker } from './document'
import { Index } from './Items'

export function Search({ ed }: { ed: MapEditorController }) {
  const [q, set] = useState('')
  const [results, show] = useState<Awaited<ReturnType<typeof places>>>([])
  const [busy, wait] = useState(false)
  const [msg, info] = useState('')
  return (
    <div className="lab-stack">
      <form
        className="lab-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!q.trim()) return
          wait(true)
          info('')
          try {
            const list = await places(q, ed.doc.settings.focus)
            show(list)
            if (!list.length) info('No matches. Try another place.')
          } catch {
            info('Place search is unavailable. Try again or use the map.')
          } finally {
            wait(false)
          }
        }}
      >
        <Text label="Search for places" value={q} set={set} />
        <button disabled={busy || !q.trim()} className="lab-chip" type="submit">
          {busy ? 'Searching…' : 'Find places'}
        </button>
      </form>
      <div className="lab-hint">{msg || 'Place search by Photon · OpenStreetMap'}</div>
      {results.map((v, i) => (
        <div className="lab-item" key={i}>
          <button className="flex-1 text-left" onClick={() => ed.mapRef.current?.flyTo({ center: v.lngLat, zoom: 14 })}>
            {v.label}
            <small className="block">{v.lngLat.join(', ')}</small>
          </button>
          {!ed.preview && (
            <Action
              onClick={() => {
                const m = newMarker(v.lngLat, { ...ed.marker, label: v.label })
                ed.studio((s) => ({ ...s, markers: [...s.markers, m] }))
                ed.mapRef.current?.easeTo({ center: v.lngLat, zoom: 14 })
              }}
            >
              Add
            </Action>
          )}
        </div>
      ))}
      <Action
        onClick={() =>
          navigator.geolocation?.getCurrentPosition(
            (p) => {
              const center: [number, number] = [p.coords.longitude, p.coords.latitude]
              ed.mapRef.current?.flyTo({ center, zoom: 15 })
              info('Your location · ' + center.reverse().join(', '))
            },
            () => info('Location unavailable. Check browser permissions.'),
          )
        }
      >
        My location
      </Action>
      <Index ed={ed} />
    </div>
  )
}
export function Settings({ ed }: { ed: MapEditorController }) {
  const v = ed.doc.settings
  const [osm, set] = useState(() => {
    try {
      return localStorage.getItem('design.osm') === 'yes'
    } catch {
      return false
    }
  })
  return (
    <div className="lab-stack">
      <Toggle label="Auto-save in browser" value={ed.autosave} set={ed.setAutosave} />
      <Toggle label="Globe projection" value={v.globe} set={(globe) => ed.settings({ globe })} />
      {(['showStory', 'showTitleChip', 'showAreas', 'showMarkers', 'showPath'] as const).map((k, i) => (
        <Toggle
          key={k}
          label={['Story panel', 'Title chip', 'Areas', 'Markers', 'Paths'][i]}
          value={v[k]}
          set={(next) => ed.settings({ [k]: next })}
        />
      ))}
      {(['showWater', 'showLandcover', 'showLabels', 'showCountryBoundaries', 'showOtherBoundaries'] as const).map(
        (k, i) => (
          <Toggle
            key={k}
            label={['Water', 'Landcover', 'Labels', 'Country boundaries', 'Other boundaries'][i]}
            value={ed.doc.theme[k]}
            set={(next) => ed.theme({ [k]: next })}
          />
        ),
      )}
      <details className="lab-group">
        <summary>Sample marker</summary>
        <div className="lab-stack">
          <Toggle
            label="Show sample at city center"
            value={v.showSample}
            set={(showSample) => ed.settings({ showSample })}
          />
          <Choose
            label="Preview style"
            options={['Filled pin', 'Lifted pin', 'Badge']}
            value={
              ed.doc.theme.markerShape === 'circle_fill'
                ? 'Filled pin'
                : ed.doc.theme.markerShape === 'pin'
                  ? 'Lifted pin'
                  : 'Badge'
            }
            set={(name) =>
              ed.theme({ markerShape: name === 'Filled pin' ? 'circle_fill' : name === 'Lifted pin' ? 'pin' : 'badge' })
            }
          />
          <Slider
            label="Sample size"
            min={28}
            max={120}
            value={ed.doc.theme.markerSize}
            set={(markerSize) => ed.theme({ markerSize })}
          />
        </div>
      </details>
      <h3>Focus area</h3>
      <p className="lab-hint">
        Set opposite corners to constrain navigation and search. Drag the corner handles to adjust the bounds.
      </p>
      <div className="lab-row">
        <Action onClick={() => ed.begin('focus')}>Set focus area</Action>
        {v.focus && <Action onClick={() => ed.settings({ focus: undefined })}>Clear bounds</Action>}
      </div>
      <Toggle label="Show mask" value={v.mask} set={(mask) => ed.settings({ mask })} />
      <Toggle label="Show handles" value={v.handles} set={(handles) => ed.settings({ handles })} />
      <Shortcuts />
      <Toggle
        label="Show OpenStreetMap contribution link"
        value={osm}
        set={(v) => {
          set(v)
          try {
            localStorage.setItem('design.osm', v ? 'yes' : 'no')
          } catch {
            ed.notify('Could not store the preference.')
          }
        }}
      />
      {osm && (
        <a
          className="text-primary underline"
          href={'https://www.openstreetmap.org/edit#map=17/' + ed.current[1] + '/' + ed.current[0]}
          target="_blank"
          rel="noreferrer"
        >
          Edit this area on OpenStreetMap
        </a>
      )}
      <Action onClick={() => ed.remove(ed.items.map((m) => m.id))}>Clear all map elements</Action>
    </div>
  )
}
