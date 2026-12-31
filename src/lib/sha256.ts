import { hexOf } from './bytes'

/**
 * The SHA-256 of bytes, or of a text's UTF-8, in lowercase hexadecimal. Web Crypto does it, which a
 * browser gives a page only over HTTPS or on localhost; elsewhere this says so.
 */
export async function sha256Hex(data: Uint8Array | ArrayBuffer | string): Promise<string> {
  if (!globalThis.crypto?.subtle)
    throw Error('Checking a file’s contents needs a page opened over HTTPS or on localhost.')
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return hexOf(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
}
