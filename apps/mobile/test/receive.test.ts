import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { offerAddress, offerLink, SENT_PART } from '@/lib/transfer'
import { serveOnce } from '../../../scripts/send-to-phone'
import { receiveFile } from '../src/library/receive'
import { incomingLink, nextIncoming } from '../src/navigation/inbox'
import { storage } from './fileSystem'

vi.mock('expo-crypto', () => import('./phoneCrypto'))
vi.mock('expo-file-system', async () => {
  const { Directory, File, storage } = await import('./fileSystem')
  return { Directory, File, Paths: { cache: storage, document: storage } }
})
vi.mock('expo-constants', () => ({ default: {} }))
vi.mock('expo/fetch', () => ({ fetch: globalThis.fetch }))
afterEach(() => rmSync(storage, { recursive: true, force: true }))
const kept = () => (existsSync(storage) ? readdirSync(storage) : [])
const wrong = 'ZZZZZZZZZZZZZZZZZZZZZZZZZZ'

it('carries a file from the script to the phone, once', async () => {
  // Larger than one part, so it arrives in pieces.
  const sent = Uint8Array.from({ length: SENT_PART + 70_000 }, (_, i) => (i * 31) % 251)
  const { offer, done } = await serveOnce('BC trails.zip', sent, '127.0.0.1')
  const said: string[] = []
  const received = await receiveFile(offer, (label) => said.push(label))
  expect(received.name).toBe('BC trails.zip')
  expect(readFileSync(received.file.uri).equals(sent)).toBe(true)
  expect(said.at(-1)).toBe('Checking the file…')
  expect(await done).toBe(true)
  received.discard()
  expect(kept()).toEqual([])
  await expect(receiveFile(offer, () => {})).rejects.toThrow('Could not reach the computer')
  expect(kept()).toEqual([])
})

it('gives nothing to anyone without the code', async () => {
  const secret = 'my cabin is at 53.9'
  const server = await serveOnce('cabin.gpx', new TextEncoder().encode(secret), '127.0.0.1')
  const { offer } = server
  expect((await fetch(offerAddress({ ...offer, token: '0'.repeat(32) }))).status).toBe(404)
  const other = await serveOnce('cabin.gpx', new TextEncoder().encode(secret), '127.0.0.1')
  const overheard = Buffer.from(await (await fetch(offerAddress(other.offer))).arrayBuffer())
  expect(overheard.includes('cabin')).toBe(false)
  await expect(receiveFile({ ...offer, code: wrong }, () => {})).rejects.toThrow('does not open')
  expect(kept()).toEqual([])
  server.close()
})

it('refuses a kind of file the phone does not open', async () => {
  const { offer } = await serveOnce('../../notes.pdf', new Uint8Array(10), '127.0.0.1')
  await expect(receiveFile(offer, () => {})).rejects.toThrow('GPX')
  expect(kept()).toEqual([])
})

it('waits in the inbox for the person to agree', () => {
  const offer = { host: '192.168.1.20', port: 51234, token: 'ab'.repeat(16), code: wrong }
  const item = incomingLink(offerLink(offer))
  expect(item).toMatchObject({ kind: 'receive', offer })
  expect(incomingLink(offerLink(offer).replace('192.168.1.20', '8.8.8.8'))).toBeUndefined()
  // An open Mini maps form takes only another mini map link.
  expect(nextIncoming([item!], 'mini-map', false)).toBeUndefined()
  expect(nextIncoming([item!], true, false)).toBe(item)
})
