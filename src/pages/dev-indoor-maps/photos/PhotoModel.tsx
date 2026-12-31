/**
 * The campus model behind the photo map: a photo beside it (`BesideModel.tsx`), and the search for the photos that show
 * a spot of it. It is built once for both, as that takes some seconds, and comes only when one of them is asked for.
 */
import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { keepLayerChoices, keptLayerChoices } from '@/components/photo-matching/photoLayerChoices'
import { useRealisticModel } from '../walk/ModelPicture'
import { metres, placeOf } from '../walk/outdoors'
import { useModelSettings } from '../walk/useModelSettings'
import { BesideModel, type BesideProps } from './BesideModel'
import type { Around } from './around'
import { PhotosInSpace } from './closer/PhotosInSpace'
import type { IndoorPaths } from '../indoorPaths'
import type { MapShot } from './PhotoGaps'
import { floorOf, type LibraryPhoto } from './library'
import { layersOn, type LayersOn } from './photoLines'
import type { GroundHeight } from '../campusGround'
import { venueOf, type Storey } from '../mapFloors'
import { standsAt } from '../walk/storeys'
import { campusSpot, drawnSpot } from '../walk/venueFrames'
import { useRead } from '@/lib/state/web/hooks'
import { indoorPathsAtom, indoorPathsIdle } from '../state/web'
import { viewsOf, type AskedSpot, type ModelSpot, type Sighting } from './sight'
import { alongLines, EYE_UP, type Gaps } from './gaps'
import { findGaps, findSightings } from './sightings'

const LAYERS_KEY = 'pgmaps.campus-photo-map.photo-layers'

/** Metres over the floor at which something of a size that is not known is looked for. */
const UP = [0.3, 1.3, 2.3]
/** The places of the model that are looked for: the spot itself, or a few up a thing. */
function spotsOf({ lng, lat, height, floor, facing }: AskedSpot, ground?: GroundHeight): ModelSpot[] {
  const [x, z] = metres.at([lng, lat])
  if (height !== undefined) return [{ at: [x, height, z], floor, facing }]
  const under = floor ? standsAt(floor, ...drawnSpot(venueOf(floor), [x, z])) : ground?.([lng, lat])
  return under == null ? [] : UP.map((up) => ({ at: [x, under + up, z], floor }))
}

/** The halls of a floor, as places to stand in. A room may be someone's, so nobody is sent into one. */
function halls(floor: Storey, paths: IndoorPaths): [number, number, number][] {
  const lines = (paths.get(floor) ?? []).filter(({ kind }) => kind === 'main')
  return alongLines(lines.map(({ points }) => points.map(([x, z]) => [x, z] as const))).map(([x, z]) => {
    const [east, south] = campusSpot(venueOf(floor), [x, z])
    return [east, standsAt(floor, x, z) + EYE_UP, south]
  })
}
/** Where photos are missing: a share while it is worked out, or why it cannot be. */
export type GapsSoFar = { share: number } | { trouble: string } | (Omit<Gaps, 'shots'> & { shots: readonly MapShot[] })

/** What was found of a spot so far. */
export interface Found {
  sightings: readonly Sighting[]
  /** Nothing when it is all there; else what it waits for. */
  waits?: string
}

export default function PhotoModel({
  photos,
  spot,
  ground,
  onFound,
  onSpot,
  gapsOn,
  onGaps,
  beside,
  space,
}: {
  /** All the photos that may show the spot. */
  photos: readonly LibraryPhoto[]
  /** The spot to find photos of. */
  spot?: AskedSpot
  ground?: GroundHeight
  onFound?: (found: Found) => void
  /** A spot was clicked in a picture. Without it the pictures do not take a click. */
  onSpot?: (spot: AskedSpot) => void
  /** A floor to find out for what no photo shows yet. */
  gapsOn?: Storey
  onGaps?: (gaps: GapsSoFar) => void
  /** The photo to show beside the model. */
  beside?: Omit<BesideProps, 'spot' | 'onSpot'>
  /** Shows that photo hanging in the campus among those around it, and not beside the model. */
  space?: { around: readonly Around[]; onOpen: (id: string) => void }
}) {
  const [on, setOn] = useState(() => layersOn(keptLayerChoices(LAYERS_KEY)))
  const floor = beside ? floorOf(beside.photo.level) : spot ? spot.floor : gapsOn
  const view = useModelSettings()
  const model = useRealisticModel(floor, !!beside && !!floor && (on.walls || on.stairs || on.fit), true, view.plan)
  const { picture, indoors, note } = model
  const views = useMemo(() => photos.flatMap((photo) => viewsOf(photo, metres.at)), [photos])
  const tell = useEffectEvent((found: Found) => onFound?.(found))
  // While a photo of another floor is open, the model is not the spot's own.
  const own = !!spot && spot.floor === floor
  const spots = useMemo(() => (spot ? spotsOf(spot, ground) : []), [spot, ground])
  useEffect(() => {
    if (!spots.length || !own) return
    if (!picture) return tell({ sightings: [], waits: note })
    const control = new AbortController()
    picture.stage.show(indoors)
    tell({ sightings: [], waits: 'Looking through the photos…' })
    void findSightings(picture.stage, views, spots, {
      signal: control.signal,
      tell: (sightings) => tell({ sightings, waits: 'Looking through the photos…' }),
    }).then((sightings) => control.signal.aborted || tell({ sightings }))
    return () => control.abort()
  }, [spots, own, picture, indoors, views, note])
  const tellGaps = useEffectEvent((gaps: GapsSoFar) => onGaps?.(gaps))
  const paths = useRead(gapsOn ? indoorPathsAtom : indoorPathsIdle)
  const pathTrouble = gapsOn && paths.error
  const network = paths.data
  useEffect(() => {
    if (!gapsOn || floor !== gapsOn) return
    if (pathTrouble) return tellGaps({ trouble: pathTrouble })
    if (!picture || !indoors || !network) return tellGaps({ share: 0 })
    const control = new AbortController()
    picture.stage.show(indoors)
    void findGaps(picture.stage, views, gapsOn, halls(gapsOn, network), {
      signal: control.signal,
      tell: (share) => tellGaps({ share }),
    }).then((gaps) => {
      if (!gaps) return
      const shots = gaps.shots.map((shot) => {
        const [lng, lat] = placeOf(shot.stand.eye[0], shot.stand.eye[2])
        return { ...shot, lng, lat }
      })
      tellGaps({ ...gaps, shots })
    })
    return () => control.abort()
  }, [gapsOn, floor, picture, indoors, network, pathTrouble, views])
  if (beside && space)
    return (
      <PhotosInSpace
        photo={beside.photo}
        around={space.around}
        urls={beside.urls}
        model={model}
        view={view}
        onOpen={space.onOpen}
      />
    )
  return (
    beside && (
      <BesideModel
        {...beside}
        spot={spots[spots.length >> 1]}
        onSpot={
          onSpot &&
          (({ at: [x, y, z], floor, facing }) => {
            const [lng, lat] = placeOf(x, z)
            onSpot({ lng, lat, height: y, floor, facing })
          })
        }
        model={model}
        view={view}
        on={on}
        onLayers={(next: LayersOn) => {
          setOn(next)
          keepLayerChoices(LAYERS_KEY, next)
        }}
      />
    )
  )
}
