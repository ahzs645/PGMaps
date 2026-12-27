import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, File, Folder, Image as ImageIcon, MapPin, ZoomIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import { usePicture } from '@/components/map/EarthLayers'
import { SidebarSection } from '@/components/ui/map-panels'
import { visibleAt, subtree, vectors, type Place } from '@/lib/earth/document'
import { fetchLink, networkUrl } from '@/lib/earth/network'
import { updateModel } from '@/lib/earth/edit'
import { setField } from '@/lib/earth/xml'
import { errorText, focusEarth, type Earth } from './useEarth'
import { MAX_EDITABLE_VERTICES, vertexCount, tooManyVerticesMessage } from './geometryEditing'
import { EarthTour } from './EarthTour'

type Copy = (name: string, data: GeoJSON.FeatureCollection) => void

export function Places({ earth }: { earth: Earth }) {
  const [search, setSearch] = useState('')
  const [folded, setFolded] = useState(new Set<string>())
  const [limit, setLimit] = useState(100)
  const book = earth.book!
  const needle = search.trim().toLowerCase()
  const { groups, more } = useMemo(() => {
    const groups = new Map<string, Place[]>()
    const wanted = new Set<string>()
    let count = 0
    for (const node of book.places) {
      if (
        needle &&
        ![node.name, node.kind, node.description, ...Object.values(node.data)].some((v) =>
          v.toLowerCase().includes(needle),
        )
      )
        continue
      if (!needle && node.parent && (!wanted.has(node.parent) || folded.has(node.parent))) continue
      if (++count > limit) break
      let cursor: Place | undefined = node
      while (cursor && !wanted.has(cursor.id)) {
        wanted.add(cursor.id)
        cursor = book.lookup.get(cursor.parent ?? '')
      }
    }
    for (const node of book.places) {
      if (!wanted.has(node.id)) continue
      const parent = node.parent ?? ''
      if (!groups.has(parent)) groups.set(parent, [])
      groups.get(parent)!.push(node)
    }
    return { groups, more: count > limit }
  }, [needle, folded, limit, book])
  function row(node: Place) {
    const { id, name, kind } = node
    const branch = kind === 'Folder' || kind === 'Document' || kind === 'NetworkLink'
    const Icon = branch ? Folder : kind === 'Placemark' ? MapPin : kind.endsWith('Overlay') ? ImageIcon : File
    const inspect = () => earth.pick(id)
    const open = !!needle || !folded.has(id)
    const icon = <Icon className="size-3.5 shrink-0" aria-hidden />
    return (
      <LayerBranch
        key={id}
        name={name}
        icon={icon}
        open={open}
        muted={!visibleAt(node, earth.at)}
        title={kind + ' · ' + name}
        rowProps={{ 'aria-current': earth.selected?.id === id || undefined }}
        editor={
          branch ? undefined : (
            <button
              className="flex w-full items-center gap-1 truncate"
              title={name}
              aria-label={'Inspect ' + name}
              onClick={inspect}
            >
              {icon}
              <span className="truncate">{name}</span>
            </button>
          )
        }
        toggle={() => {
          inspect()
          const next = new Set(folded)
          if (open) next.add(id)
          else next.delete(id)
          setFolded(next)
        }}
        actions={
          <>
            {branch && (
              <Button size="icon-xs" variant="ghost" aria-label={'Inspect ' + name} onClick={inspect}>
                <ChevronRight />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={'Zoom to ' + name}
              onClick={() => {
                inspect()
                focusEarth(earth.map, book, node)
              }}
            >
              <ZoomIn />
            </Button>
            <LayerEye
              label={name}
              disabled={node.archive !== book.archive}
              visible={node.visible}
              onToggle={() => earth.save(node, (el) => setField(el, 'visibility', node.visible ? '0' : '1'))}
            />
          </>
        }
      >
        {branch && (groups.has(id) || folded.has(id)) && (groups.get(id) ?? []).map(row)}
      </LayerBranch>
    )
  }
  return (
    <SidebarSection title={`Places · ${book.places.length}`}>
      <label className="mm-field">
        Search places
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setLimit(100)
          }}
          placeholder="Name, type or attribute"
        />
      </label>
      <div className="max-h-72 overflow-auto" aria-label="KML places">
        {groups.get('')?.map(row) ?? <p className="mm-help">No matching places</p>}
        {more && (
          <Button size="xs" variant="ghost" onClick={() => setLimit((n) => n + 100)}>
            Show more places
          </Button>
        )}
      </div>
    </SidebarSection>
  )
}

