import { useEffect, useRef, useState } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useWorkspace, useWorkspaceInteractions } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { onMapCoveredBottomChange } from '@pgmaps/geo-toolkit/map/map-resize'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { useMap } from '@/components/ui/map'
import {
  frameOnTerrain,
  framingDuration,
  sameCamera,
  type GroundPoint,
  type ScreenInsets,
  type TerrainCamera,
} from '@/lib/geo/terrainFraming'
import { watchVisibleMapArea } from './visibleMapArea'

export interface FramingSubject {
  /** Changes when something else is to be framed. */
  key: string
  points: readonly GroundPoint[]
  /** Null keeps the direction the map already faces. */
  bearing: number | null
  /** Tilt in 3D; a flat map is always seen from above. */
  pitch: number
  maxZoom?: number
}

/** A card opened this far is being read, not glanced past: leave the map behind it alone. */
const LEAST_CLEAR_HEIGHT = 160
/** The ground's height is only known where its tiles have landed, so a framing is checked this often after. */
const CORRECTIONS = 2
const MAX_PITCH_3D = 70

/** A camera event, and the number this hook puts on the moves that are its own. */
type Moved = { originalEvent?: Event; framing?: number }

const cameraOf = (map: maplibregl.Map): TerrainCamera => {
  const { lng, lat } = map.getCenter()
  return { center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
}

/**
 * Keeps what is chosen on a terrain map in view, and gives the old view back afterwards.
 *
 * - Choosing something frames it, uphill at the top, in the part of the map no panel covers.
 * - While nobody has moved the map it stays framed: a card growing, a sidebar opening and a
 *   switch between 2D and 3D all frame it again.
 * - Choosing nothing returns to the view from before the first choice, unless the person has moved
 *   the map since. (Sending them back then would undo what they just did.)
 * - In 2D the map lies flat and cannot be tilted; the terrain goes once the camera is overhead and
 *   comes back before it tilts, so neither switch shows the hill collapsing.
 *
 * Returns whether the terrain should be drawn.
 */
export function useTerrainFraming({
  home,
  subject,
  flat,
  exaggeration,
  margin,
}: {
  /** The view the map opens on and goes back to. */
  home: FramingSubject
  subject: FramingSubject | null
  flat: boolean
  exaggeration: number
  /** Clear space round the subject, on top of any panel. */
  margin: ScreenInsets
}): boolean {
  const { map, isLoaded } = useMap()
  const workspace = useWorkspace()
  const interactions = useWorkspaceInteractions()
  const reducedMotion = useReducedMotion()
  const [terrain, setTerrain] = useState(!flat)
  const latest = useRef({ home, subject, flat, exaggeration, margin, reducedMotion })
  useEffect(() => {
    latest.current = { home, subject, flat, exaggeration, margin, reducedMotion }
  })
  const controls = useRef<{ show: () => void; refit: () => void } | null>(null)

  useEffect(() => {
    if (!map || !isLoaded) return
    const root = workspace?.root
    let following = true
    let opened = false
    let current: string | null = null
    /** What closing goes back to; null is the home view. */
    let before: TerrainCamera | null = null
    let token = 0
    let frame = 0
    let corrections = 0
    let foreignStart: TerrainCamera | null = null

    const goal = (what: FramingSubject): TerrainCamera | null => {
      const now = latest.current
      const container = map.getContainer()
      const covered = area.insets()
      const width = container.clientWidth
      const height = container.clientHeight
      const { top = 0, right = 0, bottom = 0, left = 0 } = map.getPadding()
      if (height - covered.top - Math.max(bottom, covered.bottom) < LEAST_CLEAR_HEIGHT && opened) return null
      return frameOnTerrain(
        what.points,
        { bearing: what.bearing ?? map.getBearing(), pitch: now.flat ? 0 : what.pitch },
        {
          width,
          height,
          padding: { top, right, bottom, left },
          // A docked pane (the table) is the map's own padding; a sheet or card lies over it.
          insets: {
            top: Math.max(top, covered.top) + now.margin.top,
            right: Math.max(right, covered.right) + now.margin.right,
            bottom: Math.max(bottom, covered.bottom) + now.margin.bottom,
            left: Math.max(left, covered.left) + now.margin.left,
          },
          exaggeration: now.flat ? 0 : now.exaggeration,
          minZoom: map.getMinZoom(),
          maxZoom: Math.min(map.getMaxZoom(), what.maxZoom ?? Infinity),
          // MapLibre answers 0 where no height has loaded, which no ski hill is.
          groundHeight: (lng, lat) => (map.getTerrain() && map.queryTerrainElevation([lng, lat])) || null,
        },
      )
    }

    const settle = () => {
      if (latest.current.flat) {
        map.setMaxPitch(0)
        setTerrain(false)
      }
    }

    const move = (to: TerrainCamera, quick = false) => {
      const from = cameraOf(map)
      if (sameCamera(from, to)) {
        settle()
        return
      }
      token += 1
      const duration =
        !opened || latest.current.reducedMotion
          ? 0
          : quick
            ? 250
            : framingDuration(from, to, map.getContainer().clientWidth)
      map.easeTo({ ...to, duration, essential: true }, { framing: token })
    }

    const frameNow = (quick = false) => {
      const to = goal(latest.current.subject ?? latest.current.home)
      if (to) move(to, quick)
      opened = true
    }

    const show = () => {
      const { subject: next, flat: level } = latest.current
      if (!level) {
        map.setMaxPitch(MAX_PITCH_3D)
        setTerrain(true)
      }
      const key = next?.key ?? null
      corrections = 0
      if (key !== null && current === null) before = following ? null : cameraOf(map)
      const closing = key === null && current !== null
      const changed = key !== current
      current = key
      if (closing && !following) return
      if (closing && before) {
        following = false
        move({ ...before, pitch: level ? 0 : before.pitch })
        return
      }
      if (changed || following) {
        following = true
        frameNow()
      } else if (level) {
        // Moved by hand: keep the place and only lie flat.
        move({ ...cameraOf(map), pitch: 0 })
      } else {
        move({ ...cameraOf(map), pitch: (next ?? latest.current.home).pitch })
      }
    }

    const refit = () => {
      if (!following || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (following) frameNow()
      })
    }

    const area = watchVisibleMapArea(map, root, interactions, refit)

    const onStart = (event: Moved) => {
      if (event.originalEvent) following = false
      else if (event.framing === undefined) foreignStart = cameraOf(map)
    }
    const onEnd = (event: Moved) => {
      if (event.framing === undefined) {
        // A button, a key or another tool moved the map. A resize ends here too, having moved nothing.
        if (foreignStart && !sameCamera(foreignStart, cameraOf(map))) following = false
        foreignStart = null
        return
      }
      if (event.framing !== token) return
      settle()
      map.once('idle', () => {
        if (event.framing !== token || !following || corrections >= CORRECTIONS || map.isMoving()) return
        const to = goal(latest.current.subject ?? latest.current.home)
        if (!to || sameCamera(cameraOf(map), to, 5)) return
        corrections += 1
        move(to, true)
      })
    }
    const stopPane = onMapCoveredBottomChange(map, refit)
    map.on('movestart', onStart)
    map.on('moveend', onEnd)
    controls.current = { show, refit }
    show()
    return () => {
      controls.current = null
      cancelAnimationFrame(frame)
      area.stop()
      stopPane()
      map.off('movestart', onStart)
      map.off('moveend', onEnd)
    }
  }, [map, isLoaded, workspace?.root, interactions])

  const key = subject?.key ?? null
  useEffect(() => {
    controls.current?.show()
  }, [key, flat])

  return terrain
}
