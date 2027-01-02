import { useState, useMemo, useEffect } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { Button } from '@/components/ui/button'
import { FileDropField } from '@/components/ui/file-drop-field'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection, CollapsibleSection, SearchInput } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { useRead } from '@/lib/state/web/hooks'
import { all, type Atlas, type Note, type Filters, type Point, type RecordRow } from './model'
import { Lookup } from './Lookup'
import { defaults, editions, inks, layerData, layerNames, type Kind, type Pack, type Shape } from './layerModel'
import { restoreGeometry, saveGeometry, unpack } from './local'
import { readLocalAtom, supplementsAtom } from './state/web'
import { SheetLinks } from './Guide'

export function useLayers(atlas: Atlas, f: Filters, labels: RecordRow[], notes: Note[]) {
  const { data, loading, error, retry } = useRead(supplementsAtom)
  const extra = data ?? undefined
  const [visible, setVisible] = useState(defaults)
  const [pack, setPack] = useState<Pack>()
  const [busy, setBusy] = useState(true)
  const [problem, setProblem] = useState('')
  const [edition, setEdition] = useState(2)
  const [picked, pick] = useState('')
  useEffect(() => {
    let alive = true
    async function restore() {
      try {
        const bytes = await restoreGeometry()
        if (bytes && alive) {
          const restored = await unpack(bytes, atlas)
          if (alive) setPack(restored)
        }
      } catch {
        if (alive) setProblem('Could not restore local geometry. Open the pack again.')
      } finally {
        if (alive) setBusy(false)
      }
    }
    void restore()
    return () => {
      alive = false
    }
  }, [atlas])
  const layers = useMemo(
    () => layerData(atlas, extra, pack, f, labels, notes, edition),
    [atlas, extra, pack, f, labels, notes, edition],
  )
  const filtered = useMemo(() => [...layers.zone, ...layers.road], [layers])
  return {
    visible,
    setVisible,
    pack,
    setPack,
    extra,
    loading,
    error,
    retry,
    layers,
    busy,
    setBusy,
    problem,
    setProblem,
    edition,
    setEdition,
    filtered,
    pick,
    picked,
  }
}
export type LayerState = ReturnType<typeof useLayers>
const ids = Object.keys(layerNames) as Kind[]

async function exportPack(features: Shape[], kml: boolean) {
  const pack: Pack = { type: 'FeatureCollection', version: 1, features }
  if (!kml) return downloadText(JSON.stringify(pack), 'radio-planning.geojson', 'application/geo+json')
  const [{ layersFromGeoJson }, { writeKml }] = await Promise.all([import('@/lib/gis/layers'), import('@/lib/gis/kml')])
  const name = 'Planning candidates · Follow posted signs'
  const { layers } = layersFromGeoJson(
    {
      ...pack,
      features: features.map((g) => ({
        ...g,
        properties: {
          ...g.properties,
          labels: g.properties.labels.join(', '),
          name: g.properties.channel + ' · ' + g.properties.status,
        },
      })),
    },
    { name },
  )
  downloadText(writeKml(layers, { name }).kml, 'radio-planning.kml', 'application/vnd.google-earth.kml+xml')
}

