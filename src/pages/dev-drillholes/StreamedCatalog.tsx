import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DashboardFrame } from '@/components/ui/dashboard-workspace'
import { Map, MapControls, MapScaleBar } from '@/components/ui/map'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { openStreamCatalog, type DrillholeDetail, type StreamCatalog } from '@/lib/drillholes/streamedCatalog'
import { METALS } from '@/lib/drillholes/sites'

/** Opt-in preview. No catalog is shipped, contacted or auto-loaded by PGMaps. */
export default function StreamedCatalog({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [catalog, setCatalog] = useState<StreamCatalog | null>(null)
  const [query, setQuery] = useState('')
  const [onlyAssays, setOnlyAssays] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const [detail, setDetail] = useState<DrillholeDetail | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const run = () => {
    pending.current?.abort()
    const ctrl = new AbortController()
    pending.current = ctrl
    setBusy(true)
    setError('')
    return ctrl
  }
  const settle = (ctrl: AbortController) => {
    if (pending.current === ctrl) setBusy(false)
  }
  async function open() {
    const ctrl = run()
    try {
      const loaded = await openStreamCatalog(url, window.location.href, ctrl.signal)
      if (pending.current !== ctrl || ctrl.signal.aborted) return
      setCatalog(loaded)
      setDetail(null)
      setSelected(null)
      setQuery('')
    } catch (e) {
      if (!ctrl.signal.aborted && pending.current === ctrl)
        setError(e instanceof Error ? e.message : 'Catalog could not be opened.')
    } finally {
      settle(ctrl)
    }
  }
  async function pick(id: number) {
    if (!catalog) return
    const ctrl = run()
    setSelected(id)
    setDetail(null)
    try {
      const shown = await catalog.select(id, ctrl.signal)
      if (pending.current === ctrl && !ctrl.signal.aborted) setDetail(shown)
    } catch (e) {
      if (!ctrl.signal.aborted && pending.current === ctrl)
        setError(e instanceof Error ? e.message : 'Detail could not be loaded.')
    } finally {
      settle(ctrl)
    }
  }
  const filtered = useMemo(() => {
    const term = query.trim()
    return (catalog?.collars ?? []).filter(
      (c) => (!onlyAssays || c[6] > 0) && (!term || String(c[0]).includes(term) || String(c[1]).includes(term)),
    )
  }, [catalog, query, onlyAssays])
  const points = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: filtered.map((c) => ({
        type: 'Feature',
        id: c[0],
        properties: { id: c[0], color: c[6] > 0 ? '#db2777' : c[7] > 0 ? '#2563eb' : '#94a3b8' },
        geometry: { type: 'Point', coordinates: [c[2], c[3]] },
      })),
    }),
    [filtered],
  )
  return (
    <DashboardFrame className="px-3">
      <section className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">Streamed drillhole catalog preview</h1>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back to package explorer
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Choose an authorized catalog on a direct, no-login HTTPS host. PGMaps loads the small marker file first and an
          immutable detail shard only when a hole is selected. This preview does not guarantee offline relaunch; keep
          your local ZIP. It does not calculate estimates or verify scientific identity.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void open()
          }}
        >
          <label className="min-w-0 flex-1 text-sm">
            Catalog manifest URL
            <input
              className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://your-approved-data-host/releases/v1/manifest.json"
            />
          </label>
          <Button type="submit" disabled={!url.trim() || busy}>
            Open catalog
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
        {busy && (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            Reading data…
          </p>
        )}
      </section>
      {catalog && (
        <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
          <section className="min-h-96 overflow-hidden rounded-xl border bg-card">
            <Map
              center={[-125.8, 54.1]}
              zoom={3.95}
              controls={<MapControls position="top-right" showZoom showCompass={false} />}
            >
              <MapScaleBar position="bottom-left" />
              <MapCircleLayer
                data={points}
                color={['get', 'color']}
                radius={4}
                strokeWidth={0.5}
                selectedId={selected}
                onFeatureClick={(id) => void pick(Number(id))}
              />
            </Map>
          </section>
          <aside className="min-h-0 overflow-auto rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground break-all">
              Release {catalog.manifest.release_id.slice(0, 16)}…
            </p>
            <h2 className="mt-1 text-sm font-semibold">
              {filtered.length.toLocaleString()} of {catalog.collars.length.toLocaleString()} collars
            </h2>
            <label className="mt-3 block text-sm">
              Find collar or report
              <input
                className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={onlyAssays} onChange={(event) => setOnlyAssays(event.target.checked)} />{' '}
              Has assays
            </label>
            <div className="mt-3 max-h-52 overflow-auto rounded-md border">
              {filtered.slice(0, 100).map((c) => (
                <button
                  key={c[0]}
                  type="button"
                  aria-pressed={selected === c[0]}
                  className="flex w-full items-center justify-between border-b px-2 py-2 text-left text-xs hover:bg-muted"
                  onClick={() => void pick(c[0])}
                >
                  <span>
                    Hole {c[0]} · AR {c[1]}
                  </span>
                  <span>
                    {c[6]} assays · {c[7]} logs
                  </span>
                </button>
              ))}
              {filtered.length > 100 && (
                <p className="p-2 text-xs text-muted-foreground">
                  Showing first 100. Search or pick a point on the map.
                </p>
              )}
            </div>
            {detail && (
              <section className="mt-4 border-t pt-3">
                <h3 className="text-sm font-semibold">
                  Hole {detail.c[0]} · AR {detail.c[1]}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {detail.a.length} assay intervals · {detail.g.length} geology intervals
                </p>
                <details className="mt-2 text-xs">
                  <summary>Evidence locator</summary>
                  {Number.isSafeInteger(detail.c[1]) && detail.c[1] > 0 && (
                    <a
                      className="underline"
                      href={`https://apps.nrs.gov.bc.ca/pub/aris/Detail/${detail.c[1]}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open ARIS report {detail.c[1]} ↗
                    </a>
                  )}
                  <p className="break-all">Source table {catalog.manifest.source_table_ids.bc_collars}</p>
                  <p>Source record {detail.c[8]}</p>
                  <p className="break-all">Assay source table {catalog.manifest.source_table_ids.bc_assays}</p>
                  <p className="break-all">Geology source table {catalog.manifest.source_table_ids.bc_logs}</p>
                </details>
                <h4 className="mt-3 text-xs font-semibold">Geology intervals (first 20)</h4>
                <ul className="mt-1 divide-y text-xs">
                  {detail.g.slice(0, 20).map((g) => (
                    <li key={g[4]} className="py-1">
                      {g[0] ?? '?'}–{g[1] ?? '?'} m · {g[3] ?? 'No unit'}{' '}
                      <span className="text-muted-foreground">#{g[4]}</span>
                    </li>
                  ))}
                </ul>
                <h4 className="mt-3 text-xs font-semibold">Assays (first 20; source values, not normalized here)</h4>
                <div className="overflow-x-auto">
                  <table className="mt-1 text-xs">
                    <thead>
                      <tr>
                        <th>Depth</th>
                        {METALS.map((m) => (
                          <th key={m.column} className="px-1">
                            {m.column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {detail.a.slice(0, 20).map((a) => (
                        <tr key={a[8]} title={'Source record ' + a[8]}>
                          <td>
                            {a[0] ?? '?'}–{a[1] ?? '?'}
                          </td>
                          {a.slice(2, 8).map((v, i) => (
                            <td key={i} className="px-1">
                              {v ?? '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Raw row locators retained. Full analysis and evidence lookup still use the source package.
                </p>
              </section>
            )}
          </aside>
        </div>
      )}
    </DashboardFrame>
  )
}
