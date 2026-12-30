/**
 * The campus photos a person is matching, kept in this browser so a reload does not lose them: the files, their
 * cameras, the paired points and what was accepted. Nothing is uploaded. Opening another set replaces it, and *Remove*
 * under Campus photos deletes it.
 */
import * as Effect from 'effect/Effect'

import { readPairs } from '@/lib/photoMatching/pointPairs'
import { indexedDbStore } from '@/lib/state/web/indexedDbStore'
import type { Camera, Spot } from './campusPhoto'
import type { Shot, ShotSource } from './campusShot'
import { storeys } from './campusMarks'
import type { Venue } from './mapFloors'

/** `siteStorage.ts` lists it for the storage dialog. */
export const CAMPUS_PHOTOS_DATABASE = 'pgmaps-campus-photos-v1'
const place = (store: 'session' | 'photos') => ({
  database: CAMPUS_PHOTOS_DATABASE,
  version: 1,
  store,
  stores: ['session', 'photos'],
})
const SESSION = 'session'

export type KeptShot = Pick<Shot, 'floor' | 'pose' | 'source' | 'points' | 'eye' | 'accepted'> & { name: string }
export type CampusSession = {
  venue: Venue
  /** Names this set's files, so a record is never read with another set's photos. */
  batch: string
  shots: KeptShot[]
}

const VENUES: readonly Venue[] = ['main', '11', '14']
const SOURCES: readonly ShotSource[] = ['overlap', 'edges', 'saved', 'GPS', 'adjusted', 'points', 'outline']
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const NUMBERS = [
  'lng',
  'lat',
  'altitudeMeters',
  'bearing',
  'pitch',
  'roll',
  'width',
  'height',
  'focalPx',
  'hfov',
] as const
/** Only a cropped or straightened picture has these. */
const SHIFTS = ['shiftX', 'shiftY'] as const

function readPose(raw: unknown): Camera | undefined {
  const pose = raw as Camera | null | undefined
  return pose &&
    NUMBERS.every((key) => finite(pose[key])) &&
    SHIFTS.every((key) => finite(pose[key] ?? 0)) &&
    pose.width > 0 &&
    pose.focalPx > 0
    ? pose
    : undefined
}
const sameNumbers = (a: Camera, b: Camera) =>
  NUMBERS.every((key) => a[key] === b[key]) && SHIFTS.every((key) => (a[key] ?? 0) === (b[key] ?? 0))

/** A kept session, checked. A part that does not read is left out; null when there is nothing to open. */
export function readSession(raw: unknown): CampusSession | null {
  const value = raw as Partial<CampusSession> | null | undefined
  if (!value || !VENUES.includes(value.venue as Venue) || typeof value.batch !== 'string') return null
  if (!Array.isArray(value.shots) || !value.shots.length) return null
  const shots = value.shots.map((entry): KeptShot => {
    const shot = (entry ?? {}) as Partial<KeptShot>
    const pose = readPose(shot.pose)
    const source = SOURCES.find((s) => s === shot.source)
    const agreed = readPose(shot.accepted?.pose)
    const eye = shot.eye as Partial<Spot> | undefined
    const floor = storeys.find((storey) => storey === shot.floor)
    return {
      name: typeof shot.name === 'string' ? shot.name : '',
      ...(floor ? { floor } : {}),
      ...(pose ? { pose, source } : {}),
      ...(eye && finite(eye.lng) && finite(eye.lat) && finite(eye.elevation) ? { eye: eye as Spot } : {}),
      points: readPairs(shot.points) ?? undefined,
      ...(agreed && typeof shot.accepted!.at === 'string'
        ? {
            accepted: {
              ...shot.accepted!,
              // One camera, not two alike: a moved camera is told by its identity.
              pose: pose && sameNumbers(pose, agreed) ? pose : agreed,
            },
          }
        : {}),
    }
  })
  return { venue: value.venue as Venue, batch: value.batch, shots }
}

export const sessionOf = (venue: Venue, batch: string, shots: readonly Shot[]): CampusSession => ({
  venue,
  batch,
  shots: shots.map(({ file, floor, pose, kept, source, points, eye, accepted }) => ({
    name: file.name,
    floor,
    // Before a photo is read again its camera is still the kept one.
    pose: pose ?? kept,
    source,
    points,
    eye,
    accepted,
  })),
})

const store = indexedDbStore()
const run = Effect.runPromise
/** Writes one after another, so a removal is never followed by an older save. */
let last: Promise<unknown> = Promise.resolve()
function inOrder(work: () => Promise<void>): Promise<void> {
  const next = last.then(work, work)
  last = next.catch(() => undefined)
  return next
}

/** Null when nothing is kept, or when this browser has nowhere to keep it. */
export async function loadCampusSession(): Promise<CampusSession | null> {
  try {
    return readSession(await run(store.open(place('session')).get(SESSION)))
  } catch {
    return null
  }
}

/** The kept set's photos, in order. Fails when one is missing. */
export async function loadCampusPhotos({ batch, shots }: CampusSession): Promise<File[]> {
  const photos = store.open(place('photos'))
  const files = await Promise.all(shots.map((_, i) => run(photos.get<File>(`${batch}/${i}`))))
  if (files.some((file) => !file)) throw Error('Some of the kept photos are missing. Choose them again.')
  return files as File[]
}

export const keepCampusSession = (session: CampusSession) =>
  inOrder(() => run(store.open(place('session')).set(SESSION, session)))

/** Keeps a set's photos in place of the last set's. */
export const keepCampusPhotos = (batch: string, files: readonly File[]) =>
  inOrder(async () => {
    const photos = store.open(place('photos'))
    for (const key of await run(photos.keys)) if (!key.startsWith(`${batch}/`)) await run(photos.remove(key))
    for (const [i, file] of files.entries()) await run(photos.set(`${batch}/${i}`, file))
  })

export const removeCampusSession = () =>
  inOrder(async () => {
    await run(store.open(place('session')).remove(SESSION))
    const photos = store.open(place('photos'))
    for (const key of await run(photos.keys)) await run(photos.remove(key))
  })
