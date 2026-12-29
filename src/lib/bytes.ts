/**
 * Bytes as text and back: base64, base64 for a link, hexadecimal, and the CRC-32 that ZIP, PNG and XZ
 * files carry. A SHA-256 is `sha256.ts`. Portable: `btoa` and `atob`, no DOM.
 */

type Bytes = Uint8Array | ArrayBuffer
const view = (bytes: Bytes) => (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))

/** Bytes as base64. Written in runs: one call with every byte as an argument overflows the stack on a large file. */
export function toBase64(bytes: Bytes): string {
  const data = view(bytes)
  let binary = ''
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * The bytes of a base64 text; throws as `atob` does when it is not one. A loop over a sized array:
 * `Uint8Array.from(text, mapper)` walks the text by code point and froze the tab on a large file.
 */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** The bytes of a `data:…;base64,` URL. */
export const dataUrlBytes = (url: string) => fromBase64(url.slice(url.indexOf(',') + 1))

/** Base64 with the characters a link can hold, and no padding. */
export const toBase64Url = (bytes: Bytes) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
/** Padded again before reading: browsers take it without, a phone's engine need not. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return fromBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
}

/** Bytes as lowercase hexadecimal. */
export const hexOf = (bytes: Bytes) => Array.from(view(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')

let crcTable: Uint32Array | undefined
/** The CRC-32 of ZIP, PNG and XZ files; `previous` carries on from the bytes before these. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
  })
  let crc = previous ^ 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
