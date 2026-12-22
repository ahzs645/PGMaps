import { createTreeLayer as createPreviewLayer } from '@/lib/forestry/treeLayer'
import { buildImpostorAtlas as previewAtlas } from '@/lib/forestry/impostor'
import { simulateStand, silhouetteFor, type ForestScenario } from '@/lib/forestry/forestSimulation'
import { roadsideObservations } from './roadsideObservations'
/** Stable geographic forest tiles, grown progressively against a fixed DEM. */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useMap } from '@/components/ui/map'
import {
  TREE_DRAWING_IDS,
  coniferMesh,
  treeDrawing,
  inViewingGap,
  viewingGapFor,
  type TreeInstance,
  type ViewingGapTarget,
} from './forest'
import { loadTreeCards } from './compiledTreeCards'
import { TREE_DRAWINGS, buildImpostorAtlas, drawingPalette } from './impostor'
import { BAKED_VARIANTS, bakeClumpAtlas, bakedImpostorAtlas, bakedTreeMesh } from './impostorBake'
import { FIXED_TREE_SUN, createTreeLayer } from './treeLayer'
import { forestPatchBatch } from './forestPatchBatches'
import { withBurntStands, type BurntStands } from './burntStands'
import { withMeasuredTones } from './treeTones'
import { detailedCrownBase } from './treeGeometry'
import { SHADOW_REACH_METERS, createTreeShadowLayer } from './treeShadows'
import { debrisMesh, felledTreeMesh, logMesh, placeDebris, snagMesh, stumpMesh } from './harvestedGround'

/**
 * Canopy tiles begin this far from the eye and are fully drawn by the second distance, metres.
 * Nearer than that the standing cards close a stand by themselves and a tile would read as a
 * plate; farther, the rows of cards open up and the hillside between them showed floor.
 */
const CANOPY_TILE_FADE: [number, number] = [900, 1800]
/**
 * How far a far card runs on below its stem's foot, metres. MapLibre draws distant ground from
 * coarser elevation than the stems are stood on: a summit 3.6 km off was drawn about 30 m lower
 * than its trees' feet (Purden Lake, November 2026), which left a row of them in the sky.
 */
const FAR_CARD_SKIRT_METERS = 45

/** Slash and stumps are drawn this far out; past it a pile is under a pixel. */
const DEBRIS_REACH_METERS = 600

/**
 * How long the view must hold still before the nearest stems are drawn in
 * detail. Moving, every stem is a card and the frame stays cheap; stopped,
 * one heavier frame is worth drawing.
 */
export const DETAIL_SETTLE_MS = 450
/**
 * Detailed stems hand over to cards at the detail radius, cleanly: both draw
 * the same stem at the same size, and a dithered overlap speckled the crowns.
 */
const DETAIL_BLEND_METERS = 0
import {
  canopyRange,
  canopyTileMeters,
  forestBands,
  forestPatches,
  growForestPatch,
  isFarBand,
  harvestChangeBoxes,
  orderForestPatches,
  patchUnchangedBy,
  type LngLatBox,
} from './forestPatches'
import { DRIVE_FOREST_CONTEXT_METERS } from './driveForestTerrain'
import { haversineMeters } from './visibility'
import type { ForestBackground } from './driveForestTerrain'
import type { ForestConfiguration } from './forestConfiguration'

