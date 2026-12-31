import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { backupWriter, newBackupCode, readBackup, readBackupCode, type BackupCipher } from './format'

const { subtle } = webcrypto
const imported = (key: Uint8Array) => subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt'])
/** Node's own AES-GCM: a file this reads is one any standard implementation reads. */
const cipher: BackupCipher = {
  random: (n) => webcrypto.getRandomValues(new Uint8Array(n)),
  sha256: async (bytes) => new Uint8Array(await subtle.digest('SHA-256', bytes)),
  seal: async (key, iv, plain, additionalData) =>
    new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await imported(key), plain)),
  open: async (key, iv, sealed, additionalData) =>
    new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, await imported(key), sealed)),
}

async function make(entries: [string, Uint8Array][], code = newBackupCode(cipher)) {
  const parts: Uint8Array[] = []
  const writer = await backupWriter(cipher, code, (bytes) => void parts.push(bytes))
  for (const [name, bytes] of entries) await writer.add(name, bytes)
  await writer.finish()
  return { code, file: new Uint8Array(Buffer.concat(parts)) }
}
async function open(file: Uint8Array, code: string) {
  const entries: [string, Uint8Array][] = []
  const source = { size: file.length, read: (at: number, n: number) => file.slice(at, at + n) }
  await readBackup(cipher, code, source, (name, bytes) => void entries.push([name, bytes]))
  return entries
}
const text = (s: string) => new Uint8Array(Buffer.from(s))
const large = Uint8Array.from({ length: 2_500_000 }, (_, i) => (i * 7) % 251)

describe('encrypted backup', () => {
  it('returns every entry, over several frames, and hides names and contents', async () => {
    const entries: [string, Uint8Array][] = [
      ['state.json', text('{"camp":"secret meadow"}')],
      ['photos/a.jpg', large],
      ['empty', new Uint8Array(0)],
    ]
    const { code, file } = await make(entries)
    const back = await open(file, code.toLowerCase().replace(/-/g, ' '))
    expect(back.map(([name, bytes]) => [name, bytes.length])).toEqual(entries.map(([n, b]) => [n, b.length]))
    expect(Buffer.from(back[1][1]).equals(Buffer.from(large))).toBe(true)
    const raw = Buffer.from(file).toString('latin1')
    expect(raw).not.toContain('secret')
    expect(raw).not.toContain('photos/')
    expect(await open((await make([])).file, code).catch((e: Error) => e.message)).toMatch(/does not open/)
  })
  it('refuses a wrong code, a changed byte, a cut-off file and reordered or added frames', async () => {
    const { code, file } = await make([['a', large]])
    await expect(open(file, newBackupCode(cipher))).rejects.toThrow(/does not open/)
    await expect(open(file, 'short')).rejects.toThrow(/26/)
    const touched = file.slice()
    touched[1_500_000] ^= 1
    await expect(open(touched, code)).rejects.toThrow(/damaged/)
    const frame = 5 + (1 << 20) + 16
    await expect(open(file.slice(0, 24 + frame * 2), code)).rejects.toThrow(/damaged/)
    // The same frames, the first left out, then the second marked as the last.
    const missing = new Uint8Array([...file.slice(0, 24), ...file.slice(24 + frame)])
    await expect(open(missing, code)).rejects.toThrow()
    const ended = file.slice(0, 24 + frame * 2)
    ended[24 + frame] = 1
    await expect(open(ended, code)).rejects.toThrow(/damaged/)
    await expect(open(new Uint8Array([...file, 0]), code)).rejects.toThrow(/damaged/)
    await expect(open(text('PK not a backup at all, sorry'), code)).rejects.toThrow(/Choose/)
  })
  it('never seals two backups alike', async () => {
    const code = newBackupCode(cipher)
    const [a, b] = await Promise.all([make([['a', text('x')]], code), make([['a', text('x')]], code)])
    expect(Buffer.from(a.file).equals(Buffer.from(b.file))).toBe(false)
  })
})

it('reads a code as people copy it', () => {
  const code = newBackupCode(cipher)
  expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){5}[0-9A-HJKMNP-TV-Z]$/)
  expect(readBackupCode(' ' + code.toLowerCase())).toBe(code.replace(/-/g, ''))
  expect(readBackupCode('O'.repeat(13) + 'l'.repeat(13))).toBe('0'.repeat(13) + '1'.repeat(13))
  expect(readBackupCode(code + '0')).toBeUndefined()
  expect(readBackupCode('U'.repeat(26))).toBeUndefined()
})
