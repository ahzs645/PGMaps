import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DashboardFrame } from '@/components/ui/dashboard-workspace'
import { StyledSelect } from '@/components/ui/styled-select'
import { openNativeManifest, readNativeWindow, type NativeTrack, type TrackPoint } from '@/lib/drillholes/nativeTrack'
import {
  checkNativeOfflineSpace,
  downloadNativeOffline,
  missingNativeOfflineBytes,
  nativeOfflineReader,
  offlineCollectionBytes,
  openNativeDiskStore,
  openPinnedNativeCatalog,
} from '@/lib/drillholes/nativeOffline'

function DepthPlot({ points }: { points: TrackPoint[] }) {
  const recorded = points.filter((p) => p.flag === 'recorded' && p.value !== null)
  if (!recorded.length)
    return <p className="text-sm text-muted-foreground">No unflagged measurements in this window.</p>
  const min = Math.min(...recorded.map((p) => p.value!)),
    max = Math.max(...recorded.map((p) => p.value!))
  const y = (p: TrackPoint) => 24 + (312 * (p.index - points[0].index)) / Math.max(1, points.length - 1)
  const x = (p: TrackPoint) => 56 + (252 * (p.value! - min)) / (max - min || 1)
  let d = '',
    prev = false
  for (const p of points) {
    if (p.flag !== 'recorded' || p.value === null) {
      prev = false
      continue
    }
    d += `${prev ? 'L' : 'M'}${x(p)},${y(p)} `
    prev = true
  }
  return (
    <svg
      role="img"
      aria-label="Depth log: depth increases downwards; flagged values omitted from trace"
      viewBox="0 0 340 360"
      className="max-h-[460px] w-full border rounded-md bg-background"
    >
      <line x1="52" y1="24" x2="52" y2="336" stroke="currentColor" opacity=".35" />
      <text x="7" y="18" fontSize="10" fill="currentColor">
        Depth (m)
      </text>
      <text x="6" y="35" fontSize="10" fill="currentColor">
        {points[0].depth.toFixed(2)}
      </text>
      <text x="6" y="336" fontSize="10" fill="currentColor">
        {points.at(-1)!.depth.toFixed(2)}
      </text>
      <text x="56" y="354" fill="currentColor" fontSize="10">
        {min.toPrecision(4)}
      </text>
      <text x="308" y="354" fill="currentColor" fontSize="10" textAnchor="end">
        {max.toPrecision(4)}
      </text>
      <path d={d} stroke="#2563eb" strokeWidth="1.5" fill="none" />
      {points
        .filter((p) => p.flag !== 'recorded')
        .map((p) => (
          <circle key={p.index} cx="322" cy={y(p)} r="2" fill="#d97706" />
        ))}
    </svg>
  )
}
export default function NativeTrackPreview({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState('')
  const [catalog, setCatalog] = useState<{ url: URL; tracks: NativeTrack[] } | null>(null)
  const [selected, setSelected] = useState('')
  const [start, setStart] = useState(0)
  const [points, setPoints] = useState<TrackPoint[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedStatus, setSavedStatus] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const track = catalog?.tracks.find((t) => t.track_id === selected)
  const begin = () => {
    pending.current?.abort()
    const c = new AbortController()
    pending.current = c
    setBusy(true)
    setError('')
    return c
  }
  const finish = (c: AbortController) => {
    if (pending.current === c) setBusy(false)
  }
  const failed = (e: unknown, c: AbortController) => {
    if (!c.signal.aborted && pending.current === c)
      setError(e instanceof Error ? e.message : 'Native depth read failed.')
  }
  async function open(saved = false) {
    const c = begin()
    setCatalog(null)
    setPoints([])
    setSelected('')
    setOffline(saved)
    setSavedStatus('')
    setProgress(null)
    try {
      const next = saved
        ? await openPinnedNativeCatalog(await openNativeDiskStore(), input)
        : await openNativeManifest(input, c.signal)
      if (!c.signal.aborted && pending.current === c) {
        setCatalog(next)
        setSelected(next.tracks[0].track_id)
        setStart(0)
      }
    } catch (e) {
      failed(e, c)
    } finally {
      finish(c)
    }
  }
  async function read(at: number) {
    if (!track || !catalog) return
    const c = begin()
    setPoints([])
    setStart(at)
    try {
      const reader = offline ? nativeOfflineReader(await openNativeDiskStore()) : undefined
      const next = await readNativeWindow(track, catalog.url, at, Math.min(at + 256, track.positions), c.signal, reader)
      if (!c.signal.aborted && pending.current === c) setPoints(next)
    } catch (e) {
      failed(e, c)
    } finally {
      finish(c)
    }
  }
  async function save(all: boolean) {
    if (!track || !catalog || offline) return
    const c = begin()
    setSaving(true)
    setSavedStatus('')
    setProgress(null)
    try {
      const selected = all ? catalog.tracks : [track]
      const store = await openNativeDiskStore()
      const missing = await missingNativeOfflineBytes(store, selected, c.signal)
      const persistent = await checkNativeOfflineSpace(missing)
      await downloadNativeOffline(
        store,
        catalog,
        selected,
        (done, total) => {
          if (pending.current === c) setProgress({ done, total })
        },
        c.signal,
      )
      setSavedStatus(
        persistent
          ? 'Selected qualified data saved and verified. Open the saved catalog to use it without a network.'
          : 'Selected qualified data saved and verified, but browser storage is not persistent and may be evicted. Keep an offline package if needed.',
      )
    } catch (e) {
      if (c.signal.aborted)
        setSavedStatus('Download paused. Verified blocks are retained; choose the same selection to resume.')
      else {
        failed(e, c)
        setSavedStatus(
          'Downloaded verified blocks are retained. No automatic retry. Reopen the online catalog to resume.',
        )
      }
    } finally {
      setSaving(false)
      finish(c)
    }
  }
  const formatBytes = (bytes: number) =>
    bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KiB`
  return (
    <DashboardFrame className="px-3">
      <section className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">Native depth track preview</h1>
          <Button variant="outline" size="sm" onClick={onClose}>
            Back to package explorer
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Open an approved, direct no-login HTTPS manifest. Only qualified grids and orientation are accepted. Data is
          not included with PGMaps. Download qualified tracks explicitly or use the existing offline ZIP. Saved browser
          data can be evicted.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void open()
          }}
        >
          <label className="flex-1 min-w-0 text-sm">
            Native manifest URL
            <input
              className="mt-1 w-full rounded-md border bg-background p-2"
              value={input}
              disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              placeholder="https://approved-host/release/native-manifest.json"
            />
          </label>
          <Button disabled={busy || !input.trim()} type="submit">
            Open tracks
          </Button>
          <Button variant="outline" disabled={busy || !input.trim()} type="button" onClick={() => void open(true)}>
            Open saved catalog
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
        {busy && (
          <p role="status" className="mt-2 text-sm">
            {saving ? 'Checking and saving verified blocks…' : 'Reading verified data…'}
          </p>
        )}
      </section>
      {track && catalog && (
        <section className="rounded-xl border bg-card p-4">
          <label className="block text-sm">
            Track
            <StyledSelect
              className="mt-1 w-full rounded-md border bg-background p-2"
              value={selected}
              onChange={(e) => {
                pending.current?.abort()
                pending.current = null
                setBusy(false)
                setError('')
                setPoints([])
                setSelected(e.target.value)
                setStart(0)
              }}
            >
              {catalog.tracks.map((t) => (
                <option key={t.track_id} value={t.track_id}>
                  {t.track_id} · {t.unit ?? 'unit unavailable'}
                </option>
              ))}
            </StyledSelect>
          </label>
          {track.recovery === 'Candidate gamma' && (
            <p role="note" className="mt-2 text-sm text-amber-700">
              Provisional candidate gamma: depth grid and unit inferred in source recovery. Do not use as a confirmed
              observation.
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Recovery: {track.recovery} · {track.positions.toLocaleString()} values · source order{' '}
            {track.raw_order.replace('_', ' ')} · {track.depth_reference} · unit {track.unit ?? 'unavailable'}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm">{offline ? 'Offline only (no network fetch)' : 'Online preview'}</span>
            {!offline && (
              <>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(false)}>
                  Save track ({formatBytes(track.bytes)})
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(true)}>
                  Save all listed tracks ({formatBytes(offlineCollectionBytes(catalog.tracks))})
                </Button>
              </>
            )}
            {saving && (
              <Button variant="outline" size="sm" onClick={() => pending.current?.abort()}>
                Pause download
              </Button>
            )}
          </div>
          {progress && (
            <div className="mt-2 text-xs" role="status">
              Verified {formatBytes(progress.done)} of {formatBytes(progress.total)}
              <progress className="block w-full" value={progress.done} max={progress.total} />
            </div>
          )}
          {savedStatus && (
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              {savedStatus}
            </p>
          )}
          <details className="mt-1 text-xs">
            <summary>Payload evidence</summary>
            <p className="break-all">SHA-256: {track.payload_sha256}</p>
          </details>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-sm">
              Start sample (zero-based)
              <input
                className="mt-1 block w-36 rounded-md border bg-background p-2"
                type="number"
                min={0}
                max={track.positions - 1}
                step={1}
                value={start}
                disabled={busy}
                onChange={(e) => {
                  setStart(Number(e.target.value))
                  setPoints([])
                }}
              />
            </label>
            <Button
              disabled={busy || !Number.isSafeInteger(start) || start < 0 || start >= track.positions}
              onClick={() => void read(start)}
            >
              Load 256 samples
            </Button>
            <Button variant="outline" disabled={busy || start <= 0} onClick={() => void read(Math.max(0, start - 256))}>
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={busy || start + 256 >= track.positions}
              onClick={() => void read(start + 256)}
            >
              Next
            </Button>
          </div>
          {points.length > 0 && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <DepthPlot points={points} />
              <div className="max-h-[460px] overflow-auto border rounded-md">
                <p className="p-2 text-sm">
                  {points.length} samples · {points.filter((p) => p.flag === 'source_missing').length} missing ·{' '}
                  {points.filter((p) => p.flag === 'review_99999').length} flagged 99999
                </p>
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th>Index</th>
                      <th>Depth (m)</th>
                      <th>Value</th>
                      <th>Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {points.map((p) => (
                      <tr className="border-t text-center" key={p.index}>
                        <td>{p.index}</td>
                        <td>{p.depth.toFixed(3)}</td>
                        <td>{p.value ?? '—'}</td>
                        <td>{p.flag}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
    </DashboardFrame>
  )
}