function LinkedDocument({ earth, node }: { earth: Earth; node: Place }) {
  const [busy, setBusy] = useState(false)
  const [auto, setAuto] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const loaded = earth.session?.remote.has(node.id)
  const url = networkUrl(node.href)
  const request = async () => {
    if (controller.current) return
    const current = new AbortController()
    controller.current = current
    setBusy(true)
    try {
      const archive = await fetchLink(node.href, current.signal)
      if (!current.signal.aborted) earth.remote(node.id, archive)
    } catch (e) {
      if (!current.signal.aborted) {
        setAuto(false)
        earth.onError(errorText(e))
      }
    } finally {
      if (controller.current === current) {
        setBusy(false)
        controller.current = null
      }
    }
  }
  const refresh = useRef(request)
  useEffect(() => {
    refresh.current = request
  })
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!auto || !node.active || !node.refresh) return
    const timer = setInterval(() => void refresh.current(), node.refresh * 1000)
    return () => clearInterval(timer)
  }, [auto, node.active, node.refresh])
  return (
    <div className="space-y-2 text-xs">
      <p className="break-all">{node.href}</p>
      {url && node.archive === earth.book!.archive && (
        <>
          <p>Loading contacts {url.host}. Remote content is read only and stays out of your saved file.</p>
          <div className="mm-button-row">
            <Button size="xs" disabled={busy || !node.active} onClick={() => void request()}>
              {busy ? 'Loading…' : loaded ? 'Refresh link' : 'Load HTTPS link'}
            </Button>
            {loaded && (
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setAuto(false)
                  earth.remote(node.id)
                }}
              >
                Unload
              </Button>
            )}
          </div>
          {loaded && node.refresh > 0 && (
            <label className="mm-check">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Refresh every{' '}
              {node.refresh}s while selected
            </label>
          )}
        </>
      )}
    </div>
  )
}

export function PlaceDetails({ earth, node, copy }: { earth: Earth; node: Place; copy: Copy }) {
  const book = earth.book!
  const writable = node.archive === book.archive
  const photo = usePicture(node.archive.files.get(node.photo ?? node.asset ?? ''))
  const entries = subtree(book, node)
  const hasVectors = entries.some((n) => n.parts.length)
  const m = node.model
  const placement: Record<string, number> = m
    ? {
        longitude: m.center[0],
        latitude: m.center[1],
        altitude: m.altitude,
        heading: m.heading,
        tilt: m.tilt,
        roll: m.roll,
        x: m.scale[0],
        y: m.scale[1],
        z: m.scale[2],
      }
    : {}
  return (
    <SidebarSection title={node.kind}>
      {!visibleAt(node, earth.at) && <p className="mm-help">Hidden by visibility, region or time.</p>}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const name = String(data.get('name')),
            description = String(data.get('description'))
          earth.save(node, (el) => {
            if (m)
              updateModel(
                el,
                Object.fromEntries(
                  Object.entries(placement).flatMap(([key, current]) =>
                    Number(data.get(key)) === current ? [] : [[key, Number(data.get(key))]],
                  ),
                ),
              )
            if (name !== node.name) setField(el, 'name', name)
            if (description !== node.description) setField(el, 'description', description)
          })
        }}
      >
        <label className="mm-field">
          Place name
          <input readOnly={!writable} name="name" defaultValue={node.name} />
        </label>
        <label className="mm-field">
          Place description
          <textarea readOnly={!writable} name="description" defaultValue={node.description} rows={2} />
        </label>
        {m && writable && (
          <details className="text-xs">
            <summary>Model placement</summary>
            <div className="grid grid-cols-2 gap-x-2">
              {Object.entries(placement).map(([key, v]) => (
                <label className="mm-field" key={key}>
                  {key.length === 1 ? 'Scale ' + key : key}
                  <input type="number" required name={key} step="any" defaultValue={v} />
                </label>
              ))}
            </div>
            <p className="mm-help">
              Use degrees for angles and metres for altitude. The model keeps its original altitude mode.
            </p>
          </details>
        )}
        {writable && (
          <Button type="submit" size="xs">
            Apply changes
          </Button>
        )}
      </form>
      {photo && <img src={photo} className="max-h-40 max-w-full rounded-md" alt={'Attachment for ' + node.name} />}
      {Object.keys(node.data).length > 0 && (
        <details className="text-xs">
          <summary>Attributes</summary>
          <dl>
            {Object.entries(node.data).map(([k, v]) => (
              <div className="mm-property-row break-all" key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {node.time && (
        <p className="mm-help">
          {[node.from, node.until].map((t) => (Number.isFinite(t) ? new Date(t).toISOString() : 'Open')).join(' – ')}
        </p>
      )}
      {node.kind === 'NetworkLink' && <LinkedDocument earth={earth} node={node} />}
      {node.kind === 'Tour' && <EarthTour node={node} map={earth.map} />}
      {node.model && (
        <p className="mm-help">
          {node.model.href} · {node.model.altitude} m · {node.model.mode} · heading {node.model.heading}°
        </p>
      )}
      <div className="mm-button-row">
        {writable &&
          node.parts.map(({ geometry, altitudeMode }, i) => {
            const count = vertexCount(geometry)
            return count > MAX_EDITABLE_VERTICES ? (
              <p className="mm-help" key={i}>
                {tooManyVerticesMessage(count)}
              </p>
            ) : (
              <Button
                key={i}
                size="xs"
                variant="outline"
                title={altitudeMode}
                onClick={() => earth.setPart(earth.part === i ? undefined : i)}
              >
                {earth.part === i ? 'Finish vertices' : `Edit ${geometry.type} ${i + 1}`}
              </Button>
            )
          })}
        {hasVectors && (
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              try {
                copy(node.name, vectors(entries))
              } catch (e) {
                earth.onError(errorText(e))
              }
            }}
          >
            Copy vectors to mission
          </Button>
        )}
      </div>
    </SidebarSection>
  )
}
