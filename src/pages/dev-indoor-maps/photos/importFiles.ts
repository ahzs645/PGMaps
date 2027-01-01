/**
 * Files chosen for the photo library, read: photos, a library or camera file, a list of things seen, a table, and
 * archives of them, such as a folder downloaded from Google Drive. Each photo is kept as soon as it is read, so a walk
 * of a thousand can be stopped, or lost with its tab, and picked up again.
 */
import { heicDecodeConcurrency } from '@/lib/heic/heicDecodeClient'
import type { ExifReading } from '@/lib/photoMatching/exifPose'
import { cameraFromEye } from '../campusPhoto'
import { readCampusPhoto, readCampusTags, smallPicture } from '../campusPhotoFile'
import type { GroundHeight } from '../campusGround'
import {
  BY_PHONE,
  cameraOf,
  eyeHeight,
  joined,
  merged,
  phoneOf,
  readLibraryFile,
  readLibraryTable,
  recordFor,
  type LibraryPhoto,
  type PhotoFacts,
} from './library'
import { server } from './photoServer'
import { readThings, type Thing } from './things'
import { zipEntries } from './zipEntries'
import { sha256Hex } from '@/lib/sha256'

const PHOTO = /\.(jpe?g|png|webp|heic|heif)$/i
const WRITTEN = /\.(json|csv)$/i
export const LIBRARY_FILES = 'image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif,.json,.csv,.zip'
/** For a file input that takes a folder with all in it. */
export const FOLDER = { webkitdirectory: '' } as object
const MOST_PHOTOS = 5000
const LARGEST = 40_000_000

/** Past this many photos smaller copies are kept, and past this share of the room that is left. */
const MANY = 300
const SHARE = 0.6
/** The long side of a copy: signs and the lie of a kerb can still be read. */
export const COPY_SIDE = 1800
/** A photo of all round has the same pixels to share among six times the view. */
const PANO_SIDE = 4096

/** A photo that is fetched only when its turn comes, and what is known of it beforehand. */
export interface Source {
  name: string
  size: number
  type: string
  open: () => Promise<File>
  /** For its record, if it is a new one. */
  said?: Pick<LibraryPhoto, 'from' | 'set' | 'title' | 'building' | 'level' | 'camera' | 'how' | 'check' | 'fix'>
}
const isSource = (file: File | Source): file is Source => 'open' in file
const sourceOf = (file: File): Source => ({
  name: file.name,
  size: file.size,
  type: file.type,
  open: () => Promise.resolve(file),
})

/** The files, with each archive's own files in its place. */
async function unpacked(files: readonly (File | Source)[], problems: string[]): Promise<Source[]> {
  const all: Source[] = []
  for (const file of files) {
    if (isSource(file)) {
      all.push(file)
      continue
    }
    if (!/\.zip$/i.test(file.name)) {
      all.push(sourceOf(file))
      continue
    }
    try {
      for (const { path, size, open } of await zipEntries(file)) {
        const name = path.split('/').pop() ?? ''
        if (name.startsWith('.') || path.startsWith('__MACOSX/') || !(PHOTO.test(name) || WRITTEN.test(name))) continue
        all.push({ name, size, type: '', open: async () => new File([await open()], name) })
      }
    } catch (error) {
      problems.push(`${file.name} could not be opened. ${error instanceof Error ? error.message : ''}`.trim())
    }
  }
  if (all.length > MOST_PHOTOS) problems.push(`Only the first ${MOST_PHOTOS} files were read. Add the rest after.`)
  return all.slice(0, MOST_PHOTOS)
}

export async function hashOf(bytes: ArrayBuffer) {
  return (await sha256Hex(bytes)).slice(0, 32)
}

/** What the phone recorded, and when: for the record, whatever its place becomes later. */
export function recorded(exif: ExifReading): Pick<LibraryPhoto, 'time' | 'phone'> {
  const { position, heading, tilt } = exif
  const phone = phoneOf({
    lng: position?.lng,
    lat: position?.lat,
    error: exif.horizontalErrorMeters,
    height: exif.altitudeMeters,
    bearing: heading?.degrees,
    pitch: tilt?.pitch,
    roll: tilt?.roll,
    hfov: exif.fov?.horizontal,
    g: tilt?.g,
    ...(heading && heading.reference !== 'true' && { compass: heading.reference }),
  })
  // The lens alone says nothing of where or how it was held.
  const useful = phone && (position || heading || tilt)
  return { ...(exif.takenExactly && { time: exif.takenExactly }), ...(useful && { phone }) }
}