export type ForestStatus = {
  configuration?: ForestConfiguration
  ready?: boolean
  nearbyReady?: boolean
  totalPatches?: number
  reusedPatches?: number
  treeCount: number
  trianglesPerTree: number
  error: string | null
  nearTreeCount?: number
  patchCount?: number
  coverageMeters?: number
  inventoryStandCount?: number
  /** Stems drawn in detail when the view holds still (0 with detail off). */
  detailTreeCount?: number
  /**
   * The background band (*Distant trees*) is asked for and its read has not come or failed yet: the stand is not
   * `ready` meanwhile, so a saved view is never taken with the distant trees in one of its pictures and not another.
   */
  backgroundPending?: boolean
}
export type { ForestConfiguration } from './forestConfiguration'
export type ForestOverlayProps = {
  scenario?: ForestScenario
  active: boolean
  configuration: ForestConfiguration
  centre: { lng: number; lat: number } | null
  /** A block to keep a viewing gap open toward, or an arrow to keep it open along, from wherever the eye is. */
  gapTarget?: ViewingGapTarget | null
  /**
   * Where the camera stands now, written by the drive camera every frame (`DriveCamera`'s `liveEye`). `centre` is
   * the page's eye, rounded to about 10 m so it re-renders nothing as the camera moves: good enough to grow patches
   * round, but a viewing gap opened from it started up to 10 m beside the camera and left the stems in front of the
   * lens standing. Read each frame for the gap and the distance bands; ignored when it is not near `centre`.
   */
  liveEye?: RefObject<{ lng: number; lat: number } | null>
  terrainMessage?: string | null
  /**
   * Where the trees' light comes from: a unit vector in the mercator frame (x east, y south, z up).
   * Null or absent is the page's fixed late-morning light. Read each frame, so changing the hour
   * never regrows the stand. Display only: light changes no pixel a tree covers.
   */
  sun?: readonly [number, number, number] | null
  /**
   * The nearest stems lay a shadow on the ground, away from the light (`treeShadows.ts`). Read each
   * frame. Display only: a shadow is drawn before the trees and covers no part of one.
   */
  shadows?: boolean
  /**
   * The trees a recent fire killed, drawn in dead wood (`burntStands.ts`); null or absent draws every tree alive. Read
   * each frame, never part of `configuration`: it colours the stems already placed and regrows nothing. Display only.
   */
  burnt?: BurntStands | null
  /** Each species at the brightness satellite images give it against the others (`treeTones.ts`). Read live, as `burnt`. */
  measuredTones?: boolean
  onStatus?: (status: ForestStatus) => void
  /**
   * Placed patches kept by the caller, so an overlay remounted with its map (the road view's map
   * mounts only while it is open) reuses the stand it already placed. Make a new one whenever
   * `configuration` changes; without it the overlay keeps its own.
   */
  patches?: Map<string, TreeInstance[]>
  /**
   * The background band's ground and inventory, once its read has come (`forestBackground`). Read each frame, never
   * part of `configuration`: its arrival grows the background band's patches and nothing else, and the stand already
   * drawn stays drawn. Null or absent until then.
   */
  background?: ForestBackground | null
  /** The background band's read is still out (`useDriveTerrain`'s `forestContextLoading`). Read each frame. */
  backgroundPending?: boolean
  /**
   * The other harvest phase's placed patches and the ground where the two phases differ (`harvestChangeBoxes`): a patch
   * that ground does not reach is taken from them rather than grown (`patchUnchangedBy`), so switching *Before harvest*
   * / *After harvest* grows only the patches round the blocks. Read as patches are grown.
   */
  carry?: { patches: Map<string, TreeInstance[]>; changed: LngLatBox[] } | null
}
const LAYER_ID = 'forestry-trees'
/** The camera's own place counts only this near the page's rounded eye; farther, it is left from another stand. */
const LIVE_EYE_REACH_METERS = 100
/** A viewing gap to the nearest degree and 5 m: the shadows are laid again when it moves that much. */
const gapKeyOf = (gap: { bearingDegrees: number; halfAngleDegrees: number; lengthMeters: number } | null) =>
  gap ? `${Math.round(gap.bearingDegrees)},${Math.round(gap.halfAngleDegrees)},${Math.round(gap.lengthMeters / 5)}` : ''
/** How often a whole stand looks at the eye again, ms: no frame is asked for while nothing moves. */
const FOREST_IDLE_POLL_MS = 200

