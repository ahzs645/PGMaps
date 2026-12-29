import { useEffect, useMemo, useRef, useState } from 'react'
import { followFix, startWalk, type TrailFix } from '../../routeTools/hikeNavigation'
import { pointAtMetres, type LngLat } from '../../routeTools/geometry'
import { nearestSegment } from '../../routeTools/edit'
import { topoReader, saveTopo } from '../../routeTools/trailTopo'
import { mapMember, readRelief } from '../../routeTools/relief'
import { history, hikeBrief, km, navigationText, tripDays } from '../hikeTrip'
import { itemLine, type ItemStats } from '../stats'
import { itemLabel, type LibraryItem, type LibraryRecords, type LibraryItemInput, type StageStop } from '../model'
import type { LibraryStore } from '../store'
import { conditions } from './tripConditions'
import { restrictedReturn } from '../trailItems'

export type Watch = (accept: (fix: TrailFix) => void, error: (text: string) => void) => Promise<() => void>
export type BackgroundControl = {
  start?: () => void
  reason?: string
  active?: {
    walk: ReturnType<typeof startWalk>
    count: number
    km: number
    elapsed: number
    paused: boolean
    issue?: string | null
    busy: boolean
    canResume: boolean
    pause(): void
    resume(): void
    save(complete: boolean): void
    discard(): void
  }
}
export type TripProps = {
  background?: BackgroundControl
  item: LibraryItem
  stats: ItemStats
  store: LibraryStore
  records: LibraryRecords
  streets: boolean
  run(job: () => Promise<string | void>): Promise<void>
}
export type TripDevice = {
  topo: (part: number) => Promise<Uint8Array>
  watch: Watch
  warn: () => void
  terrain: () => Promise<Uint8Array>
}
export const panels = ['Before you go', 'Terrain map', 'Plan days', 'Follow & record', 'History'] as const
type Panel = (typeof panels)[number]