/** Whether to keep smaller copies: a great many photos, or more than there is comfortably room for. */
async function short(there: number, photos: readonly Source[]) {
  if (server || there + photos.length > MANY) return true
  try {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate()
    const need = photos.reduce((sum, { size }) => sum + size, 0)
    return quota > 0 && need > SHARE * (quota - usage)
  } catch {
    return false
  }
}

export interface Read {
  /** Photos that were not in the library, and things. */
  added: number
  /** Records that were here and that a file knew more of. */
  updated: number
  /** Photos whose picture came with these files. */
  pictured: string[]
  /** Those of them that had no record yet. */
  fresh: string[]
  /** Photos that were here with their picture, so their file was left. */
  here: string[]
  /** Files with the same contents as another one of these. */
  twice: number
  problems: string[]
}

/** Reads the files into the library, which is asked for and changed one photo at a time: a person may be at work in it. */
export async function readIntoLibrary(
  files: readonly (File | Source)[],
  {
    library,
    put,
    putThings,
    pictured,
    ground,
    keep,
    progress,
    signal,
  }: {
    library: () => readonly LibraryPhoto[]
    put: (photos: LibraryPhoto[]) => void
    putThings: (things: readonly Thing[]) => number
    /** Records that have their picture here. */
    pictured: ReadonlySet<string>
    ground?: GroundHeight
    /** Keeps a photo's small picture, and its file where one is given. */
    keep: (id: string, picture: Blob, file?: File) => Promise<void>
    progress: (done: number, of: number) => void
    signal: AbortSignal
  },
): Promise<Read> {
  const read: Read = { added: 0, updated: 0, pictured: [], fresh: [], here: [], twice: 0, problems: [] }
  const { problems } = read
  const newId = () => crypto.randomUUID()
  const all = await unpacked(files, problems)
  const now = new Date().toISOString()
  // What is written about the photos first, so each photo finds its own record.
  for (const source of all.filter(({ name }) => WRITTEN.test(name)))
    try {
      const text = await (await source.open()).text()
      const table = /\.csv$/i.test(source.name)
      const things = table ? [] : readThings(text)
      let facts: PhotoFacts[] = []
      try {
        facts = table ? readLibraryTable(text, ground) : readLibraryFile(text)
      } catch (error) {
        // A list of things alone has no photos to read.
        if (!things.length) throw error
      }
      const was = new Map(library().map((photo) => [photo.id, JSON.stringify(photo)]))
      const next = merged(library(), facts, newId)
      read.updated += next.photos.filter(
        (photo) => was.has(photo.id) && was.get(photo.id) !== JSON.stringify(photo),
      ).length
      if (facts.length) put(next.photos)
      read.added += next.added + (things.length && putThings(things))
    } catch (error) {
      problems.push(`${source.name}: ${error instanceof Error ? error.message : 'It could not be read.'}`)
    }
  const photos = all.filter(({ name, type }) => PHOTO.test(name) || type.startsWith('image/'))
  const here = new Set(pictured)
  /** Read or being read now, so a photo chosen twice is one record. */
  const seen = new Set<string>()
  let copies = photos.length > 0 && (await short(here.size, photos))
  let copied = 0
  let unkept = 0
  let done = 0
  progress(0, photos.length)

  /** The photo itself while there is room, else a smaller copy, else its small picture. The copy's hash if one is kept. */
  async function store(
    id: string,
    source: Source,
    file: File,
    bytes: ArrayBuffer,
    picture: Blob,
    side: number,
    made?: Blob,
  ) {
    if (!copies)
      try {
        await keep(id, picture, file)
        return
      } catch {
        copies = true
      }
    const copy = made ?? (await readCampusPhoto(file, bytes, signal, side)).copy
    try {
      const kept = copy && new File([copy], source.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
      await keep(id, picture, kept ?? file)
      if (!kept) return
      copied++
      return await hashOf(await kept.arrayBuffer())
    } catch {
      await keep(id, picture)
      unkept++
    }
  }

  async function readOne(source: Source) {
    if (source.size > LARGEST) throw Error('It is larger than 40 MB.')
    const file = await source.open()
    const bytes = await file.arrayBuffer()
    const hash = await hashOf(bytes)
    if (seen.has(hash)) {
      read.twice++
      return
    }
    seen.add(hash)
    const change = (id: string, patch: Partial<LibraryPhoto>) =>
      put(library().map((photo) => (photo.id === id ? { ...photo, ...patch } : photo)))
    const known = library().find((photo) => photo.hash === hash || photo.copy === hash)
    if (known && here.has(known.id)) {
      read.here.push(known.id)
      // One added before the page kept all that the phone recorded gets it now.
      if (known.hash !== hash || (known.phone && known.time) || !known.width || !known.height) return
      const more = recorded(await readCampusTags(bytes, { width: known.width, height: known.height }))
      if (more.phone || more.time) change(known.id, { ...more, changed: now })
      return
    }
    const side = recordFor(library(), { name: source.name, hash }, here)?.pano ? PANO_SIDE : COPY_SIDE
    const photo = await readCampusPhoto(file, bytes, signal, copies ? side : undefined, !!server)
    const picture = await smallPicture(photo.pixels)
    signal.throwIfAborted()
    // Nothing waits between looking for its record and claiming it: another photo is being read beside this one.
    const mine = recordFor(library(), { name: source.name, hash }, here)
    const id = mine?.id ?? newId()
    here.add(id)
    let copy: string | undefined
    let room = true
    try {
      copy = await store(id, source, file, bytes, picture, side, photo.copy)
    } catch (error) {
      if (signal.aborted) throw error
      here.delete(id)
      room = false
    }
    // As it is now, which may be after a person changed it.
    const record = library().find((one) => one.id === id)
    // A file under the name of a record that has another's contents is a copy of that photo.
    const other = !!record?.hash && record.hash !== hash
    const facts: PhotoFacts = { name: record?.name ?? source.name, ...(other ? { copy: hash } : { hash }) }
    if (copy) facts.copy = copy
    // Points are paired on the photo at its own size.
    if (!other || !record?.width) Object.assign(facts, { width: photo.width, height: photo.height })
    const phone = recorded(photo.exif)
    if (!record?.time) facts.time = phone.time
    if (!record?.phone) facts.phone = phone.phone
    const gps = photo.exif.position
    // A place that was worked out beforehand is better than the phone's.
    if (!record?.camera && !record?.spot && gps && !(!record && source.said?.camera)) {
      const elevation = eyeHeight((record ?? source.said)?.level, ground?.([gps.lng, gps.lat]))
      // A phone's own direction is often far out, so the match stays rough.
      if (photo.exif.heading)
        Object.assign(facts, {
          camera: cameraOf(cameraFromEye(photo, { ...gps, elevation })),
          how: BY_PHONE,
          check: 'rough',
        })
      else facts.spot = { lng: gps.lng, lat: gps.lat }
    }
    if (!record?.taken && photo.exif.takenAt) facts.taken = photo.exif.takenAt
    if (record) put(library().map((one) => (one === record ? joined(record, facts) : one)))
    else {
      put([...library(), { ...source.said, ...facts, id, changed: now }])
      read.added++
      read.fresh.push(id)
    }
    if (!room) throw Error('Its place is on the map, but this browser has no room for its picture.')
    read.pictured.push(id)
  }

  const waiting = [...photos]
  const lane = async () => {
    for (let source = waiting.shift(); source; source = waiting.shift()) {
      signal.throwIfAborted()
      try {
        await readOne(source)
      } catch (error) {
        if (signal.aborted) throw error
        problems.push(`${source.name}: ${error instanceof Error ? error.message : 'It could not be read.'}`)
      }
      progress(++done, photos.length)
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, heicDecodeConcurrency())) }, lane))
  } catch (error) {
    // Stopped: what was read is in the library already.
    if (!signal.aborted) throw error
  }
  if (copied && !server)
    problems.unshift(
      `To save room, ${copied === 1 ? 'a smaller copy' : `smaller copies of ${copied} photos`} (${COPY_SIDE} pixels long) ${copied === 1 ? 'was' : 'were'} kept here. Keep your own files.`,
    )
  if (unkept) problems.unshift(`There was only room for the small picture of ${unkept} photos.`)
  return read
}
