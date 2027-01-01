import { useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { closest } from '../time'
import { IMAGERY_LAYERS, type ImageryId, type ImageryLayer, type ImagerySelection } from './catalogue'
import { fetchFrames, frameStamp, NO_FRAME, resolveFrame, type Frames, type ImageryStatus } from './frames'
import { createRenderer, imageryLayerIds } from './render'
import { fetchCells, type CellSet } from './cells'

export type ImageryStatuses = Partial<Record<ImageryId, ImageryStatus>>

interface ImageryOptions {
  map: MapLibreMap | null
  selection: ImagerySelection
  /** UTC milliseconds. Null follows the latest observations or current forecast. */
  time: number | null
  /** Optional master clock. Other layers follow its resolved frame, even at latest. */
  clock?: ImageryId | null
  beforeId?: string
  refreshKey?: number
}

function overlay(product: ImageryLayer, report: (status: ImageryStatus | undefined) => void) {
  let frames: Frames | null = null
  let previous: ImageryStatus | undefined
  let failure = false
  let opacity = product.defaultOpacity
  // Null means latest. Undefined means this layer is waiting for a master
  // timeline, so even if the metadata arrived first we must not draw it yet.
  let time: number | null | undefined
  let anchor: string[] = []
  let request: AbortController | undefined
  let refresh: ReturnType<typeof setTimeout> | undefined
  let revision: number | undefined
  let checking = false
  let generation = 0
  let map: MapLibreMap | null = null
  let renderer: ReturnType<typeof createRenderer> | null = null
  let detections: { time: number; controller: AbortController; result?: CellSet; failed?: boolean } | undefined
  let shownDetections: typeof detections

  function stopDetections() {
    detections?.controller.abort()
    detections = undefined
    shownDetections = undefined
  }

  function readDetections(time: number) {
    if (detections?.time === time) return detections
    detections?.controller.abort()
    if (shownDetections?.time === time) {
      // Returning to the currently painted polygons cancels the next WFS
      // read. Both the geometry and its cell readout are already here.
      detections = shownDetections
      return detections
    }
    const controller = new AbortController()
    detections = { time, controller }
    const timeout = setTimeout(() => controller.abort(), 45_000)
    void fetchCells(time, controller.signal)
      .then((result) => {
        if (detections?.controller === controller) detections.result = result
      })
      .catch(() => {
        if (detections?.controller === controller) detections.failed = true
      })
      .finally(() => {
        clearTimeout(timeout)
        if (detections?.controller === controller) updateStatus()
      })
    return detections
  }

  // Keep the requested time for the playhead. Captures, source notes, the
  // readout and the layer timestamp identify the scan on the map.
  function incomplete(resolved: ImageryStatus, state: 'loading' | 'error', message: string): ImageryStatus {
    const visible = renderer?.visible()
    const daily = product.source.service === 'gibs' && product.source.daily
    const stamp = visible && frameStamp(visible.frame.time, daily)
    return {
      ...resolved,
      state,
      shown: visible?.frame,
      cells: visible?.cells,
      message: !stamp
        ? message
        : state === 'error'
          ? `Frame failed · showing ${stamp}. Refresh to retry.`
          : `Loading · showing ${stamp}`,
    }
  }

  function status(): ImageryStatus {
    if (!frames) {
      if (failure)
        return {
          ...NO_FRAME,
          state: 'error',
          message: `${product.provider} did not return usable data. Refresh to retry.`,
        }
      return { ...NO_FRAME, state: 'loading', message: 'Checking frame times…' }
    }
    if (time === undefined) {
      stopDetections()
      renderer?.clear()
      return {
        ...NO_FRAME,
        times: frames.times,
        run: frames.run,
        state: 'unavailable',
        message: 'Waiting for the selected timeline. Use this layer’s timeline to view it independently.',
      }
    }
    const resolved = resolveFrame(product, frames, time, Date.now())
    if (resolved.time === null || !opacity) {
      stopDetections()
      renderer?.clear()
      return resolved
    }
    try {
      if (checking) {
        renderer?.hold(opacity)
        return incomplete(resolved, 'loading', 'Checking frame times…')
      }
      if (product.id === 'convective-cells') {
        const scan = readDetections(resolved.time)
        if (scan.failed) {
          renderer?.hold(opacity)
          return incomplete(resolved, 'error', 'Meteosat cells failed to load. Refresh to retry.')
        }
        if (!scan.result) {
          renderer?.hold(opacity)
          return incomplete(resolved, 'loading', 'Loading Meteosat detections…')
        }
        resolved.cells = scan.result.cells
        if (!scan.result.cells.length) resolved.message = 'No cells reported for this scan.'
      }
      const state = renderer?.render(frames, resolved.time, generation, opacity, anchor, detections?.result)
      if (state === 'outside') return { ...resolved, state: 'unavailable', message: 'Outside this layer’s coverage.' }
      if (state === 'error') return incomplete(resolved, state, 'Some tiles could not load. Refresh to retry.')
      if (state === 'loading') return incomplete(resolved, state, 'Loading frame…')
      if (detections?.result) shownDetections = detections
      return resolved
    } catch {
      renderer?.clear()
      return { ...resolved, state: 'error', message: 'The map could not draw this layer.' }
    }
  }

  function updateStatus() {
    const next = status()
    const date = next.shown?.time ?? next.time
    if (product.group === 'Land observations' && date !== null) {
      next.passAgeDays = Math.floor((Date.now() - date) / 86_400_000)
    }
    if (
      previous?.time === next.time &&
      previous.times === next.times &&
      previous.run === next.run &&
      previous.shown === next.shown &&
      previous.passAgeDays === next.passAgeDays &&
      previous.cells === next.cells &&
      previous.state === next.state &&
      previous.message === next.message &&
      previous.stale === next.stale
    )
      return
    previous = next
    report(next)
  }

  async function load() {
    clearTimeout(refresh)
    request?.abort()
    const controller = new AbortController()
    request = controller
    const timeout = setTimeout(() => controller.abort(), 60_000)
    try {
      const updated = await fetchFrames(product, controller.signal)
      if (request !== controller) return
      // HMS may revise the polygons without advancing the observation time.
      if (updated.plumes || checking || previous?.state === 'error') generation++
      frames = updated
      failure = false
    } catch {
      if (request !== controller) return
      stopDetections()
      renderer?.clear()
      failure = true
      frames = null
    } finally {
      clearTimeout(timeout)
    }
    checking = false
    updateStatus()
    const minutes = Math.min(30, Math.max(2, product.cadenceMinutes))
    refresh = setTimeout(load, minutes * 60_000)
  }

  return {
    initialTime() {
      return frames ? (resolveFrame(product, frames, null, Date.now()).time ?? undefined) : undefined
    },
    update(target: MapLibreMap | null, next: number, at: number | null | undefined, before: string[], key: number) {
      // Metadata may arrive before the map style loads. Keep that subscription
      // when the map mounts, instead of restarting large satellite requests.
      if (map !== target) {
        renderer?.dispose()
        map = target
        renderer = map ? createRenderer(map, product, updateStatus) : null
      }
      opacity = Math.max(0, Math.min(1, next))
      time = at
      anchor = before
      if (revision !== key) {
        revision = key
        stopDetections()
        checking = !!frames
        failure = false
        void load()
      }
      updateStatus()
    },
    dispose(deselected = false) {
      clearTimeout(refresh)
      stopDetections()
      request?.abort()
      request = undefined
      renderer?.dispose()
      if (deselected) report(undefined)
    },
  }
}

/** One subscription per visible product, retained while the clock or opacity changes. */
export function useImagery({ map, selection, time, clock, beforeId, refreshKey = 0 }: ImageryOptions): ImageryStatuses {
  const [statuses, setStatuses] = useState<ImageryStatuses>({})
  const registry = useRef(new Map<ImageryId, ReturnType<typeof overlay>>())
  const leader = clock && selection[clock] !== undefined ? clock : null
  const leaderTimes = leader ? statuses[leader]?.times : null
  // A sliding radar window can retire a scan while playback is paused. Match
  // the timeline's nearest still-published time after the next service refresh.
  const cursor = time !== null && leaderTimes?.length ? leaderTimes[closest(leaderTimes, time)] : time

  useEffect(() => {
    const layers = registry.current
    return () => {
      for (const layer of layers.values()) layer.dispose()
      layers.clear()
    }
  }, [])

  useEffect(() => {
    const layers = registry.current
    // A follower promoted to clock may have been unavailable at the previous
    // clock's time. Resolve the new clock from its own catalogue immediately,
    // avoiding a spurious blank or obsolete request for the other layers.
    const followerTime = !leader
      ? cursor
      : leaderTimes?.length
        ? (cursor ?? layers.get(leader)?.initialTime())
        : undefined
    const selected = (Object.keys(selection) as ImageryId[]).filter((id) => Number.isFinite(selection[id]))
    for (const [id, layer] of layers) {
      if (!selected.includes(id)) {
        layer.dispose(true)
        layers.delete(id)
      }
    }

    selected.forEach((id, index) => {
      const product = IMAGERY_LAYERS.find((layer) => layer.id === id)
      if (!product) return
      if (!layers.has(id)) {
        layers.set(
          id,
          overlay(product, (status) => setStatuses((current) => ({ ...current, [id]: status }))),
        )
      }
      // The newest overlays sit on top, even when services answer out of order.
      const anchors = selected.slice(index + 1).flatMap(imageryLayerIds)
      if (beforeId) anchors.push(beforeId)
      layers.get(id)?.update(map, selection[id]!, id === leader ? cursor : followerTime, anchors, refreshKey)
    })
  }, [map, selection, leader, cursor, leaderTimes, beforeId, refreshKey])

  return useMemo(
    () => Object.fromEntries(Object.entries(statuses).filter(([id]) => selection[id as ImageryId] !== undefined)),
    [selection, statuses],
  )
}