export function ForestOverlay(props: ForestOverlayProps) {
  const { map, isLoaded } = useMap()
  const eyeRef = useRef(props.centre)
  const statusRef = useRef(props.onStatus)
  eyeRef.current = props.centre
  const liveEyeRef = useRef(props.liveEye)
  liveEyeRef.current = props.liveEye
  // Where the camera stands, for each frame: its own place where the drive camera reports one near the page's eye.
  const cameraEye = () => {
    const centre = eyeRef.current
    const live = liveEyeRef.current?.current
    return live && centre && haversineMeters(live, centre) < LIVE_EYE_REACH_METERS ? live : centre
  }
  // Read each frame, so the gap follows the eye without regrowing the stand.
  const gapTargetRef = useRef(props.gapTarget ?? null)
  gapTargetRef.current = props.gapTarget ?? null
  const sunRef = useRef(props.sun ?? null)
  sunRef.current = props.sun ?? null
  const shadowsRef = useRef(props.shadows ?? false)
  shadowsRef.current = props.shadows ?? false
  const burntRef = useRef(props.burnt ?? null)
  burntRef.current = props.burnt ?? null
  const tonesRef = useRef(false)
  tonesRef.current = props.measuredTones ?? false
  const backgroundRef = useRef(props.background ?? null)
  backgroundRef.current = props.background ?? null
  const carryRef = useRef(props.carry ?? null)
  carryRef.current = props.carry ?? null
  const backgroundPendingRef = useRef(props.backgroundPending ?? false)
  backgroundPendingRef.current = props.backgroundPending ?? false
  statusRef.current = props.onStatus
  const { active, configuration, terrainMessage, scenario } = props
  const previewActive = !!scenario
  const scenarioRef = useRef(scenario)
  scenarioRef.current = scenario
  // The stand is grown round the eye, so it starts once there is one. Without this in the effect's dependencies, a
  // road view that opened before its camera was placed (a view of interest's capture standing at a new place) never
  // grew a stand: its status stayed "not ready" and the capture timed out after two minutes waiting for timber.
  const hasEye = !!props.centre
  const {
    anchorLatitude: sceneLatitude,
    stands,
    clearings,
    openings,
    thinnings,
    treated,
    standHeightMeters,
    inventory,
    style = 'hybrid',
    look = 'flat',
    detailRadiusMeters = 0,
    farRadiusMeters = 3500,
    elevation,
  } = configuration
  // Placement and readiness share an identity. A source/geometry change must
  // invalidate readiness during render, before the replacement effect runs.
  const ownPatches = useMemo(() => ({ configuration, tiles: new Map<string, TreeInstance[]>() }), [configuration]).tiles
  const patches = props.patches ?? ownPatches
  // What the harvest phase changes: the cut ground, what a prescription leaves and the placements grown on them. Read
  // by the stand through a ref, never a dependency of its effect: *Before harvest* / *After harvest* swaps the patches
  // the blocks reach in place, and the layers, their programs and atlases stay as they are. Rebuilding the whole stand
  // for a phase switch was one of the three costly steps of the road view's crash with a district plan.
  const harvestNow = useMemo(
    () => ({ configuration, patches, clearings, openings, thinnings, treated }),
    [configuration, patches, clearings, openings, thinnings, treated],
  )
  const harvestRef = useRef(harvestNow)
  harvestRef.current = harvestNow
  // The baked cards take about two seconds to make the first time, a drawing at a time between
  // frames; until they are ready the stand is drawn from the silhouettes, then drawn again.
  const [bakedTrees, setBakedTrees] = useState(bakedImpostorAtlas)
  useEffect(() => {
    if (style !== 'baked' || bakedTrees) return
    let cancelled = false
    void loadTreeCards().then((made) => {
      if (!cancelled) setBakedTrees(made)
    })
    return () => {
      cancelled = true
    }
  }, [style, bakedTrees])
  const baked = style === 'baked' && !!bakedTrees
  const atlas = useMemo(
    () => (baked ? (bakedTrees ?? undefined) : style !== 'solid' ? buildImpostorAtlas() : undefined),
    [style, baked, bakedTrees],
  )
  const clumpAtlas = useMemo(
    () => (baked ? bakeClumpAtlas() : style !== 'solid' ? buildImpostorAtlas(128, 'clump') : undefined),
    [style, baked],
  )
  useEffect(() => {
    if (!active || !isLoaded || !map) return
    if (!elevation) {
      statusRef.current?.({
        configuration: harvestRef.current.configuration,
        treeCount: 0,
        trianglesPerTree: 0,
        error: terrainMessage ?? 'Loading preview terrain…',
      })
      return
    }
    statusRef.current?.({
      configuration: harvestRef.current.configuration,
      treeCount: 0,
      trianglesPerTree: 0,
      error: null,
      ready: false,
    })
    const initialEye = eyeRef.current
    if (!initialEye) return
    let harvest = harvestRef.current
    const anchorLatitude = sceneLatitude ?? initialEye.lat
    const bands = forestBands(farRadiusMeters, DRIVE_FOREST_CONTEXT_METERS)
    const coreBands = bands.filter((band) => !band.background)
    // The background band counts once its read has come.
    let background: ForestBackground | null = backgroundRef.current
    let backgroundPending = backgroundPendingRef.current
    const coverageOf = () => (background ? bands : coreBands).at(-1)!.far
    let coverageMeters = coverageOf()
    // Coarse bands draw clumps of trees per card, not one stretched tree.
    const clumpBand = (i: number) => isFarBand(bands[i])
    // Substitute only the individual foreground stems. Keep the current road
    // renderer's clumps, harvest debris, terrain and distance fades in place.
    const preview = previewActive
      ? createPreviewLayer(LAYER_ID + '-treegen', {
          style: 'generated',
          detailSource: 'inventory',
          atlas: previewAtlas(),
          crossedCards: 3,
          range: canopyRange(bands, 0),
        })
      : null
    const distantLayers = bands.map((_, i) =>
      createTreeLayer(`${LAYER_ID}-${i}`, {
        style: style === 'solid' ? 'solid' : 'billboard',
        atlas: clumpBand(i) ? clumpAtlas : atlas,
        clumps: style !== 'solid' && clumpBand(i),
        mesh: style === 'solid' ? coniferMesh() : undefined,
        // Single-tree cards know the crown base they were made with: a drawn one its silhouette's, a
        // baked one its mesh's. Clumps and the plain cone do not.
        crownBaseOf:
          style !== 'solid' && !clumpBand(i)
            ? (drawing) => (baked ? detailedCrownBase(drawing) : TREE_DRAWINGS[drawing].crownBase)
            : undefined,
        // A baked card is the tree from where the eye stands: one card, facing it. A drawn
        // silhouette is one face, so near stems stand as crossed planes instead.
        crossedCards: baked
          ? undefined
          : i === 0
            ? style === 'hybrid' || style === 'baked'
              ? 3
              : 2
            : i === 1
              ? 2
              : undefined,
        range: canopyRange(bands, i),
        look,
        // A far stem stands for many: it also lays its canopy over its own ground, is lit by the
        // hill it stands on, and runs on below its foot.
        ...(style !== 'solid' && clumpBand(i)
          ? {
              canopyTileMeters: canopyTileMeters(bands[i]),
              tileFade: CANOPY_TILE_FADE,
              skirtMeters: FAR_CARD_SKIRT_METERS,
              hillLight: true,
            }
          : {}),
      }),
    )
    // One representation for every foreground stem while the view moves.
    // Held still, the stems nearest the eye are drawn again as detailed meshes
    // — the same stems, at the same positions, heights and crown widths — and
    // the cards step back from that ring. A second representation only near
    // the eye once changed the stand's shape; this one replaces like for like,
    // and only for the still frame.
    // One mesh for each drawing and variant: the tree a baked card is taken from, so the stem
    // that stops is the stem that was moving. Foliage as cut-out boughs, coloured as its card is.
    const detailKinds =
      !preview && detailRadiusMeters > 0 && style !== 'solid'
        ? TREE_DRAWING_IDS.flatMap((drawing) =>
            Array.from({ length: BAKED_VARIANTS }, (_, variant) => ({ drawing, variant })),
          )
        : []
    const detailLayers = detailKinds.map(({ drawing, variant }) =>
      createTreeLayer(`${LAYER_ID}-detail-${drawing}-${variant}`, {
        style: 'solid',
        mesh: bakedTreeMesh(drawing, variant),
        palette: drawingPalette(drawing),
        crownBaseOf: detailedCrownBase,
        range: [-2, -1, detailRadiusMeters - DETAIL_BLEND_METERS, detailRadiusMeters + 0.01],
        look,
      }),
    )
    // Slash and stumps on cut ground near enough to see them. Made whether or not this phase cuts any, so switching
    // to a phase that does fills it rather than rebuilding the stand.
    const debrisLayer = createTreeLayer(`${LAYER_ID}-debris`, {
      style: 'solid',
      mesh: debrisMesh(1),
      range: [-2, -1, DEBRIS_REACH_METERS - 50, DEBRIS_REACH_METERS],
      look,
    })
    const debrisCache = new Map<string, TreeInstance[]>()
    // A prescription's stumps, felled trees and logs: placed once, they do not follow the eye's patches. One layer of
    // each kind always, filled for the phase shown (`setTreated`), empty before harvest.
    const treatedLayers = (
      [
        ['stump', stumpMesh(), false],
        ['felled', felledTreeMesh(), true],
        ['log', logMesh(), true],
        ['snag', snagMesh(), false],
      ] as const
    ).map(([kind, mesh, headings]) => ({
      kind,
      layer: createTreeLayer(`${LAYER_ID}-treated-${kind}`, {
        style: 'solid',
        mesh,
        headings,
        range: [-2, -1, DEBRIS_REACH_METERS - 50, DEBRIS_REACH_METERS],
        look,
      }),
    }))
    const setTreated = (treated: ForestConfiguration['treated']) => {
      for (const { kind, layer } of treatedLayers)
        layer.setTrees(
          (treated?.[kind] ?? []).flatMap((stem) => {
            const height = elevation.elevationAt(stem.lng, stem.lat)
            return Number.isFinite(height) ? [{ ...stem, elevationMeters: height }] : []
          }),
        )
    }
    setTreated(harvest.treated)
    const layers = [...distantLayers, debrisLayer, ...treatedLayers.map(({ layer }) => layer), ...detailLayers]
    const shadowLayer = createTreeShadowLayer()
    let lastMatrix: ArrayLike<number> | null = null
    let movedAt = performance.now()
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    let detailCount = 0
    let settledAnchor: { lng: number; lat: number } | null = null
    let nearCount = 0,
      patchCount = 0,
      count = 0
    const wrapper = {
      id: LAYER_ID,
      type: 'custom' as const,
      renderingMode: '3d' as const,
      onAdd: (host: unknown, gl: WebGLRenderingContext | WebGL2RenderingContext) => {
        layers.forEach((layer) => layer.onAdd(host, gl))
        preview?.onAdd(host, gl)
        shadowLayer.onAdd(host, gl)
      },
      onRemove: () => {
        layers.forEach((layer) => layer.onRemove())
        preview?.onRemove()
        shadowLayer.onRemove()
      },
      render: (
        gl: WebGLRenderingContext | WebGL2RenderingContext,
        args: Parameters<(typeof layers)[0]['render']>[1],
      ) => {
        const eye = cameraEye()
        if (eye) {
          for (const layer of layers) layer.setSun(sunRef.current)
          // Shadows first: they lie on the ground, and every stem is drawn over them.
          if (shadowsRef.current) {
            shadowLayer.setEye(eye)
            shadowLayer.render(gl, args)
          }
          const target = gapTargetRef.current
          const gap = target ? viewingGapFor(eye, target) : null
          if (target && gapKeyOf(gap) !== shadowGapKey) refreshShadows(nearestTrees)
          // Moving or still, read off the matrix the frame is drawn with: a
          // turn of the head counts as moving as much as a step does.
          const matrix = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
          const now = performance.now()
          if (matrix && (!lastMatrix || Array.from(matrix).some((value, i) => value !== lastMatrix![i]))) {
            lastMatrix = Array.from(matrix)
            movedAt = now
            if (detailLayers.length > 0) {
              if (settleTimer) clearTimeout(settleTimer)
              // One more frame once the view has settled, to draw the detail.
              settleTimer = setTimeout(() => {
                settleTimer = null
                map.triggerRepaint()
              }, DETAIL_SETTLE_MS + 20)
            }
          }
          const still = detailLayers.length > 0 && detailCount > 0 && now - movedAt >= DETAIL_SETTLE_MS
          // The eye's own height, for the canopy tiles: seen from a hill above, a stand opens up.
          const eyeGround = elevation.elevationAt(eye.lng, eye.lat)
          const placedEye = Number.isFinite(eyeGround) ? { ...eye, altitudeMeters: eyeGround + 1.6 } : eye
          if (preview) {
            preview.setEye(placedEye)
            preview.setGap(gap)
            preview.render(gl, args)
          }
          for (const layer of distantLayers) {
            if (preview && layer === distantLayers[0]) continue
            layer.setEye(placedEye)
            layer.setGap(gap)
            layer.setNearCut(still ? detailRadiusMeters - DETAIL_BLEND_METERS : 0)
            layer.render(gl, args)
          }
          debrisLayer.setEye(eye)
          debrisLayer.render(gl, args)
          for (const { layer } of treatedLayers) {
            layer.setEye(eye)
            layer.render(gl, args)
          }
          if (still) {
            for (const layer of detailLayers) {
              layer.setEye(eye)
              layer.setGap(gap)
              layer.render(gl, args)
            }
          }
        }
      },
      /** True when the last frame drew the nearest stems in detail. */
      get detailShown() {
        return detailLayers.length > 0 && detailCount > 0 && performance.now() - movedAt >= DETAIL_SETTLE_MS
      },
      // Read-only diagnostics also let browser checks catch accidental close LODs.
      get distanceRanges() {
        return (background || backgroundPending ? bands : coreBands).map((_, i) => canopyRange(bands, i))
      },
      get renderLayerCount() {
        return layers.length
      },
      /** True once the stand is drawn from cards baked off the detailed meshes, not the silhouettes. */
      get bakedCards() {
        return baked
      },
      get treeCount() {
        return count
      },
      get nearTreeCount() {
        return nearCount
      },
      get detailTreeCount() {
        return detailCount
      },
      get reusedPatches() {
        return reusedPatches
      },
      get patchCount() {
        return patchCount
      },
      /** Anchor of the last complete upload. A seek can move the camera before the next forest tick. */
      get settledAnchor() {
        return settledAnchor && { lng: settledAnchor.lng, lat: settledAnchor.lat }
      },
      get coverageMeters() {
        return coverageMeters
      },
      get treeGenPreview() {
        return preview && { state: preview.detailState, trees: preview.treeCount, snags: preview.snagCount }
      },
      get error() {
        return preview?.error ?? layers.find((layer) => layer.error)?.error ?? null
      },
    }
    map.addLayer(wrapper as never)
    let cache = harvest.patches
    const uploaded = bands.map(() => forestPatchBatch<TreeInstance>(undefined, new Map()))
    let uploadedDebris = forestPatchBatch<TreeInstance>(undefined, new Map())
    let lastEye = initialEye,
      disposed = false,
      frame = 0,
      dirty = true,
      lastUpload = -Infinity
    let wanted = forestPatches(initialEye, bands, anchorLatitude, background?.key ?? null)
    let loadedHeading: number | undefined
    let loadedFieldOfView: number | undefined
    const wantedKeys = new Set(wanted.map((patch) => patch.key))
    for (const key of cache.keys()) if (!wantedKeys.has(key)) cache.delete(key)
    const reusedPatches = cache.size
    // The stems nearest the eye, by species, for the detailed layers. Kept
    // with the eye as it moves, independent of the patch bands.
    let detailEye = initialEye
    let detailKeys = ''
    const refreshDetail = (nearest: TreeInstance[]) => {
      if (detailLayers.length === 0) return
      const within = nearest.filter((tree) => haversineMeters(detailEye, tree) < detailRadiusMeters)
      const key = `${within.length}:${detailEye.lng.toFixed(5)},${detailEye.lat.toFixed(5)}`
      if (key === detailKeys) return
      detailKeys = key
      detailCount = within.length
      detailKinds.forEach(({ drawing, variant }, index) =>
        detailLayers[index].setTrees(
          within.filter(
            (tree) => treeDrawing(tree.species, tree.form) === drawing && tree.variant % BAKED_VARIANTS === variant,
          ),
        ),
      )
    }
    let nearestTrees: TreeInstance[] = []
    // The gap the shadows were last laid for, so a gap that moves with the camera lays them again.
    let shadowGapKey = ''
    // The stems near enough to lay a shadow, laid again when the eye has moved or the light has.
    let shadowKey = ''
    const refreshShadows = (nearest: TreeInstance[]) => {
      if (!shadowsRef.current) return
      const sun = sunRef.current ?? FIXED_TREE_SUN
      // A stem the viewing gap leaves undrawn lays no shadow either: a wedge of bare ground under
      // the shadows of the trees taken out of it was a black band across the foreground. The gap is
      // the one the trees are drawn with: from the camera, by the same rule (`inViewingGap`).
      const target = gapTargetRef.current
      const eye = cameraEye() ?? detailEye
      const gap = target ? viewingGapFor(eye, target) : null
      shadowGapKey = gapKeyOf(gap)
      const eastPerDegree = 111_320 * Math.cos((eye.lat * Math.PI) / 180)
      const within = nearest.filter((tree) => {
        const east = (tree.lng - eye.lng) * eastPerDegree
        const north = (tree.lat - eye.lat) * 111_320
        if (Math.hypot(east, north) >= SHADOW_REACH_METERS) return false
        return !gap || !inViewingGap(gap, east, north, (tree.heightMeters * tree.slenderness) / 2)
      })
      const key = `${within.length}:${eye.lng.toFixed(5)},${eye.lat.toFixed(5)}:${sun.join(',')}:${shadowGapKey}`
      if (key === shadowKey) return
      shadowKey = key
      shadowLayer.setTrees(within, sun, elevation)
    }
    // A change of species or risk only updates the near instances. Keep the
    // original patches, atlas and GPU programs alive across those edits.
    let appliedScenario = scenarioRef.current
    const updatePreview = (trees: TreeInstance[]) => {
      if (!preview) return
      appliedScenario = scenarioRef.current
      const stems = trees.map((tree) => {
        // Cottonwood has no regional mesh. Use the broadleaf proxy only in the preview.
        const drawing = tree.inventoryModel ?? (tree.species === 'cottonwood' ? 'aspen' : tree.species)
        return { ...tree, drawing, species: silhouetteFor(drawing) }
      })
      preview.setTrees(simulateStand(stems, appliedScenario, roadsideObservations))
    }
    // The placed patches are shared between phases and kept across mounts, so what burnt is coloured on the way to the
    // layers, once a patch: the same array back each time keeps its upload buffer.
    let burnt = burntRef.current
    let tones = tonesRef.current
    let coloured = new WeakMap<TreeInstance[], TreeInstance[]>()
    const asDrawn = (trees: TreeInstance[]) => {
      if (!burnt && !tones) return trees
      let drawn = coloured.get(trees)
      if (!drawn) {
        drawn = withBurntStands(trees, burnt)
        if (tones) drawn = withMeasuredTones(drawn)
        coloured.set(trees, drawn)
      }
      return drawn
    }
    const upload = () => {
      const groups = bands.map(() => new Map<string, TreeInstance[]>())
      const debrisGroups = new Map<string, TreeInstance[]>()
      for (const patch of wanted) {
        const trees = cache.get(patch.key)
        if (trees?.length) groups[patch.band].set(patch.key, asDrawn(trees))
        const debris = debrisCache.get(patch.key)
        if (debris?.length) debrisGroups.set(patch.key, debris)
      }
      const debrisBatch = forestPatchBatch(uploadedDebris, debrisGroups)
      if (debrisBatch !== uploadedDebris) {
        debrisLayer.setTrees(debrisBatch.items)
        uploadedDebris = debrisBatch
      }
      count = 0
      groups.forEach((parts, i) => {
        const batch = forestPatchBatch(uploaded[i], parts)
        if (batch !== uploaded[i]) {
          if (i === 0 && preview) updatePreview(batch.items)
          else distantLayers[i].setTrees(batch.items)
          uploaded[i] = batch
        }
        count += batch.items.length
      })
      nearestTrees = uploaded[0].items
      refreshDetail(nearestTrees)
      refreshShadows(nearestTrees)
      const close = nearestTrees.filter((tree) => haversineMeters(lastEye, tree) < 180)
      nearCount = style === 'hybrid' || style === 'baked' ? close.length : 0
      patchCount = cache.size
      const ready = cache.size === wanted.length && !backgroundPending
      settledAnchor = ready ? lastEye : null
      const triangles = layers.reduce((sum, layer) => sum + layer.treeCount * layer.trianglesPerTree, 0)
      statusRef.current?.({
        configuration: harvest.configuration,
        treeCount: count,
        ready,
        backgroundPending,
        nearbyReady: wanted.filter((patch) => patch.band <= 1).every((patch) => cache.has(patch.key)),
        totalPatches: wanted.length,
        reusedPatches,
        nearTreeCount: nearCount,
        patchCount,
        coverageMeters,
        inventoryStandCount: inventory?.length ?? 0,
        detailTreeCount: detailCount,
        trianglesPerTree: count ? Math.ceil(triangles / count) : 0,
        error: wrapper.error ?? terrainMessage ?? null,
      })
      map.triggerRepaint()
    }
    const needsDebrisFor = (patch: (typeof wanted)[number]) =>
      !!harvest.openings?.length && bands[patch.band].near < DEBRIS_REACH_METERS && !debrisCache.has(patch.key)
    // The harvest phase changed: keep every patch the cut ground does not reach (it places exactly the same stems in
    // both phases, `patchUnchangedBy`), and grow again only those round the blocks.
    const swapHarvest = (next: typeof harvest) => {
      const changed = harvestChangeBoxes(
        { clearings: harvest.clearings, openings: harvest.openings ?? [], thinnings: harvest.thinnings ?? [] },
        { clearings: next.clearings, openings: next.openings ?? [], thinnings: next.thinnings ?? [] },
      )
      const unchanged = (patch: (typeof wanted)[number]) => patchUnchangedBy(patch, bands[patch.band], changed)
      if (next.patches !== cache) {
        for (const patch of wanted) {
          const kept = cache.get(patch.key)
          if (kept && !next.patches.has(patch.key) && unchanged(patch)) next.patches.set(patch.key, kept)
        }
        cache = next.patches
        const keys = new Set(wanted.map((patch) => patch.key))
        for (const key of cache.keys()) if (!keys.has(key)) cache.delete(key)
      } else {
        for (const patch of wanted) if (!unchanged(patch)) cache.delete(patch.key)
      }
      for (const patch of wanted) if (!unchanged(patch)) debrisCache.delete(patch.key)
      if (next.treated !== harvest.treated) setTreated(next.treated)
      harvest = next
      dirty = true
    }
    const tick = (time: number) => {
      if (disposed) return
      if (preview && scenarioRef.current !== appliedScenario) {
        updatePreview(nearestTrees)
        map.triggerRepaint()
      }
      const nextHarvest = harvestRef.current
      if (nextHarvest !== harvest) {
        if (
          nextHarvest.patches !== cache ||
          nextHarvest.clearings !== harvest.clearings ||
          nextHarvest.openings !== harvest.openings ||
          nextHarvest.thinnings !== harvest.thinnings ||
          nextHarvest.treated !== harvest.treated
        )
          swapHarvest(nextHarvest)
        // Otherwise only the configuration's identity moved (a new object for the same stand): report under it.
        else {
          harvest = nextHarvest
          dirty = true
        }
      }
      if (burntRef.current !== burnt || tonesRef.current !== tones) {
        burnt = burntRef.current
        tones = tonesRef.current
        coloured = new WeakMap()
        // The nearest stems are drawn from their own list: let it be made again though the same stems are in it.
        detailKeys = ''
        dirty = true
      }
      const eye = eyeRef.current
      // Keep a preloaded guard outside the visible bands before moving the
      // membership anchor. Existing foreground stems never change representation.
      // The detail ring follows the eye more closely than the patch bands do.
      if (eye && haversineMeters(detailEye, eye) > 10) {
        detailEye = eye
        refreshDetail(nearestTrees)
      }
      // Its own key says whether anything changed: the eye, the light, or shadows switched on.
      refreshShadows(nearestTrees)
      // The background's read came (or went): only the background band's patches join or leave.
      const nextBackground = backgroundRef.current
      const backgroundChanged = nextBackground !== background
      if (backgroundChanged) {
        background = nextBackground
        coverageMeters = coverageOf()
      }
      const nextPending = backgroundPendingRef.current
      if (nextPending !== backgroundPending) {
        backgroundPending = nextPending
        dirty = true
      }
      if (backgroundChanged || (eye && haversineMeters(lastEye, eye) > 75)) {
        if (eye) lastEye = eye
        wanted = forestPatches(lastEye, bands, anchorLatitude, background?.key ?? null)
        loadedHeading = undefined
        const keys = new Set(wanted.map((patch) => patch.key))
        for (const key of cache.keys()) if (!keys.has(key)) cache.delete(key)
        for (const key of debrisCache.keys()) if (!keys.has(key)) debrisCache.delete(key)
        dirty = true
      }
      if (eye && wanted.some((patch) => !cache.has(patch.key) || needsDebrisFor(patch))) {
        const heading = Math.round(map.getBearing() / 15) * 15
        const verticalFov = (map.getVerticalFieldOfView() * Math.PI) / 180
        const canvas = map.getCanvas()
        const horizontalFov = Math.round(
          (360 / Math.PI) * Math.atan((Math.tan(verticalFov / 2) * canvas.width) / Math.max(1, canvas.height)),
        )
        if (heading !== loadedHeading || horizontalFov !== loadedFieldOfView) {
          wanted = orderForestPatches(wanted, eye, heading, horizontalFov)
          loadedHeading = heading
          loadedFieldOfView = horizontalFov
        }
      }
      const start = performance.now()
      for (const patch of wanted) {
        const needsTrees = !cache.has(patch.key)
        const band = bands[patch.band]
        const needsDebris = needsDebrisFor(patch)
        if (!needsTrees && !needsDebris) continue
        // The background band stands on its own ground, reads its own inventory after the core's, and lays no canopy
        // over ground its read does not know.
        const own = band.background && background ? background : null
        if (needsTrees) {
          // The other phase's stand placed exactly these stems here where the harvest does not reach.
          const carry = carryRef.current
          const carried =
            carry && carry.patches !== cache && patchUnchangedBy(patch, band, carry.changed)
              ? carry.patches.get(patch.key)
              : undefined
          cache.set(
            patch.key,
            carried ??
              growForestPatch(
                patch,
                band,
                {
                  stands,
                  clearings: harvest.clearings,
                  openings: harvest.openings,
                  thinnings: harvest.thinnings,
                  inventory: own ? own.inventory : inventory,
                  heightMeters: standHeightMeters,
                  ...(own ? { canopyKnownAt: own.knownAt } : {}),
                },
                own ? own.elevation : elevation,
                anchorLatitude,
              ),
          )
        }
        if (needsDebris) {
          debrisCache.set(
            patch.key,
            placeDebris(harvest.openings ?? [], patch.bounds, 12, patch.band + 1).flatMap((pile) => {
              const height = elevation.elevationAt(pile.lng, pile.lat)
              return Number.isFinite(height) ? [{ ...pile, elevationMeters: height }] : []
            }),
          )
        }
        dirty = true
        if (performance.now() - start > 5) break
      }
      if (dirty && time - lastUpload > 250) {
        upload()
        dirty = false
        lastUpload = time
      }
      // Every frame only while there is work: a stand still growing or an upload waiting. Once the stand is whole the
      // eye is looked at a few times a second, so a still road view stops asking the page for frames (it drew about
      // 120 a second while an export waited, competing with the export's own captures).
      if (dirty || wanted.some((patch) => !cache.has(patch.key) || needsDebrisFor(patch)))
        frame = view.requestAnimationFrame(tick)
      else
        idleTimer = window.setTimeout(() => {
          idleTimer = 0
          if (!disposed) frame = view.requestAnimationFrame(tick)
        }, FOREST_IDLE_POLL_MS)
    }
    // The frames of the window the road view is in, which may not be the page's (a pane opened in a tab).
    const view = map.getContainer().ownerDocument.defaultView ?? window
    let idleTimer = 0
    frame = view.requestAnimationFrame(tick)
    return () => {
      disposed = true
      view.cancelAnimationFrame(frame)
      if (idleTimer) clearTimeout(idleTimer)
      if (settleTimer) clearTimeout(settleTimer)
      try {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID)
      } catch {
        // The map was removed first: React runs a removed tree's cleanups parent first.
      }
      statusRef.current?.({
        configuration: harvest.configuration,
        treeCount: 0,
        trianglesPerTree: 0,
        error: null,
        ready: false,
      })
      // Keep this configuration's CPU placements for reopening; GPU layers are released.
    }
  }, [
    active,
    previewActive,
    hasEye,
    atlas,
    clumpAtlas,
    baked,
    sceneLatitude,
    isLoaded,
    map,
    elevation,
    terrainMessage,
    stands,
    inventory,
    standHeightMeters,
    style,
    look,
    detailRadiusMeters,
    farRadiusMeters,
  ])
  return null
}
