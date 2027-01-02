/**
 * What a person says of where photos were taken (`handPlacing.ts`), before and as it is kept. The photo map's sidebar
 * and the photo workplace ask with it, and it is held over both, so an answer half given is still there in the other.
 */
import { useMemo, useState } from 'react'
import { useRead } from '@/lib/state/web/hooks'
import type { GroundHeight } from '../campusGround'
import { campusSiteAtom } from '../state/web'
import { atFound, draftOf, handPatch, movedTo, type FoundCamera, type HandDraft, type NamedPlace } from './handPlacing'
import { placeOf, type LibraryPhoto } from './library'
import type { PhotoLibrary } from './usePhotoLibrary'
import type { Place } from './walks'

export interface Answer {
  draft: HandDraft
  /** The place that was picked by name, until the dot is moved. */
  named?: NamedPlace
}

/** Whoever says where a photo was taken, or that nobody can, has answered what was asked of its place. */
const settledFix = ({ fix }: LibraryPhoto): Partial<LibraryPhoto> =>
  fix?.about === 'camera' && fix.state !== 'done' ? { fix: { ...fix, state: 'done' } } : {}

export function usePlacing(
  photos: readonly LibraryPhoto[],
  { change }: Pick<PhotoLibrary, 'change'>,
  ground?: GroundHeight,
) {
  const { data: site } = useRead(campusSiteAtom)
  /** By photo, those not kept yet. */
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(new Map())
  const [placedIds, setPlacedIds] = useState<readonly string[]>([])
  /** The photos with only an area are asked about too. */
  const [withAreas, setWithAreas] = useState(false)
  /** The other photos stay off the map while one is placed: their dots cover the ground that is to be clicked. */
  const [othersToo, setOthersToo] = useState(false)
  /** What a person placed since the page was opened, the last first. */
  const placed = useMemo(
    () => placedIds.flatMap((id) => photos.find((photo) => photo.id === id && !!placeOf(photo)) ?? []),
    [placedIds, photos],
  )
  const say = (draft: HandDraft, named?: NamedPlace) =>
    setAnswers((was) => new Map(was).set(draft.id, { draft, ...(named && { named }) }))
  const forget = (id: string) =>
    setAnswers((was) => {
      if (!was.has(id)) return was
      const next = new Map(was)
      next.delete(id)
      return next
    })
  return {
    answers,
    placed,
    withAreas,
    setWithAreas,
    othersToo,
    setOthersToo,
    say,
    forget,
    /** Its dot, somewhere else on the map. */
    move: ({ draft }: Answer, to: Place) => say(movedTo(draft, to, site)),
    turn: ({ draft, named }: Answer, angles: Pick<HandDraft, 'bearing' | 'pitch' | 'roll'>) =>
      say({ ...draft, ...angles }, named),
    /** A search has it there. Not where a person said something else since it began (`since`). */
    found: (photo: LibraryPhoto, found: FoundCamera, since?: Answer) =>
      setAnswers((was) => {
        const given = was.get(photo.id)
        if (given !== since) return was
        return new Map(was).set(photo.id, { draft: atFound(given?.draft ?? draftOf(photo), found) })
      }),
    /** Keeps an answer. Tells whether there was one to keep. */
    save(photo: LibraryPhoto, { draft }: Answer) {
      const patch = handPatch(photo, draft, ground)
      if (!patch) return false
      change(photo.id, { ...patch, ...('how' in patch && settledFix(photo)) })
      setPlacedIds((was) => [photo.id, ...was.filter((id) => id !== photo.id)])
      forget(photo.id)
      return true
    },
    /** Nobody can tell where it was taken, or that is taken back. Tells which it is now. */
    cannot(photo: LibraryPhoto) {
      const cannotPlace = photo.cannotPlace ? undefined : true
      // Said of one that had an area, the area was wrong.
      change(photo.id, {
        cannotPlace,
        // `how` may say why it could not be.
        how: undefined,
        ...(cannotPlace && { spot: undefined, ...settledFix(photo) }),
      })
      if (cannotPlace) forget(photo.id)
      return !!cannotPlace
    },
  }
}
export type Placing = ReturnType<typeof usePlacing>

/** What is said of the open photo so far, and that photo as the map has it: where it is being put, before it is kept. */
export function useAnswer(photo: LibraryPhoto | undefined, { answers }: Placing, ground?: GroundHeight) {
  const given = photo && answers.get(photo.id)
  const answer = useMemo((): Answer | undefined => photo && (given ?? { draft: draftOf(photo) }), [photo, given])
  const asPlaced = useMemo(
    () => (photo && answer ? { ...photo, ...handPatch(photo, answer.draft, ground) } : photo),
    [photo, answer, ground],
  )
  return { answer, asPlaced }
}
