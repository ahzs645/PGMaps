import { afterEach, expect, it, vi } from 'vitest'
import { sha256Hex } from './sha256'

afterEach(() => vi.unstubAllGlobals())

it('gives text and its bytes one checksum', async () => {
  const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  expect(await sha256Hex('abc')).toBe(abc)
  expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(abc)
})

it('says why where the browser gives no Web Crypto', async () => {
  vi.stubGlobal('crypto', undefined)
  await expect(sha256Hex('abc')).rejects.toThrow('HTTPS')
})
