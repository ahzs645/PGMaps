import { useMemo, useState } from 'react'
import { ChevronRight, File, Folder, Image as ImageIcon, MapPin, ZoomIn } from 'lucide-react'
import { StyledSelect } from '@/components/ui/styled-select'
import { Button } from '@/components/ui/button'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import { usePicture } from '@/components/map/EarthLayers'
import { SidebarSection } from '@/components/ui/map-panels'
import { visibleAt, subtree, vectors, pictureBytes, type Place } from '@/lib/earth/document'
import { LinkedDocument } from './LinkedDocument'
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

type Model = Place['models'][number]
function values(m: Model): Record<string, number> {
  return {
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
}

function ModelFields({ model, index, earth }: { model: Model; index: number; earth: Earth }) {
  const [mode, setMode] = useState(model.mode)
  const modes = ['clampToGround', 'relativeToGround', 'absolute']
  return (
    <details className="space-y-2 text-xs">
      <summary>Model placement · {model.href.split('/').at(-1)}</summary>
      <label className="mm-field">
        Altitude mode
        <StyledSelect value={mode} onValueChange={setMode}>
          {!modes.includes(model.mode) && <option value={model.mode}>{model.mode}</option>}
          <option value="clampToGround">On the ground</option>
          <option value="relativeToGround">Above terrain</option>
          <option value="absolute">Absolute elevation</option>
        </StyledSelect>
      </label>
      <input type="hidden" name={index + '-mode'} value={mode} />
      <div className="grid grid-cols-2 gap-x-2">
        {Object.entries(values(model)).map(([key, v]) => (
          <label className="mm-field" key={key}>
            {key.length === 1 ? 'Scale ' + key : key}
            <input type="number" required name={index + '-' + key} step="any" defaultValue={v} />
          </label>
        ))}
      </div>
      <Button
        type="button"
        disabled={!earth.map}
        size="xs"
        variant="outline"
        onClick={(event) => {
          const center = earth.map?.getCenter().wrap()
          const form = event.currentTarget.form
          if (!center || !form) return
          for (const [axis, n] of Object.entries({ longitude: center.lng, latitude: center.lat })) {
            const field = form.elements.namedItem(index + '-' + axis)
            if (field instanceof HTMLInputElement) field.value = String(n)
          }
        }}
      >
        Use map centre
      </Button>
      <p className="mm-help">
        Apply changes to move the model. Use metres for altitude and degrees for angles. Tilt runs from 0 to 180°.
      </p>
    </details>
  )
}

export function PlaceDetails({ earth, node, copy }: { earth: Earth; node: Place; copy: Copy }) {
  const book = earth.book!
  const writable = node.archive === book.archive
  const photo = usePicture(node.photo ? node.archive.files.get(node.photo) : pictureBytes(node))
  const entries = subtree(book, node)
  const hasVectors = entries.some((n) => n.parts.length)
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
            node.models.forEach((model, i) => {
              const fields = Object.entries(values(model)).flatMap(([key, current]) => {
                const next = Number(data.get(i + '-' + key))
                return next === current ? [] : [[key, next]]
              })
              const mode = String(data.get(i + '-mode'))
              if (fields.length || model.mode !== mode)
                updateModel(el, Object.fromEntries(fields), model.mode === mode ? undefined : mode, i)
            })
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
        {writable && node.models.map((model, i) => <ModelFields model={model} index={i} earth={earth} key={i} />)}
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
      {node.kind === 'Tour' && <EarthTour node={node} earth={earth} />}
      {node.models.map((m, i) => (
        <p key={i} className="mm-help">
          {m.href} · {m.altitude} m · {m.mode} · heading {m.heading}°
        </p>
      ))}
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
