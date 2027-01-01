/**
 * The photo library on a server of one's own (`docs/photo-library-server.md`). Any browser can join one by its address,
 * which that browser then remembers. A page that came from such a server uses it without being asked: its server names
 * itself in the page's head. Several devices can be at work in one library, so only what changed is sent, record by
 * record.
 */
import { SITE_CONFIG } from '@/lib/siteConfig'
import type { LibraryPhoto } from './library'
import type { Thing } from './things'

/** The indoor maps' photos. Another map with photos of its own takes another name. */
const PROJECT = 'unbc'
/** The most a page may still send while it closes, in bytes, with room for the headers. */
const ON_LEAVING = 60_000

interface Records {
  photos: LibraryPhoto[]
  things: Thing[]
}
type List = keyof Records

async function answer(asked: Promise<Response>) {
  const response = await asked
  if (response.ok) return response
  const { error } = (await response.json().catch(() => ({}))) as { error?: string }
  throw Error(error ?? 'The photo server did not answer.')
}

export function photoServer(root: string, project = PROJECT, ask: typeof fetch = (...it) => fetch(...it)) {
  const base = `${root}${project}/`
  /** The records as the server has them, by id, to tell what a person changed. */
  const kept: Record<List, Map<string, string>> = { photos: new Map(), things: new Map() }
  /** The server counts its changes. Behind its count, another device changed something. */
  let revision: number | undefined
  const to = (kind: 'pictures' | 'files', id: string) => `${base}${kind}/${encodeURIComponent(id)}`

  async function load<L extends List>(list: L): Promise<Records[L]> {
    const records = (await (await answer(ask(`${base}records`))).json()) as Records & { revision: number }
    revision = records.revision
    kept[list] = new Map(records[list].map((record) => [record.id, JSON.stringify(record)]))
    return records[list]
  }
  /** Tells the records that are other than was sent: another device changed them later, or said something in one. */
  async function keep<L extends List>(list: L, records: Records[L]): Promise<Records[L] | undefined> {
    const now = new Map(records.map((record) => [record.id, JSON.stringify(record)]))
    const changed = [...now].filter(([id, text]) => kept[list].get(id) !== text)
    const gone = [...kept[list].keys()].filter((id) => !now.has(id))
    if (!changed.length && !gone.length) return
    const body = `{"${list}":[${changed.map(([, text]) => text).join()}],"gone":{"${list}":${JSON.stringify(gone)}}}`
    const sent = await answer(
      ask(`${base}records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        keepalive: body.length * 3 < ON_LEAVING,
      }),
    )
    const { kept: theirs, revision: count } = (await sent.json()) as { kept: Records; revision: number }
    // One more than before is this change alone.
    if (count === (revision ?? NaN) + 1) revision = count
    for (const [id, text] of changed) kept[list].set(id, text)
    for (const id of gone) kept[list].delete(id)
    for (const record of theirs[list]) kept[list].set(record.id, JSON.stringify(record))
    return theirs[list]
  }
  /**
   * The photos as they are here with what other devices changed since. One that was changed here and is not sent yet
   * stays as it is. Nothing when there is no news.
   */
  async function news(here: () => readonly LibraryPhoto[]): Promise<LibraryPhoto[] | undefined> {
    const response = await answer(ask(`${base}records?after=${revision ?? ''}`))
    const { photos, revision: now } = (await response.json()) as Partial<Records> & { revision: number }
    revision = now
    if (!photos) return
    const before = kept.photos
    kept.photos = new Map(photos.map((photo) => [photo.id, JSON.stringify(photo)]))
    const theirs = new Map(photos.map((photo) => [photo.id, photo]))
    let some = false
    const list = here().flatMap((photo) => {
      const was = before.get(photo.id)
      if (was === kept.photos.get(photo.id) || was !== JSON.stringify(photo)) return [photo]
      some = true
      const is = theirs.get(photo.id)
      return is ? [is] : []
    })
    const known = new Set(list.map(({ id }) => id))
    const more = photos.filter(({ id }) => !known.has(id) && !before.has(id))
    return some || more.length ? [...list, ...more] : undefined
  }
  async function read(kind: 'pictures' | 'files', id: string): Promise<Blob | undefined> {
    const response = await ask(to(kind, id))
    if (response.status === 404) return
    return (await answer(Promise.resolve(response))).blob()
  }
  const put = (kind: 'pictures' | 'files', id: string, body: Blob) => answer(ask(to(kind, id), { method: 'PUT', body }))

  return {
    loadRecords: () => load('photos'),
    loadThings: () => load('things'),
    keepRecords: (photos: readonly LibraryPhoto[]) => keep('photos', [...photos]),
    keepThings: (things: readonly Thing[]) => keep('things', [...things]),
    news,
    hasPicture: async (id: string) => (await ask(to('pictures', id), { method: 'HEAD' })).ok,
    picture: (id: string) => read('pictures', id),
    /** Pages of 3D views kept beside the photos. */
    async views() {
      const { views } = (await (await answer(ask(`${base}views/`))).json()) as {
        views: { path: string; title: string }[]
      }
      return views.map(({ path, title }) => ({ title, url: `${base}views/${path}` }))
    },
    async file(id: string): Promise<File | undefined> {
      const blob = await read('files', id)
      if (!blob) return
      const record = kept.photos.get(id)
      const name = record ? (JSON.parse(record) as LibraryPhoto).name : id
      return new File([blob], `${name.replace(/\.[^.]+$/, '')}.jpg`, { type: blob.type })
    },
    async keepFile(id: string, picture: Blob, file?: Blob) {
      if (file) await put('files', id, file)
      await put('pictures', id, picture)
    },
    async remove(id: string) {
      for (const kind of ['files', 'pictures'] as const) await answer(ask(to(kind, id), { method: 'DELETE' }))
    },
  }
}

const PATH = '/photo-library/'
const JOINED = 'pgmaps-photo-server'

/** A server's address as a person types it. Only one on this computer can do without https: a browser asks for it. */
export function serverAddress(typed: string): string | undefined {
  const text = typed.trim()
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return
  }
  if (url.username) return
  const here = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  return url.protocol === 'https:' || here ? url.origin : undefined
}

/** The page with that server's library. `byHand` goes straight to the photos that wait for someone who knows the place. */
export const joinLink = (address: string, byHand = false) =>
  `${SITE_CONFIG.origin}/dev/indoor-maps?view=photos${byHand ? '&hand=1' : ''}&server=${encodeURIComponent(address)}`

/** Whether a photo server answers there, and how many photos it has. */
export async function findServer(address: string, ask: typeof fetch = (...it) => fetch(...it)) {
  const about = (await ask(address + PATH, { signal: AbortSignal.timeout(20_000) })
    .then((response) => response.json())
    .catch(() => undefined)) as { service?: string; projects?: { name: string; photos: number }[] } | undefined
  if (about?.service !== 'pgmaps-photo-library')
    throw Error(
      'No photo server answered there. Check the address, and that this device is on its network. If the browser asks to reach devices on your local network, allow it.',
    )
  return about.projects?.find(({ name }) => name === PROJECT)?.photos ?? 0
}

function remembered() {
  try {
    return serverAddress(localStorage.getItem(JOINED) ?? '')
  } catch {
    // Storage is off.
  }
}
/** The page starts again with the other library: what is open belongs to the one before. */
export function changeServer(address?: string) {
  if (address) localStorage.setItem(JOINED, address)
  else localStorage.removeItem(JOINED)
  const page = new URL(window.location.href)
  for (const key of ['server', 'photo', 'photos', 'thing', 'beside']) page.searchParams.delete(key)
  window.location.replace(page)
}

const inPage = typeof document !== 'undefined'
const own = inPage && document.querySelector('meta[name="pgmaps-photo-library"]') ? window.location.origin : undefined
/** The one this browser joined. None on a page that came from a server: that one is used. */
export const joined = inPage && !own ? remembered() : undefined
/** Where photos are kept, if not in this browser. */
export const serverAt = own ?? joined
export const server = serverAt ? photoServer(serverAt + PATH) : undefined
