/**
 * Files chosen for the photo library, read: photos, a library or camera file, a table, and archives of them, such as a
 * folder downloaded from Google Drive.
 */
import { heicDecodeConcurrency } from '@/lib/heic/heicDecodeClient'
import { cameraFromEye } from '../campusPhoto'
import { readCampusPhoto, smallPicture } from '../campusPhotoFile'
import type { GroundHeight } from '../campusGround'
import {
  cameraOf,
  eyeHeight,
  joined,
  merged,
  readLibraryFile,
  readLibraryTable,
  recordFor,
  type LibraryPhoto,
  type PhotoFacts,
} from './library'

const PHOTO = /\.(jpe?g|png|webp|heic|heif)$/i
export const LIBRARY_FILES = 'image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif,.json,.csv,.zip'
const MOST_PHOTOS = 2000
const LARGEST = 40_000_000
/** Past this an archive is more than a browser holds at once. */
const LARGEST_ARCHIVE = 2_000_000_000

/** The files, with each archive's own files in its place. */
async function unpacked(files: readonly File[], problems: string[]): Promise<File[]> {
  const all: File[] = []
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      all.push(file)
      continue
    }
    try {
      const { default: JSZip } = await import('jszip')
      const archive = await JSZip.loadAsync(file)
      let bytes = 0
      for (const entry of Object.values(archive.files)) {
        const name = entry.name.split('/').pop() ?? ''
        if (entry.dir || name.startsWith('.') || entry.name.startsWith('__MACOSX/')) continue
        if (!PHOTO.test(name) && !/\.(json|csv)$/i.test(name)) continue
        const blob = await entry.async('blob')
        bytes += blob.size
        if (bytes > LARGEST_ARCHIVE || all.length >= MOST_PHOTOS) throw Error('It holds more than this page can open.')
        all.push(new File([blob], name, { lastModified: entry.date.getTime() }))
      }
    } catch (error) {
      problems.push(`${file.name} could not be opened. ${error instanceof Error ? error.message : ''}`.trim())
    }
  }
  return all
}

async function hashOf(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export interface Read {
  photos: LibraryPhoto[]
  added: number
  problems: string[]
}

/** Reads the files into the library. `keep` is given each photo's file and small picture as it is read. */
export async function readIntoLibrary(
  start: readonly LibraryPhoto[],
  files: readonly File[],
  {
    pictured,
    ground,
    keep,
    progress,
    signal,
  }: {
    /** Records that have their picture here. */
    pictured: ReadonlySet<string>
    ground?: GroundHeight
    keep: (id: string, file: File, picture: Blob) => Promise<void>
    progress: (done: number, of: number) => void
    signal: AbortSignal
  },
): Promise<Read> {
  const problems: string[] = []
  const newId = () => crypto.randomUUID()
  const all = await unpacked(files, problems)
  let library: Pick<Read, 'photos' | 'added'> = { photos: [...start], added: 0 }
  const now = new Date().toISOString()
  // What is written about the photos first, so each photo finds its own record.
  for (const file of all.filter(({ name }) => /\.(json|csv)$/i.test(name)))
    try {
      const text = await file.text()
      const facts = /\.csv$/i.test(file.name) ? readLibraryTable(text, ground) : readLibraryFile(text)
      const next = merged(library.photos, facts, newId)
      library = { photos: next.photos, added: library.added + next.added }
    } catch (error) {
      problems.push(`${file.name}: ${error instanceof Error ? error.message : 'It could not be read.'}`)
    }
  const photos = all.filter(({ name, type }) => PHOTO.test(name) || type.startsWith('image/'))
  const here = new Set(pictured)
  let done = 0
  progress(0, photos.length)
  const waiting = [...photos]
  const readOne = async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) {
      signal.throwIfAborted()
      try {
        if (file.size > LARGEST) throw Error('It is larger than 40 MB.')
        const bytes = await file.arrayBuffer()
        const hash = await hashOf(bytes)
        const known = library.photos.find((photo) => photo.hash === hash)
        if (!known || !here.has(known.id)) {
          const photo = await readCampusPhoto(file, bytes, signal)
          const picture = await smallPicture(photo.pixels)
          // Looked for again: another photo may have been read meanwhile.
          const record = recordFor(library.photos, { name: file.name, hash }, here)
          const facts: PhotoFacts = { name: file.name, hash, width: photo.width, height: photo.height }
          const gps = photo.exif.position
          if (!record?.camera && !record?.spot && gps) {
            const elevation = eyeHeight(record?.level, ground?.([gps.lng, gps.lat]))
            // A phone's own direction is often far out, so the match stays rough.
            if (photo.exif.heading)
              Object.assign(facts, {
                camera: cameraOf(cameraFromEye(photo, { ...gps, elevation })),
                how: 'Recorded by the phone',
                check: 'rough',
              })
            else facts.spot = { lng: gps.lng, lat: gps.lat }
          }
          if (!record?.taken && photo.exif.takenAt) facts.taken = photo.exif.takenAt
          const id = record?.id ?? newId()
          here.add(id)
          if (record) library.photos[library.photos.indexOf(record)] = joined(record, { ...facts, name: record.name })
          else {
            library.photos.push({ ...facts, id, changed: now })
            library.added++
          }
          await keep(id, file, picture).catch(() => {
            throw Error('This browser has no room to keep it.')
          })
        }
      } catch (error) {
        if (signal.aborted) throw error
        problems.push(`${file.name}: ${error instanceof Error ? error.message : 'It could not be read.'}`)
      }
      progress(++done, photos.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, heicDecodeConcurrency())) }, readOne))
  return { ...library, problems }
}
