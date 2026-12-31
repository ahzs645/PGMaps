import { useState } from 'react'
import { FormField } from '@/components/ui/form-field'
import { Action, Choose, Text, Toggle } from './fields'
import { parseDesign, sample } from './document'
import { recentDesigns } from './storage'
import type { MapEditorController } from './use-map-editor'
import { defaults, readData, appendItems, tableItems, textArticle, fromGeoJSON, type Options } from './import'

type Load = Awaited<ReturnType<typeof readData>>
export function Files({ ed }: { ed: MapEditorController }) {
  const [busy, wait] = useState(false)
  const [input, set] = useState<Load>()
  const [n, index] = useState(0)
  const [opt, change] = useState<Options>(defaults({ name: '', rows: [] }))
  const [paste, write] = useState('')
  const [focus, only] = useState(false)
  const [list, show] = useState<Awaited<ReturnType<typeof recentDesigns>>>([])
  const [grid, layout] = useState(true)
  const s = ed.doc.studio
  const sheet = input?.sheets?.[n]
  function fail() {
    ed.notify('This file could not be imported. Check its data, format and size. Your design is unchanged.')
  }
  async function read(file: File) {
    wait(true)
    set(undefined)
    try {
      const data = await readData(file)
      if (data.doc) {
        ed.open(parseDesign(data.doc))
        return
      }
      if (data.text !== undefined) {
        if (!data.text.trim()) {
          ed.notify('No readable text was found.')
          return
        }
        if (data.text.length > 500000) {
          ed.notify('Use at most 500,000 characters per article.')
          return
        }
        const article = textArticle(data.text)
        ed.studio((v) => ({ ...v, articles: [...v.articles, article] }))
        ed.navigate('story')
        ed.go(s.articles.length, false)
        ed.meta({ template: 'story' })
        return
      }
      set(data)
      index(0)
      change(defaults(data.sheets?.[0] ?? { name: '', rows: [] }))
    } catch {
      fail()
    } finally {
      wait(false)
    }
  }
  async function add() {
    wait(true)
    try {
      const opts = { ...opt, box: focus ? ed.doc.settings.focus : undefined }
      const items = sheet ? await tableItems(sheet, opts) : input?.geo ? fromGeoJSON(input.geo, opts) : []
      if (!items.length || items.length + ed.items.length > 9500) {
        ed.notify('No valid coordinates found, or the design would exceed 9,500 map elements.')
        return
      }
      const doc = parseDesign({ ...ed.doc, studio: appendItems(s, items, opt.match) })
      ed.open(doc)
      const points = items.flatMap((i) => ('lngLat' in i ? [i.lngLat] : i.points))
      const { extent } = await import('./geometry')
      ed.mapRef.current?.fitBounds(extent(points), { maxZoom: 15, padding: 38 })
      ed.notify(
        'Added ' +
          items.length +
          ' map elements.' +
          (sheet ? ' Skipped ' + (sheet.rows.length - items.length) + ' rows.' : ''),
      )
    } catch {
      fail()
    } finally {
      wait(false)
    }
  }
  const used = JSON.stringify([s.markers, s.styles, s.articles, ed.doc.settings])
  return (
    <div className="lab-stack">
      <h3>Save a copy</h3>
      <div className="lab-row">
        <Action primary onClick={ed.download}>
          Download map JSON
        </Action>
        <Action onClick={ed.save}>Save locally</Action>
      </div>
      <p className="lab-hint">
        JSON includes articles, styles and uploaded images. Save finished drawings before leaving. Ctrl or ⌘ + S
        downloads a copy.
      </p>
      <Toggle label="Auto-save in browser" value={ed.autosave} set={ed.setAutosave} />
      <div className="lab-row">
        <Action
          onClick={async () => {
            try {
              const rows = await recentDesigns()
              show(rows)
              if (!rows.length) ed.notify('No local saves yet.')
            } catch {
              ed.notify('Local storage unavailable.')
            }
          }}
        >
          Recent designs
        </Action>
        <Action onClick={() => ed.open(sample())}>Open example</Action>
        <Action
          onClick={() =>
            ed.open(
              parseDesign({
                version: 2,
                meta: { title: 'Untitled map', subtitle: '', template: 'classic' },
                studio: { markers: [], paths: [] },
              }),
            )
          }
        >
          Blank map
        </Action>
      </div>
      {list.map((row) => (
        <button
          key={row.key}
          className="lab-item text-left"
          onClick={() => {
            try {
              ed.open(parseDesign(row.doc))
            } catch {
              fail()
            }
          }}
        >
          {row.doc.meta.title} · {new Date(row.updated).toLocaleString()}
        </button>
      ))}
      <h3>Open or import</h3>
      <FormField label="Open design or data file">
        <input
          type="file"
          className="w-full text-xs"
          disabled={busy}
          accept=".json,.geojson,.csv,.tsv,.xlsx,.kml,.kmz,.gpx,.md,.txt,.pdf"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void read(f)
          }}
        />
      </FormField>
      <p className="lab-hint">
        Open PGMaps JSON, or add GeoJSON, KML, KMZ, GPX, CSV, TSV, XLSX, PDF text, TXT or Markdown. One data file up to
        10 MB.
      </p>
      <Text label="Paste data or writing" value={paste} set={write} multi max={500000} />
      <Action
        disabled={busy || !paste}
        onClick={() =>
          read(new File([paste], paste.includes('\t') || /^.*,(lon|lat|x|y)/im.test(paste) ? 'paste.csv' : 'paste.md'))
        }
      >
        Read pasted content
      </Action>
      {busy && <p role="status">Reading data…</p>}
      {input && (
        <>
          {sheet && (
            <>
              <Choose
                label="Sheet"
                value={sheet.name}
                options={input.sheets!.map((s) => s.name)}
                set={(name) => {
                  const i = input.sheets!.findIndex((v) => v.name === name)
                  index(i)
                  change(defaults(input.sheets![i]))
                }}
              />
              {(['label', 'note', 'lat', 'lng', 'address'] as const).map((k, i) => (
                <Choose
                  key={k}
                  label={['Label field', 'Article field', 'Latitude', 'Longitude', 'Address or name'][i]}
                  options={Object.keys(sheet.rows[0] ?? {})}
                  value={opt[k]}
                  empty="None"
                  set={(value) => change({ ...opt, [k]: value })}
                />
              ))}
              {(!opt.lat || !opt.lng) && (
                <p className="lab-hint">
                  Adding without coordinates sends the chosen addresses to Photon for geocoding. Up to 25 rows.
                </p>
              )}
            </>
          )}
          {ed.doc.settings.focus && <Toggle label="Only inside focus area" value={focus} set={only} />}
          <Toggle label="Match saved styles" value={opt.match} set={(match) => change({ ...opt, match })} />
          <Action primary disabled={busy} onClick={add}>
            Add elements
          </Action>
        </>
      )}
      <h3>Asset library · {s.assets.length}</h3>
      <Toggle value={grid} set={layout} label="Grid view" />
      <div className={grid ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
        {s.assets.map((a) => {
          const inUse = used.includes('asset:' + a.id)
          return (
            <div key={a.id} className="min-w-0 rounded border p-2">
              <img className="h-16 w-full object-cover" src={a.url} alt={a.name} />
              <p className="truncate text-xs">{a.name}</p>
              {inUse ? (
                'In use'
              ) : (
                <Action
                  onClick={() => {
                    ed.studio((v) => ({ ...v, assets: v.assets.filter((i) => i.id !== a.id) }))
                    if (ed.marker.imageUrl === 'asset:' + a.id) ed.setMarker({ ...ed.marker, imageUrl: '' })
                  }}
                >
                  Delete unused
                </Action>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
