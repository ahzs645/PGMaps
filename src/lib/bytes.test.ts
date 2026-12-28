import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { crc32, dataUrlBytes, fromBase64, fromBase64Url, hexOf, toBase64, toBase64Url } from './bytes'
import { sha256Hex } from './sha256'

const every = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 31 + (i >> 8)) & 255)
const text = (s: string) => new TextEncoder().encode(s)

describe('base64', () => {
  it('matches Node and reads back, past the length one call can take', () => {
    expect(toBase64(every)).toBe(Buffer.from(every).toString('base64'))
    expect(fromBase64(toBase64(every))).toEqual(every)
    expect(toBase64(every.slice().buffer)).toBe(toBase64(every))
    expect(toBase64(every.subarray(3, 9))).toBe(Buffer.from(every.subarray(3, 9)).toString('base64'))
    expect(toBase64(new Uint8Array())).toBe('')
  })

  it('has a form for links', () => {
    const bytes = Uint8Array.of(251, 255, 254, 1)
    expect(toBase64Url(bytes)).toBe('-__-AQ')
    expect(fromBase64Url('-__-AQ')).toEqual(bytes)
  })

  it('refuses what is not base64', () => {
    expect(() => fromBase64('not base64!')).toThrow()
  })

  it('reads a data URL', () => {
    expect(dataUrlBytes('data:image/png;base64,aGk=')).toEqual(text('hi'))
  })
})

describe('sums', () => {
  it('hashes bytes, a buffer and a text alike', async () => {
    const hash = createHash('sha256').update('Kéyoh').digest('hex')
    expect(await sha256Hex('Kéyoh')).toBe(hash)
    expect(await sha256Hex(text('Kéyoh'))).toBe(hash)
    expect(await sha256Hex(text('Kéyoh').slice().buffer)).toBe(hash)
    expect(hexOf(Uint8Array.of(0, 15, 255))).toBe('000fff')
  })

  it('has the CRC-32 check value', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
    expect(crc32(text('56789'), crc32(text('1234')))).toBe(0xcbf43926)
  })
})
