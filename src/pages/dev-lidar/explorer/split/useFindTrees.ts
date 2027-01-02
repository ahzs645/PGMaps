import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Cloud, Coordinates } from '../cloud'
import { detailSource } from '../local/detail/source'
import { RADIUS, readSearch, SEARCH, searchCode, WIDEST_PLOT, withTrees, type Search } from './found'
import { gather, type Returns } from './gather'
import { groundAt } from './ground'
import SplitWorker from './split.worker?worker&inline'
import type { SplitReply, SplitRequest } from './split.worker'
import type { Split } from './trees'

const SIDES = 48

/**
 * Trees found in the browser, for a plot or a place in it that no model was run on. They are one more model beside the
 * plot's own. Nothing is sent anywhere.
 */
export function useFindTrees(opened: Cloud, hash: string, onChange: (found: boolean) => void) {
  const [linked] = useState(() => readSearch(opened, hash))
  const wholePlot = opened.size <= WIDEST_PLOT
  const [search, setSearch] = useState<Search>(
    () =>
      linked ?? {
        ...SEARCH,
        spot: wholePlot ? null : { x: opened.size / 2, y: opened.size / 2, radius: RADIUS.usual },
      },
  )
  /** A spot is set by clicking, so until then there is only its size. */
  const [placed, setPlaced] = useState(!!linked)
  const [found, setFound] = useState<{ search: Search; split: Split; read: number } | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const running = useRef<AbortController | null>(null)
  const held = useRef<{ key: string; returns: Returns } | null>(null)
  const report = useRef(onChange)
  useEffect(() => {
    report.current = onChange
  })

  const run = useCallback(
    async (next: Search) => {
      running.current?.abort()
      const controller = new AbortController()
      running.current = controller
      const { signal } = controller
      setError('')
      setStatus('Looking for trees…')
      let worker: Worker | undefined
      try {
        const key = JSON.stringify(next.spot)
        if (held.current?.key !== key) {
          held.current = null
          const returns = await gather(opened, detailSource(opened), next.spot, signal, (done, of) =>
            setStatus('Reading the file here · ' + Math.round((100 * done) / of) + '%'),
          )
          held.current = { key, returns }
        }
        setStatus('Looking for trees…')
        const { returns } = held.current
        const reply = await new Promise<SplitReply>((resolve, reject) => {
          worker = new SplitWorker()
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          worker.onmessage = ({ data }: MessageEvent<SplitReply>) => resolve(data)
          worker.onerror = () => reject(Error('The search stopped. Try a smaller spot.'))
          worker.postMessage({
            ...returns,
            elevations: !!opened.local && !opened.local.normalized,
            search: next,
          } satisfies SplitRequest)
        })
        signal.throwIfAborted()
        if ('error' in reply) throw Error(reply.error)
        setFound({ search: next, split: reply.split, read: returns.positions.length / 3 })
        setStatus('')
        report.current(true)
      } catch (e) {
        if (signal.aborted) return
        setStatus('')
        setError(e instanceof Error ? e.message : 'The trees could not be split.')
      } finally {
        worker?.terminate()
      }
    },
    [opened],
  )
  // A link brings its search, which starts once.
  const started = useRef(false)
  useEffect(() => {
    if (linked && !started.current) {
      started.current = true
      void run(linked)
    }
    return () => {
      running.current?.abort()
      started.current = false
    }
  }, [linked, run])

  const split = found?.split ?? null
  const cloud = useMemo(() => withTrees(opened, split), [opened, split])
  const { spot } = search
  const ring = useMemo(() => {
    if (!spot || !placed) return null
    const ground = split?.ground
    return Array.from({ length: SIDES + 1 }, (_, i): Coordinates => {
      const turn = (2 * Math.PI * i) / SIDES
      const [x, y] = [spot.x + spot.radius * Math.cos(turn), spot.y + spot.radius * Math.sin(turn)]
      return [x, y, ground ? groundAt(ground, x, y) : 0]
    })
  }, [spot, placed, split])
  return {
    /** The plot with the trees that were found, or as it was opened. */
    cloud,
    split,
    /** Returns that were looked at. */
    read: found?.read ?? 0,
    search,
    placed,
    wholePlot,
    status,
    error,
    ring,
    /** Change what to look for. Once there is a place, the trees follow. */
    change(changes: Partial<Search>, again = placed) {
      const next = { ...search, ...changes }
      setSearch(next)
      if (again) void run(next)
    },
    /** Look round a place. */
    around([x, y]: Coordinates) {
      const next = { ...search, spot: { x, y, radius: spot?.radius ?? RADIUS.usual } }
      setSearch(next)
      setPlaced(true)
      void run(next)
    },
    whole() {
      const next = { ...search, spot: null }
      setSearch(next)
      setPlaced(true)
      void run(next)
    },
    /** Change between a spot and the whole plot. A spot waits for its click. */
    scope(whole: boolean) {
      running.current?.abort()
      setStatus('')
      setPlaced(false)
      setSearch({ ...search, spot: whole ? null : { x: 0, y: 0, radius: spot?.radius ?? RADIUS.usual } })
    },
    clear() {
      running.current?.abort()
      held.current = null
      setStatus('')
      setError('')
      setPlaced(false)
      if (!found) return
      setFound(null)
      onChange(false)
    },
    /** For a shared link. */
    code: found ? searchCode(found.search) : '',
  }
}
export type FindTrees = ReturnType<typeof useFindTrees>
