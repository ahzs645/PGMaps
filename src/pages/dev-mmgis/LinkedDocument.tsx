import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { visibleAt, type Place } from '@/lib/earth/document'
import type { Archive } from '@/lib/earth/archive'
import { fetchLink, linkedTiles, linkRequest, networkUrl, refreshAfter } from '@/lib/earth/network'
import { child } from '@/lib/earth/xml'
import { errorText, type Earth } from './useEarth'

type Snapshot = { root: Archive; href: string; tiles?: Awaited<ReturnType<typeof linkedTiles>> }
export function LinkedDocument({ earth, node }: { earth: Earth; node: Place }) {
  const { map } = earth
  const [busy, setBusy] = useState(false)
  const [auto, setAuto] = useState(false)
  const [share, setShare] = useState(false)
  const [tiles, setTiles] = useState(false)
  const [note, setNote] = useState('')
  const controller = useRef<AbortController | null>(null)
  const previous = useRef<Snapshot | undefined>(undefined)
  const response = earth.session?.remote.get(node.id)
  const loaded = !!response
  const active = visibleAt(node, earth.at)
  const url = networkUrl(node.href)
  const link = child(node.el, 'Link') ?? child(node.el, 'Url')
  const canShare = node.viewRefresh === 'onStop' || !!child(link, 'viewFormat') || !!child(link, 'httpQuery')
  const moveRefresh = node.viewRefresh === 'onStop' || node.viewRefresh === 'onRegion'

  async function request(useCache = false) {
    if (!active) return
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setBusy(true)
    try {
      const bounds = map?.getBounds()
      const center = map?.getCenter()
      const prior = useCache ? previous.current : undefined
      const href =
        prior?.href ??
        linkRequest(
          node.el,
          share && map && bounds && center
            ? {
                west: bounds.getWest(),
                south: bounds.getSouth(),
                east: bounds.getEast(),
                north: bounds.getNorth(),
                width: map.getContainer().clientWidth,
                height: map.getContainer().clientHeight,
                lng: center.lng,
                lat: center.lat,
                bearing: map.getBearing(),
                pitch: map.getPitch(),
              }
            : undefined,
        )
      const root = prior?.root ?? (await fetchLink(href, current.signal))
      current.signal.throwIfAborted()
      const scene = tiles ? await linkedTiles(root, href, earth.inView, current.signal, prior?.tiles?.cache) : undefined
      current.signal.throwIfAborted()
      previous.current = { root, href, tiles: scene }
      earth.remote(node.id, scene?.archive ?? root)
      setNote(
        scene
          ? `${scene.cache.size} linked files loaded.${scene.skipped ? ' ' + scene.skipped + ' outside the allowed origin, depth or file limit.' : ''}`
          : '',
      )
    } catch (e) {
      if (!current.signal.aborted) {
        setAuto(false)
        previous.current = undefined
        setNote(errorText(e) + (loaded ? ' The last successful response is still displayed.' : ''))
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
  const wasActive = useRef(active)
  const { refresh: seconds, onExpire, viewRefresh, viewDelay } = node
  useEffect(() => {
    const entered = !wasActive.current && active
    wasActive.current = active
    if (!active) {
      controller.current?.abort()
      return
    }
    if (!loaded) return
    const due = refreshAfter({ refresh: seconds, onExpire }, response, Date.now())
    const interval =
      auto && due
        ? setTimeout(() => {
            if (!controller.current) void refresh.current()
          }, due)
        : undefined
    const minDelay = () => (response?.timing ? response.timing.loadedAt + response.timing.minimum - Date.now() : 0)
    const onStop = auto && viewRefresh === 'onStop'
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (delay: number, reuse: boolean) => {
      clearTimeout(timer)
      if (delay <= 2147483647) timer = setTimeout(() => void refresh.current(reuse), Math.max(0, delay))
    }
    if (entered && auto && viewRefresh === 'onRegion') schedule(minDelay(), false)
    const stop = () => {
      if (!onStop && !(tiles && previous.current?.tiles)) return
      schedule(onStop ? Math.max(minDelay(), viewDelay) : 500, !onStop)
    }
    map?.on('moveend', stop)
    return () => {
      clearTimeout(interval)
      clearTimeout(timer)
      map?.off('moveend', stop)
    }
  }, [map, loaded, active, auto, seconds, onExpire, viewRefresh, viewDelay, response, tiles])
  function unload() {
    controller.current?.abort()
    setAuto(false)
    previous.current = undefined
    earth.remote(node.id)
    setNote('')
  }
  return (
    <div className="space-y-2 text-xs">
      <p className="break-all">{node.href}</p>
      {url && node.archive === earth.book!.archive && (
        <>
          <p>Loading contacts {url.host}. Linked data is read only and stays out of your saved file.</p>
          <label className="mm-check">
            <input
              type="checkbox"
              checked={tiles}
              disabled={busy}
              onChange={(e) => {
                setTiles(e.target.checked)
                setAuto(false)
                previous.current = undefined
                setNote(loaded ? 'Refresh to apply the new settings.' : '')
              }}
            />
            Load visible links and images from this origin. Tile requests can reveal the viewed area.
          </label>
          {canShare && (
            <label className="mm-check">
              <input
                type="checkbox"
                checked={share}
                disabled={busy}
                onChange={(e) => {
                  setShare(e.target.checked)
                  previous.current = undefined
                  setAuto(false)
                  setNote(loaded ? 'Refresh to apply the new settings.' : '')
                }}
              />
              Send map bounds, size and camera parameters requested by this link
            </label>
          )}
          <div className="mm-button-row">
            <Button size="xs" disabled={busy || !active} onClick={() => void request()}>
              {busy ? 'Loading…' : loaded ? 'Refresh link' : 'Load HTTPS link'}
            </Button>
            {busy && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setAuto(false)
                  controller.current?.abort()
                }}
              >
                Cancel
              </Button>
            )}
            {loaded && (
              <Button size="xs" variant="outline" onClick={unload}>
                Unload
              </Button>
            )}
          </div>
          {loaded &&
            (node.refresh > 0 || (node.onExpire && Number.isFinite(response.timing?.expires)) || moveRefresh) && (
              <label className="mm-check">
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                Refresh{' '}
                {[
                  node.refresh
                    ? `every ${Math.max(node.refresh, (response.timing?.minimum ?? 0) / 1000)}s`
                    : node.onExpire
                      ? 'on expiry'
                      : '',
                  node.viewRefresh === 'onStop'
                    ? `${node.viewDelay / 1000}s after moving`
                    : node.viewRefresh === 'onRegion'
                      ? 'on entering the region'
                      : '',
                ]
                  .filter(Boolean)
                  .join(' and ')}{' '}
                while selected
              </label>
            )}
          {tiles && (
            <p className="mm-help">
              While selected, tiles follow the map after loading. Up to 64 files and four levels on this origin.
            </p>
          )}
          {note && <p role="status">{note}</p>}
        </>
      )}
    </div>
  )
}
