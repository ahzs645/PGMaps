/** expo-crypto's AES, digest and random bytes over Node's, for tests that seal and open files. */
import { webcrypto } from 'node:crypto'

const { subtle } = webcrypto
type Bytes = Uint8Array<ArrayBuffer>
type Options = { nonce: { bytes: Bytes }; additionalData: Bytes }
const aes = (raw: Bytes) => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])

export class AESEncryptionKey {
  constructor(readonly raw: Bytes) {}
  static async import(raw: Bytes) {
    return new AESEncryptionKey(raw)
  }
}
export const AESSealedData = { fromParts: (iv: Bytes, sealed: Bytes) => ({ iv, sealed }) }
export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' }
export const randomUUID = () => webcrypto.randomUUID()
export const getRandomBytes = (n: number) => webcrypto.getRandomValues(new Uint8Array(n))
export const digest = (name: string, bytes: Bytes) => subtle.digest(name, bytes)
export async function aesEncryptAsync(plain: Bytes, key: AESEncryptionKey, { nonce, additionalData }: Options) {
  const sealed = await subtle.encrypt({ name: 'AES-GCM', iv: nonce.bytes, additionalData }, await aes(key.raw), plain)
  return { ciphertext: async () => new Uint8Array(sealed) }
}
export async function aesDecryptAsync(
  { iv, sealed }: { iv: Bytes; sealed: Bytes },
  key: AESEncryptionKey,
  { additionalData }: { additionalData: Bytes },
) {
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, await aes(key.raw), sealed))
}
