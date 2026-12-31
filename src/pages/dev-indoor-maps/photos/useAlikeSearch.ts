/** Finds where photos were taken by comparing them with those that are matched (`alike.ts`), for the pages of the library. */
import { useEffect, useRef, useState } from 'react'
import { photoModel } from '../campusPhotoScene'
import { picturePixels } from '../campusPhotoFile'
import type { GroundHeight } from '../campusGround'
import { cameraFromAlike, findAlike, type Alike, type Solved } from './alike'
import { areaOf, arrivalFix, foundFix, levelFrom } from './arrivals'
import { isMatched, isTrusted, type LibraryPhoto, type PhotoCamera } from './library'
import type { PhotoLibrary } from './usePhotoLibrary'

export const FROM_ALIKE = 'Worked out from photos alike'

/** Where only the photo beside it is known, and not its own camera. */
const NEXT_TO = 'Beside a photo alike'

export function useAlikeSearch(
  photos: readonly LibraryPhoto[],
  { pictures, change }: Pick<PhotoLibrary, 'pictures' | 'change'>,
  ground?: GroundHeight,
) {
  const [found, setFound] = useState<ReadonlyMap<string, readonly Alike[]>>(new Map())
  /** Cameras worked out while comparing, for photos opened one by one. */
  const solved = useRef(new Map<string, Solved>())
  /** As they are now: a person can go on placing photos while a list is gone through. */
  const latest = useRef(photos)
  useEffect(() => {
    latest.current = photos
  }, [photos])
  const [looking, setLooking] = useState<number>()
  /** The photo it compares with now. */
  const [comparing, setComparing] = useState<string>()
  const [trouble, setTrouble] = useState('')
  const search = useRef<AbortController>(undefined)
  useEffect(() => () => search.current?.abort(), [])
  /** The photos a new one is compared with: all that are matched. Only the ones near it are read. */
  const among = photos.flatMap((photo) => {
    const picture = isMatched(photo) && !photo.pano && pictures.get(photo.id)
    return picture ? [{ photo, picture }] : []
  })
  /**
   * Whether it went through them all. `settles` keeps each camera that is found. `came` is for photos just added: each
   * is put on the list of corrections, with what was found of it, and it is told how many have a place so far. `onFound`
   * is for a list of photos that were here: those that got a camera are to be looked at, and the others stay as they were.
   */
  async function look(
    asked: readonly LibraryPhoto[],
    {
      came,
      onFound,
      settles = !!came || !!onFound || asked.length > 1,
    }: {
      came?: (so: { placed: number; left: number }) => void
      onFound?: (id: string) => void
      settles?: boolean
    } = {},
  ) {
    let placed = 0
    let left = 0
    const control = new AbortController()
    search.current = control
    setTrouble('')
    setLooking(0)
    try {
      await findAlike(
        asked.map((photo) => ({ photo, picture: pictures.get(photo.id)! })),
        among,
        {
          first: settles,
          async found(id, alike, camera) {
            setFound((was) => new Map(was).set(id, alike))
            if (camera) solved.current.set(id, camera)
            const photo = asked.find((one) => one.id === id)
            if (!photo || !settles) return
            const now = latest.current.find((one) => one.id === id)
            // Someone placed it, or took it away, in the meantime.
            if (onFound && (!now || now.camera !== photo.camera || now.spot !== photo.spot || now.cannotPlace)) return
            const placedBy = alike.length ? await settle(photo, alike, camera) : undefined
            const from = placedBy?.from
            const moved = placedBy && { ...(photo.camera && { from: photo.camera }), to: placedBy.camera }
            if (from && onFound) {
              change(id, { fix: foundFix(photo, from, new Date().toISOString(), moved) })
              onFound(id)
            }
            if (!came) return
            const area = from ? undefined : areaOf(photo, alike)
            change(id, {
              ...area,
              fix: arrivalFix({ ...photo, ...area }, { from, alike: alike[0]?.photo, moved }, new Date().toISOString()),
            })
            if (from) placed++
            else left++
            came({ placed, left })
          },
          progress(share, other) {
            setLooking(share)
            setComparing(other)
          },
          signal: control.signal,
        },
      )
      return true
    } catch (error) {
      if (!control.signal.aborted)
        setTrouble(error instanceof Error ? error.message : 'The photos could not be compared.')
      return false
    } finally {
      setLooking(undefined)
      setComparing(undefined)
    }
  }
  async function solve(photo: LibraryPhoto, { photo: other }: Alike) {
    const picture = pictures.get(photo.id)
    const reference = pictures.get(other.id)
    if (!picture || !reference || !other.camera || other.level !== 'outdoors') return null
    return cameraFromAlike(
      photoModel('main', ground),
      { pixels: await picturePixels(picture), hfov: photo.camera?.hfov },
      { pixels: await picturePixels(reference), camera: other.camera },
      new AbortController().signal,
    ).catch(() => null)
  }
  /**
   * Among many, only a camera that the points left out agree with is used without asking, and only one measured from a
   * photo that is good itself. It is still a rough match.
   */
  async function settle(
    photo: LibraryPhoto,
    alike: readonly Alike[],
    known?: { camera: PhotoCamera; from: LibraryPhoto },
  ): Promise<{ camera: PhotoCamera; from: LibraryPhoto } | undefined> {
    const sound = alike.find((one) => isTrusted(one.photo))
    const onModel = known || !sound ? null : await solve(photo, sound)
    const camera = known?.camera ?? (onModel?.agrees ? onModel.camera : undefined)
    const from = known?.from ?? sound?.photo
    if (!camera || !from) return
    change(photo.id, {
      camera,
      level: levelFrom(photo, from),
      how: FROM_ALIKE,
      check: 'rough',
      points: undefined,
    })
    return { camera, from }
  }
  return {
    /** The photos alike, of each that was looked up. */
    found,
    among,
    /** How far a search has come, from 0 to 1. */
    looking,
    comparing,
    trouble,
    setTrouble,
    look,
    stop: () => search.current?.abort(),
    /** The camera of a photo beside one alike, or else that one's own. */
    placeBeside: async (photo: LibraryPhoto, alike: Alike) => {
      const known = solved.current.get(photo.id)
      const own = known?.camera ?? (await solve(photo, alike))?.camera
      const camera = own ?? alike.photo.camera
      return camera && { camera, level: (known?.from ?? alike.photo).level, how: own ? FROM_ALIKE : NEXT_TO }
    },
    /** What the search worked out of a photo that was looked up alone, and the photo it is measured from. */
    solvedOf: (id: string) => solved.current.get(id),
  }
}
export type AlikeSearch = ReturnType<typeof useAlikeSearch>