export function useHikeTrip({ item, stats, store, records, run, streets, background }: TripProps, device: TripDevice) {
  const [panel, open] = useState<Panel>()
  const [park, setPark] = useState(item.trail?.area ?? '')
  const [news, setNews] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [detailAt, focus] = useState<number | 'live' | undefined>()
  const [zoom, setZoom] = useState(1)
  const [name, setName] = useState('')
  const [distance, setDistance] = useState('')
  const [now, tick] = useState(Date.now)
  const [session, start] = useState<{ record: boolean; at: number }>()
  const [walk, setWalk] = useState(startWalk)
  const [error, fail] = useState('')
  const [stopped, pause] = useState(false)
  const [confirm, ask] = useState(false)
  const request = useRef<AbortController | undefined>(undefined)
  const line = useMemo(() => itemLine(item)!, [item])
  const relief = useMemo(() => readRelief(item.relief), [item.relief])
  const readDetail = useMemo(() => topoReader(item.topo), [item.topo])
  const tracking = Boolean(background?.active)
  const along = background?.active?.walk.along ?? walk.along
  const metres = line.distances[line.distances.length - 1]
  const offset = detailAt === 'live' ? Math.round((along ?? 0) / 20) * 20 : detailAt
  const centre = useMemo(
    () => (offset === undefined ? undefined : pointAtMetres(line.points, line.distances, Math.min(offset, metres))),
    [offset, line, metres],
  )
  const detail = useMemo(() => centre && readDetail?.(centre), [centre, readDetail])
  function showDetail(distance?: number | 'live') {
    setZoom(1)
    focus(typeof distance === 'number' ? Math.max(0, Math.min(metres, distance)) : distance)
  }
  function inspect(at: LngLat) {
    if (!readDetail) return
    const seg = nearestSegment(line.points, at)
    if (seg) {
      const end = line.distances[seg.insertAt],
        begin = line.distances[seg.insertAt - 1]
      showDetail(begin + (end - begin) * seg.t)
    }
  }
  function saveDetail(remove = false) {
    if (busy) return
    setBusy(true)
    void run(async () => {
      const topo = remove ? '' : await saveTopo(line.points, device.topo)
      if ((await store.get(item.id))?.contentHash !== item.contentHash) throw Error('Reopen the changed route.')
      await store.update(item.id, { topo })
      showDetail(remove ? undefined : along != null ? 'live' : 0)
      return remove ? 'Detailed map removed.' : 'Detailed topography saved with this route.'
    }).finally(() => setBusy(false))
  }
  const past = useMemo(() => history(records), [records])
  const stages = item.stages ?? []
  const stop = restrictedReturn(item)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (!session && !tracking && panel !== 'Before you go') return
    const id = setInterval(() => tick(Date.now()), session ? 5000 : 30000)
    return () => clearInterval(id)
  }, [session, panel, tracking])
  useEffect(() => {
    if (!session || stopped) return
    let closed = false,
      unwatch: (() => void) | undefined
    function denied(text: string) {
      if (!closed) {
        fail(text)
        pause(true)
      }
    }
    void device
      .watch((fix) => {
        if (closed) return
        const at = Date.now()
        tick(at)
        setWalk((w) => followFix(line, w, fix, session.record, at))
      }, denied)
      .then((fn) => {
        if (closed) fn()
        else unwatch = fn
      })
      .catch(() => denied('GPS unavailable. Check location permission and retry.'))
    return () => {
      closed = true
      unwatch?.()
    }
  }, [device, session, stopped, line])
  useEffect(() => {
    if (walk.warning) device.warn()
  }, [walk.warning, device])
  function begin(record: boolean) {
    setWalk(startWalk())
    fail('')
    pause(false)
    ask(false)
    tick(Date.now())
    start({ record, at: Date.now() })
  }
  function discard() {
    start(undefined)
    setWalk(startWalk())
    ask(false)
    fail('')
  }
  function finish(complete: boolean) {
    if (busy) return
    pause(true)
    setBusy(true)
    void run(async () => {
      const date = new Date()
      const seconds = session ? Math.max(0, Math.round((date.getTime() - session.at) / 1000)) : 0
      const track: LibraryItemInput | undefined =
        walk.track.length >= 2
          ? {
              kind: 'track',
              title: itemLabel(item) + ' · ' + date.toLocaleDateString(),
              tags: ['Hike recording'],
              notes: km(walk.walked) + ' · ' + Math.round(seconds / 60) + ' min elapsed',
              geometry: {
                type: 'LineString',
                coordinates: walk.track.map(({ point, altitude }) => (altitude == null ? point : [...point, altitude])),
              },
            }
          : undefined
      if (complete)
        await store.checkIn(
          item.id,
          'Hike completed',
          date.toISOString(),
          { seconds, metres: stats.lengthMetres, climb: stats.gainMetres ?? undefined },
          track,
        )
      else if (track) await store.save([track])
      else throw Error('Two distinct accurate fixes are needed to keep a track.')
      discard()
      open('History')
      return complete ? (track ? 'Completion and GPS track saved.' : 'Completion saved.') : 'GPS track saved.'
    }).finally(() => setBusy(false))
  }
  function check() {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setNews(['Checking live reports…'])
    const id = setTimeout(() => controller.abort(), 20000)
    void conditions(line.points, park, controller.signal)
      .then((r) => {
        if (request.current === controller) setNews(r)
      })
      .finally(() => clearTimeout(id))
  }
  function saveTerrain() {
    const ref = item.trail?.ref
    if (!ref || busy) return
    setBusy(true)
    void run(async () => {
      const text = mapMember(await device.terrain(), ref)
      const current = await store.get(item.id)
      if (current?.contentHash !== item.contentHash) throw Error('Route changed. Reopen the trail.')
      await store.update(item.id, { relief: text })
      return 'Terrain map saved with this route.'
    }).finally(() => setBusy(false))
  }
  function editStops(next: StageStop[]) {
    if (busy) return
    setBusy(true)
    void run(async () => {
      await store.update(item.id, { stages: next })
      setName('')
      setDistance('')
      return 'Daily plan saved on this device.'
    }).finally(() => setBusy(false))
  }
  const canAdd = (d: number, kind: StageStop['kind']) =>
    Number.isFinite(d) &&
    d > 0 &&
    d * 1000 < stats.lengthMetres &&
    stages.length < 100 &&
    !stages.some((s) => s.kind === kind && s.km === d)
  const options = (item.trail?.stops ?? []).flatMap(([t, label, d]): StageStop[] => {
    const kind = t === 'camp' || t === 'hut' ? 'camp' : t === 'spring' || t === 'lake' ? 'water' : undefined
    return kind && d != null && canAdd(d, kind) ? [{ kind, name: label, km: d }] : []
  })
  return {
    panel,
    select: (v: Panel) => {
      tick(Date.now())
      open(panel === v ? undefined : v)
    },
    line,
    park,
    setPark,
    check,
    news,
    light: hikeBrief(line.points[0], stats, now),
    offline: [
      'Route saved',
      stats.heights === 'none' ? 'elevation missing' : 'elevation saved',
      relief ? 'terrain saved' : 'terrain missing',
      readDetail ? 'detailed topo saved' : 'detailed topo missing',
      streets ? 'street map saved' : 'street map unconfirmed',
    ].join(' · '),
    stop,
    relief,
    detail,
    centre,
    offset,
    detailAt,
    showDetail,
    metres,
    hasTopo: !!readDetail,
    inspect,
    saveDetail,
    saveTerrain,
    busy,
    zoom,
    setZoom,
    days: tripDays(stats.lengthMetres, stages),
    stages,
    options,
    name,
    setName,
    distance,
    setDistance,
    add: (s: StageStop) => editStops([...stages, s]),
    manual: (kind: StageStop['kind']) =>
      canAdd(Number(distance), kind)
        ? () => editStops([...stages, { kind, name: name.trim() || kind, km: Number(distance) }])
        : undefined,
    remove: (index: number) => editStops(stages.filter((_, i) => i !== index)),
    session,
    begin,
    finish,
    discard,
    confirm,
    ask,
    walk,
    error,
    stopped,
    resume: () => {
      fail('')
      pause(false)
    },
    nav: navigationText(background?.active?.walk ?? walk, stats, now, item),
    past,
    elapsed: Math.max(0, Math.floor((now - (session?.at ?? now)) / 60000)),
  }
}
