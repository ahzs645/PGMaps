import { useRef, useState } from 'react'
import { Download, FilePlus2, FolderOpen } from 'lucide-react'
import { PlaybackControls } from '@pgmaps/geo-toolkit/ui/playback-controls'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { SidebarSection, InlineAlert } from '@/components/ui/map-panels'
import { downloadBlob } from '@/lib/download'
import { parseTour } from '@/lib/mapRecording/tourTimeline'
import { archiveBytes } from '@/lib/earth/archive'
import { newDocument, addLayer, addModel } from '@/lib/earth/edit'
import { appendTour } from '@/lib/earth/time'
import { type Mission } from './model'
import { Places, PlaceDetails } from './EarthPlaces'
import { errorText, focusEarth, type Earth } from './useEarth'

type Props = {
  earth: Earth
  mission: Mission
  files: (files: File[]) => Promise<void>
  copy: (name: string, data: GeoJSON.FeatureCollection) => void
}

function EarthTime({ earth }: { earth: Earth }) {
  const [playing, setPlaying] = useState(false)
  const { at, setAt } = earth
  const times = earth.book!.times
  if (!times.length) return null
  return (
    <div className="my-2 space-y-1">
      <label className="mm-check">
        <input
          type="checkbox"
          checked={at !== undefined}
          onChange={(e) => {
            setPlaying(false)
            setAt(e.target.checked ? times[0] : undefined)
          }}
        />
        Filter by KML time
      </label>
      {at !== undefined && (
        <PlaybackControls
          frame={Math.max(0, times.indexOf(at))}
          frameCount={times.length}
          playing={playing}
          intervalMs={1100}
          onPlayingChange={setPlaying}
          onFrameChange={(i) => setAt(times[i])}
          frameLabel={new Date(at).toISOString()}
        />
      )}
    </div>
  )
}
function AddContent({ earth, mission }: Pick<Props, 'earth' | 'mission'>) {
  const [layerId, setLayer] = useState('')
  const layer = mission.layers.find((l) => l.id === layerId) ?? mission.layers[0]
  const model = useRef<HTMLInputElement>(null)
  const tour = useRef<HTMLInputElement>(null)
  const height = earth.map?.getContainer().clientHeight || 768
  return (
    <SidebarSection title="Add to document">
      {layer && (
        <>
          <label className="mm-field">
            Mission layer
            <StyledSelect value={layer.id} onValueChange={setLayer}>
              {mission.layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </StyledSelect>
          </label>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              earth.save(undefined, (el) => {
                const warnings = addLayer(el, layer.label, layer.data)
                if (warnings.length) earth.onError(warnings.join(' '))
              })
            }
          >
            Append layer as KML
          </Button>
        </>
      )}
      <div className="mm-button-row">
        <Button size="xs" variant="outline" disabled={!earth.map} onClick={() => model.current?.click()}>
          Place model at centre
        </Button>
        <Button size="xs" variant="outline" onClick={() => tour.current?.click()}>
          Import PGMaps tour
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={!mission.bookmarks.length}
          onClick={() =>
            earth.save(undefined, (el) =>
              appendTour(
                el,
                mission.name,
                mission.bookmarks.map(({ camera: c }) => ({
                  pose: { lng: c.center[0], lat: c.center[1], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing },
                  holdMs: 1000,
                  transitionMs: 3000,
                })),
                height,
              ),
            )
          }
        >
          Turn bookmarks into tour
        </Button>
      </div>
      <p className="mm-help">
        Select one DAE, glTF or GLB with its local BIN files and raster textures (16 MiB total). Use COLLADA for Google
        Earth.
      </p>
      <input
        type="file"
        multiple
        ref={model}
        hidden
        aria-label="Choose local 3D model"
        accept=".glb,.gltf,.dae,.bin,.jpg,.jpeg,.png,.gif,.webp"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!files.length || !earth.map) return
          try {
            const models = files.filter((f) => /\.(dae|gltf|glb)$/i.test(f.name))
            if (models.length !== 1) throw Error('Choose one model and its supporting files.')
            if (files.length > 65 || files.reduce((sum, f) => sum + f.size, 0) > 16 * 1024 * 1024)
              throw Error('Choose a model and up to 64 resources within 16 MiB.')
            const file = models[0]
            const resources = new Map<string, Uint8Array>()
            const center = earth.map.getCenter().wrap()
            for (const item of files) {
              if (item === file) continue
              if (resources.has(item.name)) throw Error('Duplicate model resource filename.')
              resources.set(item.name, new Uint8Array(await item.arrayBuffer()))
            }
            const next = addModel(
              earth.book!.archive,
              file.name,
              new Uint8Array(await file.arrayBuffer()),
              [center.lng, center.lat],
              resources,
            )
            earth.update(next)
          } catch (e) {
            earth.onError(errorText(e))
          }
        }}
      />
      <input
        type="file"
        ref={tour}
        hidden
        aria-label="Choose tour JSON"
        accept=".json"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          try {
            if (file.size > 1024 * 1024) throw Error('Choose a tour up to 1 MiB.')
            const input = parseTour(await file.text())
            earth.save(undefined, (el) => appendTour(el, input.name ?? file.name, input.stops, height))
          } catch (e) {
            earth.onError(errorText(e))
          }
        }}
      />
    </SidebarSection>
  )
}

