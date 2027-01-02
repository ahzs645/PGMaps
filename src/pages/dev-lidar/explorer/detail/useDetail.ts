import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { boundaryOutlines } from '../boundaries/geometry'
import type { Cloud } from '../cloud'
import { detailSource } from '../local/detail/source'
import { withTrees } from '../split/found'
import type { SceneController } from '../useScene'
import { nodeChannel, tileMaker, type Choice, type DetailPick, type Look } from './tiles'
import { childrenOf, chooseNodes, clippedAway } from './viewNodes'

/** Picks of detail returns start here, above the raster cells and every other layer. */
export const DETAIL_PICKS = 2 ** 31
/** Returns on the screen at once, with those of the overview. A phone has less memory and a smaller picture. */
export const MOST_DRAWN = 1_500_000
const MOST_DRAWN_TOUCH = 600_000
/** Returns to keep in memory, as a multiple of what is drawn, so that going back is immediate. */
const KEPT = 2
/** The camera rests this long before anything is read. */
const SETTLE_MS = 120

const nothing: never[] = []

/** Add a piece, and let go of the oldest ones out of view when there are too many returns. */
export function keep(
  loaded: ReadonlyMap<number, Cloud>,
  node: number,
  piece: Cloud,
  wanted: readonly number[],
  most: number,
) {
  const next = new Map(loaded).set(node, piece)
  let held = 0
  for (const { ids } of next.values()) held += ids.length
  for (const [old, { ids }] of next) {
    if (held <= most) break
    if (wanted.includes(old)) continue
    next.delete(old)
    held -= ids.length
  }
  return next
}

/** The returns of an opened file that the overview leaves out, read for the part of the plot in view. */
export function useDetail(c: SceneController, scene: ReadonlyRef<PointSceneHandle>, place: unknown) {
  const { cloud, opened, trees, s, camera, pointsShown, channel, pointRange, boundary } = c
  const { split } = trees
  const source = detailSource(opened)
  const nodes = source?.nodes
  const tree = useMemo(() => {
    if (!nodes) return null
    const starts: number[] = []
    let next = DETAIL_PICKS
    for (const { count } of nodes) {
      starts.push(next)
      next += count
    }
    return { children: childrenOf(nodes), starts }
  }, [nodes])
  const [wanted, setWanted] = useState<readonly number[]>(nothing)
  const [loaded, setLoaded] = useState<ReadonlyMap<number, Cloud>>(() => new Map())
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set())
  const [touch] = useState(() => !!globalThis.matchMedia?.('(pointer: coarse)').matches)
  const most = s.budget < 750000 ? s.budget : touch ? MOST_DRAWN_TOUCH : MOST_DRAWN
  const limit = pointsShown ? Math.max(0, most - Math.min(s.budget, cloud.ids.length)) : 0
  const { box } = s.filters

  useEffect(() => {
    if (!nodes || !tree) return
    const timer = setTimeout(() => {
      const next = chooseNodes(
        nodes,
        tree.children,
        (bounds) => scene.current?.scaleOf(bounds) ?? null,
        limit,
        clippedAway(cloud, box),
      )
      setWanted((old) => (old.length === next.length && old.every((node, i) => node === next[i]) ? old : next))
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [nodes, tree, scene, camera, limit, cloud, box, place])

  const reading = useRef(new Map<number, AbortController>())
  const latest = useRef(wanted)
  useEffect(() => {
    latest.current = wanted
    if (!source) return
    const active = reading.current
    for (const [node, controller] of active)
      if (!wanted.includes(node)) {
        controller.abort()
        active.delete(node)
      }
    for (const node of wanted) {
      if (loaded.has(node) || failed.has(node) || active.has(node)) continue
      const controller = new AbortController()
      active.set(node, controller)
      source.load(node, controller.signal).then(
        (piece) => {
          if (controller.signal.aborted) return
          active.delete(node)
          setLoaded((old) => keep(old, node, piece, latest.current, KEPT * most))
        },
        () => {
          // Not wanted any more, or damaged. The rest of the file can still be read.
          if (controller.signal.aborted) return
          active.delete(node)
          setFailed((old) => new Set(old).add(node))
        },
      )
    }
  }, [source, wanted, loaded, failed, most])
  useEffect(() => {
    const active = reading.current
    return () => {
      for (const controller of active.values()) controller.abort()
      active.clear()
    }
  }, [source])

  const { filters, model, attribute, ramp, reverse, dimLowScores } = s
  const filterBy = filters.field || filters.hidden.length ? attribute : 'height'
  const filterModel = filters.assigned || filters.segment !== null ? model : ''
  const choice = useMemo<Choice>(
    () => ({ filters, model: filterModel, filterBy, outlines: boundary && boundaryOutlines(boundary) }),
    [filters, filterModel, filterBy, boundary],
  )
  const [low, high] = pointRange
  const look = useMemo<Look>(
    () => ({ channel, model, ramp, reverse, range: [low, high], dim: dimLowScores }),
    [channel, model, ramp, reverse, low, high, dimLowScores],
  )
  const [make] = useState(tileMaker)
  const drawn = useMemo(
    () =>
      limit && tree
        ? wanted.flatMap((node) => {
            const read = loaded.get(node)
            const piece = read && withTrees(read, split)
            return piece ? [{ node, piece, tile: make(piece, choice, look, tree.starts[node]) }] : []
          })
        : nothing,
    [limit, tree, wanted, loaded, split, make, choice, look],
  )
  const tiles = useMemo(() => drawn.map(({ tile }) => tile).filter((tile) => tile.rows.length), [drawn])
  return {
    /** For PointScene. Empty for a plot that is all loaded. */
    tiles: tiles.length ? tiles : undefined,
    count: tiles.reduce((sum, tile) => sum + tile.rows.length, 0),
    loading: limit > 0 && wanted.some((node) => !loaded.has(node) && !failed.has(node)),
    failed: failed.size,
    /** The return behind a pick, or null when it is not one of these. */
    at(index: number | null): DetailPick | null {
      if (index === null || index < DETAIL_PICKS) return null
      const hit = drawn.find(({ tile }) => index >= tile.firstIndex && index < tile.firstIndex + tile.rows.length)
      if (!hit) return null
      return {
        cloud: hit.piece,
        row: hit.tile.rows[index - hit.tile.firstIndex],
        channel: nodeChannel(hit.piece, model, channel),
      }
    },
  }
}
export type Detail = ReturnType<typeof useDetail>
