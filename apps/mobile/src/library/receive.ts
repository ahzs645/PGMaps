/**
 * A file sent from a computer on the same network (docs/library-and-sharing.md, **From a computer**).
 * Fetched sealed, then opened with the code that was scanned: what arrives is exactly what was sent, or
 * nothing is kept.
 */
import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { readBackup } from '@/lib/backup/format'
import { MAX_SENT_BYTES, offerAddress, sendProblem, type Offer } from '@/lib/transfer'
import { cipher } from '../storage/cipher'

const UNREACHABLE =
  'Could not reach the computer. Keep both on the same Wi-Fi, allow PGMaps Field to use the local network if it asks, and scan the code again.'
const STALLED_MS = 20_000
/** Sealing adds a few bytes to every megabyte. */
const MOST = MAX_SENT_BYTES + 1024 * 1024
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1) + ' MB'

export interface Received {
  file: File
  name: string
  /** Call once the file has been imported or refused. */
  discard(): void
}

export async function receiveFile(offer: Offer, progress: (label: string) => void): Promise<Received> {
  const folder = new Directory(Paths.cache, 'received-' + randomUUID())
  const discard = () => {
    if (folder.exists) folder.delete()
  }
  folder.create()
  try {
    const sealed = new File(folder, 'sealed')
    await download(offerAddress(offer), sealed, (bytes) => progress('Receiving · ' + mb(bytes)))
    progress('Checking the file…')
    const { file, name } = await open(sealed, offer.code, folder)
    sealed.delete()
    const problem = sendProblem(name, file.size)
    if (problem) throw Error(problem)
    return { file, name, discard }
  } catch (e) {
    discard()
    throw e
  }
}

async function download(url: string, to: File, received: (bytes: number) => void) {
  const controller = new AbortController()
  let timer = setTimeout(() => controller.abort(), STALLED_MS)
  const alive = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), STALLED_MS)
  }
  to.create()
  const handle = to.open()
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'error', credentials: 'omit' }).catch(
      () => {
        throw Error(UNREACHABLE)
      },
    )
    if (response.status !== 200) throw Error('That code has been used or has run out. Send the file again.')
    const expected = Number(response.headers.get('content-length'))
    if (expected > MOST) throw Error('This file is too large.')
    const reader = response.body?.getReader()
    if (!reader) throw Error(UNREACHABLE)
    let bytes = 0
    let shown = 0
    try {
      for (;;) {
        const chunk = await reader.read().catch(() => {
          throw Error('The connection was lost. Scan the code again.')
        })
        if (chunk.done) break
        alive()
        bytes += chunk.value.byteLength
        if (bytes > MOST) throw Error('This file is too large.')
        await handle.writeBytes(chunk.value)
        if (bytes - shown > 1024 * 1024) received((shown = bytes))
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
  } finally {
    clearTimeout(timer)
    handle.close()
  }
}

/** The parts of the one file, one after another, all under its name. */
async function open(sealed: File, code: string, folder: Directory) {
  let name: string | undefined
  // The name comes from the other computer, so it is shown but never used as a path.
  const file = new File(folder, 'opened')
  file.create()
  const from = sealed.open()
  const to = file.open()
  try {
    await readBackup(
      cipher,
      code,
      {
        size: sealed.size,
        read(offset, length) {
          from.offset = offset
          return from.readBytes(length)
        },
      },
      async (part, bytes) => {
        if (name !== undefined && name !== part) throw Error('This is not one file sent from a computer.')
        name = part
        await to.writeBytes(bytes)
      },
    )
  } finally {
    from.close()
    to.close()
  }
  if (!name || name.length > 200) throw Error('This is not one file sent from a computer.')
  return { file, name }
}