type Props = {
  atlas: Atlas
  state: LayerState
  f: Filters
  change: (f: Filters) => void
  zoom: (p: Point) => void
  choose: (r: RecordRow) => void
  edit: () => void
}
export function LayersPanel({ atlas, state, f, change, zoom, choose, edit }: Props) {
  const {
    extra,
    layers,
    filtered,
    visible,
    setVisible,
    pack,
    setPack,
    busy,
    setBusy,
    problem,
    setProblem,
    edition,
    setEdition,
    picked,
    pick,
  } = state
  const read = useAtomSet(readLocalAtom, { mode: 'promise' })
  const selected = filtered.find((g) => g.properties.id === picked)?.properties
  const marker = layers.km.find((m) => m.id === picked)
  const historical = layers.history.find((r) => r.id === picked)
  const totals = extra?.coverage.filter(
    (c) =>
      (!f.district || atlas.sheets.get(c.sheet)?.districts.includes(f.district)) &&
      (!f.sheet || String(c.sheet) === f.sheet),
  )
  const checked = filtered.filter((g) => visible[g.properties.kind])
  const fail = (err: unknown) =>
    setProblem(err instanceof Error ? err.message.slice(0, 200) : 'Could not open the file.')
  const [search, setSearch] = useState('')
  const signRows = extra?.references.signs.filter((r) =>
    (r.road + ' ' + r.panel + ' ' + r.id).toLowerCase().includes(search.toLowerCase()),
  )
  const ranges = atlas.entries.filter(
    (r) =>
      r.kind === 'Road' &&
      /km/i.test(r.name) &&
      (!f.district || r.district === f.district) &&
      (!f.sheet || String(r.sheet?.id) === f.sheet) &&
      (!f.channel || r.channel === f.channel),
  )
  return (
    <>
      {selected && (
        <SidebarSection title={selected.channel + ' · ' + selected.status} className="space-y-2 bg-muted/40">
          <p>
            {atlas.sheets.get(selected.sheet)?.name} · {selected.date} · {atlas.channels.get(selected.channel)?.mhz} MHz
          </p>
          <p>
            {selected.method} ·{' '}
            {selected.kind === 'zone' ? 'Approximate boundary' : 'Traced line, no surveyed chainage'}
          </p>
          {selected.labels.map((id) => {
            const r = atlas.records.get(id)!
            return (
              <div key={id}>
                <TextButton onClick={() => choose(r)}>
                  {r.name} · {id}
                  {r.alternate ? ' / ' + r.alternate : ''}
                </TextButton>
              </div>
            )
          })}
          <SheetLinks sheet={atlas.sheets.get(selected.sheet)!} />
          <TextButton onClick={() => pick('')}>Close details</TextButton>
        </SidebarSection>
      )}
      {marker && (
        <SidebarSection title={marker.name}>
          <p>
            {marker.subtitle} · {marker.point.join(', ')}
          </p>
          <p>No inferred road channel.</p>
        </SidebarSection>
      )}
      {historical && (
        <SidebarSection title={historical.name}>
          <p>
            {historical.date} · {atlas.records.get(historical.id)?.channel} → District copy · {historical.alternate}
          </p>
          <SheetLinks sheet={historical.sheet!} />
        </SidebarSection>
      )}
      <SidebarSection title="Map layers" subtitle="Toggle each layer separately" className="space-y-1">
        {ids.map((id) => (
          <label key={id} className="flex cursor-pointer items-center gap-2 py-1.5">
            <input
              type="checkbox"
              checked={visible[id]}
              onChange={() => {
                pick('')
                setVisible({ ...visible, [id]: !visible[id] })
              }}
            />
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: inks[id] }} />
            <span className="flex-1">{layerNames[id]}</span>
            <span className="tabular-nums text-muted-foreground">
              {!pack && (id === 'road' || id === 'zone') ? 'Import' : layers[id].length.toLocaleString('en-CA')}
            </span>
          </label>
        ))}
        <p className="text-muted-foreground">
          Signs and field pins use your local observations. Kilometre posts are an independent Kootenay Lake overlay.
        </p>
        {visible.km && extra && (
          <div className="space-y-1">
            <TextButton onClick={() => zoom(layers.km[0].point)}>Zoom to Kootenay Lake</TextButton>
            <p>
              <ExternalLink href={extra.markers.source}>quimby5 · GPX</ExternalLink> ·{' '}
              <ExternalLink href={extra.markers.licence}>{extra.markers.credit} · ODbL</ExternalLink>
            </p>
          </div>
        )}
        {(visible.field || visible.sign) && <TextButton onClick={edit}>Record a sign or observation</TextButton>}
        {visible.history && (
          <div className="space-y-2 rounded-md bg-muted/50 p-2">
            <strong>Edition comparison · {editions[edition]}</strong>
            <input
              aria-label="Comparison year"
              className="w-full"
              type="range"
              min="0"
              max="2"
              value={edition}
              onChange={(e) => setEdition(+e.target.value)}
            />
            <p>
              Compare April and November 2015 in Vanderhoof and 2015–16 on the coast. Dates refer to documents.
              Effective dates are unknown.
            </p>
            {layers.history.map((r) => (
              <div key={r.id}>
                <TextButton
                  onClick={() => {
                    pick(r.id)
                    zoom(r.point!)
                  }}
                >
                  {r.name} · {r.channel}
                </TextButton>
              </div>
            ))}
          </div>
        )}
      </SidebarSection>
      <SidebarSection title="Planning geometry" className="space-y-2">
        <SelectField
          label="Planning sheet"
          value={f.sheet}
          onChange={(e) => change({ ...all, sheet: e.target.value, channel: f.channel })}
        >
          <option value="">{f.district ? atlas.districts.get(f.district)?.name : 'All BC sheets'}</option>
          {atlas.data.sheets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Planning channel"
          value={f.channel}
          onChange={(e) => change({ ...f, channel: e.target.value })}
        >
          <option value="">All RR channels</option>
          {atlas.data.channels
            .filter((r) => r.code.startsWith('RR'))
            .map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} · {r.mhz} MHz
              </option>
            ))}
        </SelectField>
        {(f.district || f.q || f.review || f.sheet || f.channel) && (
          <TextButton onClick={() => change(all)}>Clear filters {f.q || f.review || f.district}</TextButton>
        )}
        <p>
          Open a BC DataMapper pack for private review. Traces can be incomplete or inaccurate. Areas may overlap across
          editions.
        </p>
        {problem && <InlineAlert tone="error">{problem}</InlineAlert>}
        {pack ? (
          <>
            <p>
              {pack.features.length.toLocaleString('en-CA')} shapes loaded · {checked.length} visible
            </p>
            <Lookup
              atlas={atlas}
              shapes={checked}
              select={(id, point) => {
                pick(id)
                zoom(point)
              }}
            />
            <div className="flex flex-wrap gap-2">
              {['GeoJSON', 'KML'].map((format, i) => (
                <Button
                  key={format}
                  variant="outline"
                  size="sm"
                  disabled={!checked.length}
                  onClick={() => void exportPack(checked, i === 1).catch(fail)}
                >
                  Export {format}
                </Button>
              ))}
            </div>
            <TextButton
              disabled={busy}
              onClick={async () => {
                try {
                  await saveGeometry()
                  setPack(undefined)
                  pick('')
                  setProblem('')
                } catch (err) {
                  fail(err)
                }
              }}
            >
              Remove local geometry
            </TextButton>
          </>
        ) : (
          <FileDropField
            label="Import planning geometry"
            filesLabel={busy ? 'Reading…' : 'Open geometry pack'}
            dropHint="GeoJSON or .geojson.gz · Up to 32 MB"
            accept=".geojson,.gz,.json"
            multiple={false}
            disabled={busy}
            onError={fail}
            onFiles={async (picked) => {
              const file = picked[0]?.file
              if (!file || picked.length !== 1 || file.size > 32000000)
                return fail(Error('Select one pack up to 32 MB.'))
              setBusy(true)
              setProblem('')
              try {
                const bytes = await read(file)
                const next = await unpack(bytes, atlas)
                setPack(next)
                setVisible({ ...visible, zone: true, road: true })
                try {
                  await saveGeometry(bytes)
                } catch {
                  setProblem('Opened for this session. Device storage unavailable.')
                }
              } catch (err) {
                fail(err)
              } finally {
                setBusy(false)
              }
            }}
          />
        )}
        <ExternalLink href="https://github.com/ahzs645/bcdatamapper/tree/b79377c75ddac9400a6d4e30bbe7cb67c0c8463e/datascrapers/bc/road-radio">
          Extraction tools and source inventory
        </ExternalLink>
      </SidebarSection>
      {state.error && (
        <InlineAlert tone="error">
          Supplementary data unavailable. <TextButton onClick={state.retry}>Retry</TextButton>
        </InlineAlert>
      )}
      {state.loading && <InlineAlert loading>Reading sheet inventory…</InlineAlert>}
      {extra && totals && (
        <>
          <CollapsibleSection
            label="BC extraction audit"
            summary={totals.length + ' sheets'}
            contentClassName="space-y-3"
          >
            <p>Counts cover the whole sheet before channel filters. Held marks were omitted.</p>
            {totals.map((c) => (
              <div key={c.sheet}>
                <strong>{atlas.sheets.get(c.sheet)?.name}</strong>
                <p>
                  {c.zones} areas · {c.roads} segments · {c.heldZones + c.heldRoads} held
                </p>
                <p>{c.note}</p>
                <SheetLinks sheet={atlas.sheets.get(c.sheet)!} />
              </div>
            ))}
          </CollapsibleSection>
          <CollapsibleSection
            label="Printed kilometre ranges"
            summary={String(ranges.length)}
            contentClassName="space-y-2"
          >
            <p>Printed limits only. Road strokes have no surveyed kilometre calibration.</p>
            {ranges.map((r) => (
              <div key={r.id}>
                <TextButton onClick={() => choose(r)}>
                  {r.name} · {r.channel}
                </TextButton>
              </div>
            ))}
          </CollapsibleSection>
          <CollapsibleSection
            label="Forest sign register"
            summary={extra.references.signs.length + ' panels'}
            contentClassName="space-y-2"
          >
            <p>Use a PofBC panel as a reference in My notes. Only independently located observations get a pin.</p>
            <ExternalLink href={extra.references.sources[4]}>PofBC · Source register</ExternalLink>
            <SearchInput
              aria-label="Filter forest signs"
              placeholder="Find road or panel"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
            />
            {signRows?.map((s) => (
              <div key={s.id}>
                <strong>
                  {s.road} · {s.panel}
                </strong>
                <p>
                  {s.location} · {s.form || s.id}
                </p>
                <p>
                  {s.basis} · {s.date}
                </p>
              </div>
            ))}
          </CollapsibleSection>
          <CollapsibleSection label="Channel cross-checks" contentClassName="space-y-2">
            <p>Compared with the 49 ISED entries. These projects are secondary references.</p>
            {Object.entries(extra.references.checks).map(([name, r], i) => (
              <div key={name}>
                <ExternalLink href={extra.references.sources[i + 1]}>{name}</ExternalLink> · {r.matched} matched
                {r.missing.length ? ' · Missing ' + r.missing.join(', ') : ''}
              </div>
            ))}
          </CollapsibleSection>
        </>
      )}
    </>
  )
}
