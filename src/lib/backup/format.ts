/**
 * An encrypted backup file (`docs/library-and-sharing.md`, **Backups**): a list of named entries sealed with
 * AES-256-GCM in frames of a megabyte, so a phone never holds the whole file. The key comes from a random
 * 130-bit code the app makes and the person keeps; there is no passphrase to guess, and nothing in the file
 * says what is inside.
 *
 *     "PGMBACK1"  8 bytes
 *     salt       16 bytes
 *     frame       last (1 byte, 0 or 1) · length (4 bytes, big-endian) · ciphertext and 16-byte tag
 *
 * A frame's number and its `last` flag are authenticated with it, so frames cannot be reordered, dropped or
 * cut off. The key is used for one file only, which is what lets a frame's number be its nonce.
 *
 * Pure: the caller passes the cipher and the file. No DOM, React Native or Node access.
 */
import { strFromU8, strToU8 } from 'fflate'

export const BACKUP_MAGIC = 'PGMBACK1'
export const BACKUP_EXTENSION = '.pgmaps-backup'
const SALT = 16
const HEADER = BACKUP_MAGIC.length + SALT
const FRAME = 1 << 20
const TAG = 16
/** No entry is larger: a photo is a few megabytes, a phone's whole notebook some tens. */
const MAX_ENTRY = 256 * 1024 * 1024

export interface BackupCipher {
  random(bytes: number): Uint8Array
  sha256(bytes: Uint8Array): Promise<Uint8Array>
  /** AES-256-GCM: the ciphertext followed by its 16-byte tag. */
  seal(key: Uint8Array, nonce: Uint8Array, plain: Uint8Array, bound: Uint8Array): Promise<Uint8Array>
  /** Rejects when the tag does not match. */
  open(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, bound: Uint8Array): Promise<Uint8Array>
}

/* ---------------------------------------------------------------- the code */

/** Crockford's base 32: no I, L, O or U, so a code read aloud or copied by hand survives. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 26

export function newBackupCode(cipher: Pick<BackupCipher, 'random'>) {
  // 32 divides 256, so the low five bits of a random byte are evenly spread.
  return formatBackupCode(Array.from(cipher.random(CODE_LENGTH), (byte) => ALPHABET[byte & 31]).join(''))
}

const formatBackupCode = (code: string) => code.replace(/(.{5})(?=.)/g, '$1-')

/** A typed code without its spacing, or undefined when it is not one. */
export function readBackupCode(typed: string): string | undefined {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : undefined
}

function keyFor(cipher: BackupCipher, code: string, salt: Uint8Array) {
  const clean = readBackupCode(code)
  if (!clean) throw Error('A backup code has 26 letters and numbers.')
  return cipher.sha256(join([strToU8('pgmaps backup 1\0' + clean), salt]))
}

/* ---------------------------------------------------------------- bytes */

function join(parts: readonly Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}
function number32(value: number) {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value)
  return bytes
}
const read32 = (bytes: Uint8Array, at = 0) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0)
const nonceFor = (frame: number) => join([new Uint8Array(8), number32(frame)])
const boundTo = (header: Uint8Array, frame: number, last: boolean) =>
  join([header, number32(frame), Uint8Array.of(last ? 1 : 0)])

/* ---------------------------------------------------------------- writing */

export async function backupWriter(
  cipher: BackupCipher,
  code: string,
  write: (bytes: Uint8Array) => Promise<void> | void,
) {
  const header = join([strToU8(BACKUP_MAGIC), cipher.random(SALT)])
  const key = await keyFor(cipher, code, header.subarray(BACKUP_MAGIC.length))
  await write(header)
  let waiting: Uint8Array[] = []
  let held = 0
  let frame = 0
  async function flush(plain: Uint8Array, last: boolean) {
    const sealed = await cipher.seal(key, nonceFor(frame), plain, boundTo(header, frame, last))
    await write(join([Uint8Array.of(last ? 1 : 0), number32(sealed.length), sealed]))
    frame++
  }
  async function push(bytes: Uint8Array) {
    waiting.push(bytes)
    held += bytes.length
    // Strictly more than a frame, so the last one is never empty but for an empty backup.
    while (held > FRAME) {
      const all = join(waiting)
      await flush(all.subarray(0, FRAME), false)
      waiting = [all.slice(FRAME)]
      held = all.length - FRAME
    }
  }
  return {
    async add(name: string, bytes: Uint8Array) {
      if (bytes.length > MAX_ENTRY) throw Error('This item is too large for a backup.')
      const label = strToU8(JSON.stringify({ name, size: bytes.length }))
      await push(join([number32(label.length), label]))
      await push(bytes)
    },
    async finish() {
      await flush(join(waiting), true)
    },
  }
}

/* ---------------------------------------------------------------- reading */

export interface BackupSource {
  size: number
  read(offset: number, length: number): Promise<Uint8Array> | Uint8Array
}

const DAMAGED = 'This backup is incomplete or damaged.'

/**
 * Hands over each entry in order. Resolves only when the last frame has been read and checked, so a caller
 * keeps what it is given aside until then.
 */
export async function readBackup(
  cipher: BackupCipher,
  code: string,
  source: BackupSource,
  entry: (name: string, bytes: Uint8Array) => Promise<void> | void,
) {
  if (source.size < HEADER) throw Error('Choose a PGMaps backup file.')
  const header = await source.read(0, HEADER)
  if (header.length !== HEADER || strFromU8(header.subarray(0, BACKUP_MAGIC.length)) !== BACKUP_MAGIC)
    throw Error('Choose a PGMaps backup file.')
  const key = await keyFor(cipher, code, header.subarray(BACKUP_MAGIC.length))
  let offset = HEADER
  let frame = 0
  let ended = false
  let ready: Uint8Array = new Uint8Array(0)

  async function next() {
    if (ended) throw Error(DAMAGED)
    const lead = await source.read(offset, 5)
    if (lead.length !== 5 || lead[0] > 1) throw Error(DAMAGED)
    const length = read32(lead, 1)
    if (length < TAG || length > FRAME + TAG || offset + 5 + length > source.size) throw Error(DAMAGED)
    const sealed = await source.read(offset + 5, length)
    const last = lead[0] === 1
    let plain: Uint8Array
    try {
      plain = await cipher.open(key, nonceFor(frame), sealed, boundTo(header, frame, last))
    } catch {
      throw Error(frame ? DAMAGED : 'That code does not open this backup. Check it and try again.')
    }
    offset += 5 + length
    frame++
    ended = last
    return plain
  }
  async function take(length: number) {
    if (ready.length < length) {
      const parts = [ready]
      let held = ready.length
      while (held < length) {
        const plain = await next()
        parts.push(plain)
        held += plain.length
      }
      ready = join(parts)
    }
    const taken = ready.slice(0, length)
    ready = ready.subarray(length)
    return taken
  }

  while (true) {
    if (!ready.length) {
      if (ended) break
      ready = await next()
      if (!ready.length) continue
    }
    const length = read32(await take(4))
    if (length > 4096) throw Error(DAMAGED)
    const label = JSON.parse(strFromU8(await take(length))) as { name?: unknown; size?: unknown }
    if (typeof label.name !== 'string' || !Number.isSafeInteger(label.size)) throw Error(DAMAGED)
    const size = label.size as number
    if (size < 0 || size > MAX_ENTRY) throw Error(DAMAGED)
    await entry(label.name, await take(size))
  }
  if (offset !== source.size) throw Error(DAMAGED)
}