export function EarthPanel({ earth, files, copy, mission }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const { book, session, selected } = earth
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const attachments = book ? [...book.archive.files.keys()].filter((k) => !k.toLowerCase().endsWith('.kml')) : []
  const [count, setCount] = useState(20)
  return (
    <>
      <SidebarSection title="Google Earth">
        <div className="mm-button-row">
          <Button size="sm" onClick={() => picker.current?.click()}>
            <FolderOpen />
            Open KML or KMZ
          </Button>
          <Button size="sm" variant="outline" onClick={() => earth.open(newDocument())}>
            <FilePlus2 />
            New KML
          </Button>
        </div>
        <input
          aria-label="Choose Earth documents"
          type="file"
          hidden
          multiple
          ref={picker}
          accept=".kml,.kmz"
          onChange={(e) => {
            void files(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <p className="mm-help">
          Documents stay in this tab. Download each one to keep edits and attachments. Mission saves and share links
          exclude them.
        </p>
        {session && (
          <>
            <label className="mm-field">
              Active document
              <StyledSelect value={session.key} onValueChange={earth.activate}>
                {earth.sessions.map((s, i) => (
                  <option key={s.key} value={s.key}>
                    {i + 1}. {s.archive.name}
                  </option>
                ))}
              </StyledSelect>
            </label>
            <div className="mm-button-row">
              <Button
                size="xs"
                disabled={saving}
                onClick={async () => {
                  setSaving(true)
                  try {
                    const a = session.archive
                    const type = a.zipped ? 'application/vnd.google-earth.kmz' : 'application/vnd.google-earth.kml+xml'
                    downloadBlob(new Blob([new Uint8Array(await archiveBytes(a))], { type }), a.name)
                  } catch (e) {
                    earth.onError(errorText(e))
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                <Download />
                {saving ? 'Saving…' : session.archive.zipped ? 'Save KMZ' : 'Save KML'}
              </Button>
              {book && (
                <Button size="xs" variant="outline" onClick={() => focusEarth(earth.map, book)}>
                  Fit document
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  if (!session.archive.original && confirm !== session.key) {
                    setConfirm(session.key)
                    return
                  }
                  earth.close()
                  setConfirm('')
                }}
              >
                {confirm === session.key ? 'Discard edits and close' : 'Close'}
              </Button>
            </div>
          </>
        )}
        {earth.error && (
          <InlineAlert tone="error" title="Earth document">
            {earth.error}
          </InlineAlert>
        )}
        {book && (
          <>
            {book.warnings.length > 0 && (
              <details className="my-2 text-xs">
                <summary>{book.warnings.length} document warnings</summary>
                <ul>
                  {book.warnings.map((w) => (
                    <li className="break-words" key={w}>
                      {w}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <EarthTime key={session!.key} earth={earth} />
          </>
        )}
      </SidebarSection>
      {book && (
        <>
          {selected && <PlaceDetails key={session!.key + selected.id} earth={earth} node={selected} copy={copy} />}
          <Places key={session!.key} earth={earth} />
          {attachments.length > 0 && (
            <SidebarSection title={`Attachments · ${attachments.length}`}>
              <div className="max-h-40 overflow-auto">
                {attachments.slice(0, count).map((path) => (
                  <Button
                    className="w-full justify-start"
                    key={path}
                    variant="ghost"
                    size="xs"
                    onClick={() =>
                      downloadBlob(
                        new Blob([new Uint8Array(book.archive.files.get(path)!)], { type: 'application/octet-stream' }),
                        path.split('/').at(-1)!,
                      )
                    }
                  >
                    <Download />
                    <span className="truncate">{path}</span>
                  </Button>
                ))}
                {attachments.length > count && (
                  <Button size="xs" variant="outline" onClick={() => setCount((n) => n + 50)}>
                    Show more files
                  </Button>
                )}
              </div>
            </SidebarSection>
          )}
          <AddContent earth={earth} mission={mission} />
        </>
      )}
    </>
  )
}
