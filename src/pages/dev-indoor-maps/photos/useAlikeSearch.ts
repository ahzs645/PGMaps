/** Finds where photos were taken by comparing them with those that are matched (`alike.ts`), for the pages of the library. */
import { useEffect, useRef, useState } from 'react'
import { photoModel } from '../campusPhotoScene'
import { picturePixels } from '../campusPhotoFile'
import type { GroundHeight } from '../campusGround'
import { cameraFromAlike, findAlike, type Alike } from './alike'
import { areaOf, arrivalFix } from './arrivals'
import { isMatched, isTrusted, type LibraryPhoto, type PhotoCamera } from './library'
import type { PhotoLibrary } from './usePhotoLibrary'

export const FROM_ALIKE = 'Worked out from photos alike'

export function useAlikeSearch(
  photos: readonly LibraryPhoto[],
  { pictures, change }: Pick<PhotoLibrary, 'pictures' | 'change'>,
  ground?: GroundHeight,
) {
  const [found, setFound] = useState<ReadonlyMap<string, readonly Alike[]>>(new Map())
  /** Cameras worked out while comparing, for photos opened one by one. */
  const solved = useRef(new Map<string, PhotoCamera>())
  const [looking, setLooking] = useState<number>()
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
   * is put on the list of corrections, with what was found of it, and it is told how many have a place so far.
   */
  async function look(
    asked: readonly LibraryPhoto[],
    {
      came,
      settles = !!came || asked.length > 1,
    }: { came?: (so: { placed: number; left: number }) => void; settles?: boolean } = {},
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
            if (camera) solved.current.set(id, camera.camera)
            const photo = asked.find((one) => one.id === id)
            if (!photo || !settles) return
            const from = alike.length ? await settle(photo, alike, camera) : undefined
            if (!came) return
            const area = from ? undefined : areaOf(photo, alike)
            change(id, {
              ...area,
              fix: arrivalFix({ ...photo, ...area }, { from, alike: alike[0]?.photo }, new Date().toISOString()),
            })
            if (from) placed++
            else left++
            came({ placed, left })
          },
          progress: setLooking,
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
  ): Promise<LibraryPhoto | undefined> {
    const sound = alike.find((one) => isTrusted(one.photo))
    const onModel = known || !sound ? null : await solve(photo, sound)
    const camera = known?.camera ?? (onModel?.agrees ? onModel.camera : undefined)
    const from = known?.from ?? sound?.photo
    if (!camera || !from) return
    change(photo.id, {
      camera,
      level: photo.level ?? from.level,
      how: FROM_ALIKE,
      check: 'rough',
      points: undefined,
    })
    return from
  }
  return {
    /** The photos alike, of each that was looked up. */
    found,
    among,
    /** How far a search has come, from 0 to 1. */
    looking,
    trouble,
    setTrouble,
    look,
    stop: () => search.current?.abort(),
    /** The camera of a photo beside one alike, as far as it can be worked out. */
    cameraBeside: async (photo: LibraryPhoto, alike: Alike) =>
      solved.current.get(photo.id) ?? (await solve(photo, alike))?.camera,
  }
}
export type AlikeSearch = ReturnType<typeof useAlikeSearch>
