/** Writes and reads encrypted backups on the phone: `@/lib/backup/format` over the system's own AES. */
import { strFromU8, strToU8 } from 'fflate'
import { File, Paths } from 'expo-file-system'
import { backupWriter, BACKUP_EXTENSION, newBackupCode, readBackup } from '@/lib/backup/format'
import { readLibraryRecords } from '@/lib/library/restore'
import type { LibraryRecords } from '@/lib/library/model'
import { fieldLibrary } from '../library/fieldLibrary'
import { backupState, restoreState, statePhotos, type RestoreSummary } from './backupState'
import { photoFile } from './expoStorage'
import { cipher } from './cipher'
import { parseAppState, serializeAppState, type AppState } from './state'
import { localDayOf } from '@/lib/localDay'

const STATE = 'field.json'
const LIBRARY = 'library.json'
const PHOTO = 'photos/'
/** A plain file name: no folder, and nothing starting with a dot. */
const PHOTO_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/

export interface MadeBackup {
  uri: string
  code: string
  bytes: number
  photos: number
  /** Photos the notes name that are no longer on this phone. */
  missing: number
}

export async function makeBackup(state: AppState, progress: (label: string) => void): Promise<MadeBackup> {
  const code = newBackupCode(cipher)
  const day = localDayOf()
  const file = new File(Paths.cache, 'PGMaps-Field-' + day + BACKUP_EXTENSION)
  if (file.exists) file.delete()
  file.create()
  try {
    const handle = file.open()
    let missing = 0
    const photos = statePhotos(state)
    try {
      const writer = await backupWriter(cipher, code, (bytes) => handle.writeBytes(bytes))
      progress('Encrypting notes and library…')
      await writer.add(STATE, strToU8(serializeAppState(backupState(state))))
      await writer.add(LIBRARY, strToU8(JSON.stringify(await fieldLibrary().records())))
      for (const [i, name] of photos.entries()) {
        progress('Encrypting photo ' + (i + 1) + ' of ' + photos.length + '…')
        const photo = photoFile(name)
        if (photo.exists) await writer.add(PHOTO + name, await photo.bytes())
        else missing++
      }
      await writer.finish()
    } finally {
      handle.close()
    }
    return { uri: file.uri, code, bytes: file.size, photos: photos.length - missing, missing }
  } catch (e) {
    if (file.exists) file.delete()
    throw e
  }
}

export type Restored = RestoreSummary & { items: number; photos: number }

/**
 * Reads the whole file before changing anything a person sees. Photos are written as they come, under names
 * nothing refers to yet, and are taken away again if the rest of the file does not check out.
 */
export async function restoreBackup(
  file: File,
  code: string,
  update: (edit: (s: AppState) => AppState) => Promise<void>,
  progress: (label: string) => void,
): Promise<Restored> {
  let backup: AppState | undefined
  let library: LibraryRecords | undefined
  let wanted = new Set<string>()
  const written: File[] = []
  const handle = file.open()
  try {
    progress('Checking the code…')
    await readBackup(
      cipher,
      code,
      {
        size: file.size,
        read(offset, length) {
          handle.offset = offset
          return handle.readBytes(length)
        },
      },
      async (name, bytes) => {
        if (name === STATE) {
          // Files of later versions are refused here, before anything is written.
          backup = backupState(parseAppState(strFromU8(bytes)))
          wanted = new Set(statePhotos(backup))
        } else if (name === LIBRARY) library = readLibraryRecords(JSON.parse(strFromU8(bytes)))
        else if (name.startsWith(PHOTO)) {
          // Only a name the checked document uses, so a file cannot be written anywhere else.
          const photo = name.slice(PHOTO.length)
          if (!wanted.has(photo) || !PHOTO_NAME.test(photo)) return
          const target = photoFile(photo)
          if (target.exists) return
          progress('Restoring photos · ' + (written.length + 1))
          written.push(target)
          await target.write(bytes)
        }
      },
    )
    if (!backup || !library) throw Error('This backup is incomplete or damaged.')
    const from = backup
    let summary: RestoreSummary | undefined
    await update((s) => {
      const result = restoreState(s, from)
      summary = result.summary
      return result.state
    })
    const photos = written.splice(0).length
    return { ...summary!, items: await fieldLibrary().restore(library), photos }
  } finally {
    handle.close()
    for (const photo of written) if (photo.exists) photo.delete()
  }
}
