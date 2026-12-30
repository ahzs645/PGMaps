/**
 * The photos of somebody's own Immich (immich.app), to choose from. A page cannot ask Immich itself, so the photo
 * server passes a few questions on (`immichDoor` in `scripts/photo-library-server/server.mjs`). The key stays in this
 * browser and goes along with each: neither server nor library keeps it.
 */
import type { Source } from './importFiles'
import { cameraOf, readLevel, type LibraryPhoto, type PhotoCamera, type PhotoLevel } from './library'
import { serverAt } from './photoServer'

export interface ImmichPhoto {
  id: string
  name: string
  type?: string
  /** The time on the camera's own clock, written as if it were UTC. */
  time?: string
  width?: number
  height?: number
  size?: number
  camera?: string
  lat?: number
  lng?: number
}
/** What a photo shows, from looking through them beforehand. */
export interface ImmichNote {
  id: string
  building?: string
  level?: PhotoLevel
  where?: string
  /** Whether its camera can be worked out, or only its room is known, or it is of no use on a map. */
  use?: 'place' | 'area' | 'no'
  /** The best of several alike, where it is not this one. */
  same?: string
  /** Where it was found to be taken, by `npm run photo-matching`. Nobody has looked at it yet. */
  camera?: PhotoCamera
}
export type Look = 'small' | 'large' | 'original'

const DOOR = '/photo-library/-/immich'
const KEY = 'pgmaps-immich-key'
export const SET = 'Immich'

/** Immich did not take the key, so another is asked for. */
export class NoKey extends Error {}

export const keptKey = () => {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}
export function keepKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY, key)
    else localStorage.removeItem(KEY)
  } catch {
    // Storage is off: it is asked for again the next time.
  }
}

/** Where Immich can be asked: by the photo server, or the page's own when it runs on this computer. */
export async function findImmich(
  at: readonly (string | undefined)[] = [serverAt, import.meta.env.DEV ? window.location.origin : undefined],
  ask: typeof fetch = (...it) => fetch(...it),
) {
  for (const origin of at) {
    if (!origin) continue
    const about = (await ask(origin + DOOR, { signal: AbortSignal.timeout(20_000) })
      .then((response) => response.json())
      .catch(() => undefined)) as { service?: string } | undefined
    if (about?.service === 'immich') return origin + DOOR
  }
}

const words = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const CAMERA = ['lng', 'lat', 'altitudeMeters', 'bearing', 'pitch', 'roll', 'hfov'] as const
function readCamera(raw: unknown) {
  const camera = (raw ?? {}) as PhotoCamera
  return CAMERA.every((key) => Number.isFinite(camera[key])) ? cameraOf(camera) : undefined
}
function readNote(raw: unknown): ImmichNote[] {
  const { id, building, level, where, use, same, camera } = (raw ?? {}) as Record<string, unknown>
  if (typeof id !== 'string') return []
  return [
    {
      id,
      building: words(building),
      level: readLevel(level),
      where: words(where),
      use: use === 'place' || use === 'area' || use === 'no' ? use : undefined,
      same: words(same),
      camera: readCamera(camera),
    },
  ]
}

export function immich(door: string, key: string, ask: typeof fetch = (...it) => fetch(...it)) {
  async function get(to: string, signal?: AbortSignal) {
    const response = await ask(`${door}/${to}`, { headers: { 'x-immich-key': key }, signal })
    if (response.ok) return response
    const { error = 'Immich did not answer.' } = (await response.json().catch(() => ({}))) as { error?: string }
    throw response.status === 401 || response.status === 403 ? new NoKey(error) : Error(error)
  }
  return {
    /** All photos, a page at a time: `more` gets each as it comes. */
    async photos(more: (photos: ImmichPhoto[]) => void, signal?: AbortSignal) {
      for (let page: number | undefined = 1; page; ) {
        const answer = (await (await get(`photos?page=${page}`, signal)).json()) as {
          photos: ImmichPhoto[]
          next?: number
        }
        more(answer.photos)
        page = answer.next
      }
    },
    /** Those that look like what the words say, best first. */
    search: async (what: string, signal?: AbortSignal) =>
      ((await (await get(`search?words=${encodeURIComponent(what)}`, signal)).json()) as { ids: string[] }).ids,
    async notes(signal?: AbortSignal) {
      const list: unknown = await (await get('notes', signal)).json()
      return new Map((Array.isArray(list) ? list : []).flatMap(readNote).map((note) => [note.id, note]))
    },
    picture: async (id: string, look: Look, signal?: AbortSignal) => (await get(`photos/${id}/${look}`, signal)).blob(),
  }
}
export type Immich = ReturnType<typeof immich>

const stem = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase()
/** The photos that are in the library, by their id in Immich: chosen from there, or the same file added some other way. */
export function broughtIn(photos: readonly ImmichPhoto[], library: readonly LibraryPhoto[]) {
  const chosen = new Map(library.flatMap(({ from, id }) => (from ? [[from, id] as const] : [])))
  // To the second on the camera's own clock: phones use a name again after ten thousand photos.
  const at = ({ name, time }: { name: string; time?: string }) => time && `${stem(name)} ${time.slice(0, 19)}`
  const named = new Map(library.flatMap((photo) => (at(photo) ? [[at(photo), photo.id] as const] : [])))
  return new Map(
    photos.flatMap((photo) => {
      const id = chosen.get(`immich:${photo.id}`) ?? (at(photo) ? named.get(at(photo)) : undefined)
      return id ? [[photo.id, id] as const] : []
    }),
  )
}

/** How much of a place the photos show: from one clear view of each to anything. Those not looked through always count. */
export type Shows = 'best' | 'place' | 'area' | 'all'
export function showsPlace(note: ImmichNote | undefined, shows: Shows) {
  if (!note?.use || shows === 'all') return true
  if (note.use !== 'place') return shows === 'area' && note.use === 'area'
  return shows !== 'best' || !note.same
}

/** The campus itself, in degrees: the city begins a little east of it. */
const CAMPUS = { west: -122.83, east: -122.795, south: 53.885, north: 53.9 }
/** Whether it was taken on campus: by its own place, or by what somebody saw in it. */
export const atCampus = ({ id, lat, lng }: ImmichPhoto, notes: ReadonlyMap<string, ImmichNote>) =>
  notes.has(id) ||
  (lat !== undefined &&
    lng !== undefined &&
    lat > CAMPUS.south &&
    lat < CAMPUS.north &&
    lng > CAMPUS.west &&
    lng < CAMPUS.east)

export const sourceOf = (photo: ImmichPhoto, { picture }: Pick<Immich, 'picture'>, note?: ImmichNote): Source => ({
  name: photo.name,
  size: photo.size ?? 0,
  type: photo.type ?? 'image/jpeg',
  open: async () => {
    const blob = await picture(photo.id, 'original')
    return new File([blob], photo.name, { type: photo.type ?? blob.type })
  },
  said: {
    from: `immich:${photo.id}`,
    set: SET,
    ...(note?.where && { title: note.where }),
    ...(note?.building && { building: note.building }),
    ...(note?.level && { level: note.level }),
    ...(note?.camera && {
      camera: note.camera,
      how: 'Matched to the photos here and the campus model',
      check: 'rough' as const,
      fix: {
        state: 'look' as const,
        about: 'camera' as const,
        asked: new Date().toISOString(),
        answer: 'Placed by itself. See whether it sits right on the model.',
      },
    }),
  },
})
