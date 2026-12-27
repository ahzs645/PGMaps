/** The system's own AES-256-GCM, for `@/lib/backup/format`: backups, and files sent from a computer. */
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  CryptoDigestAlgorithm,
  digest,
  getRandomBytes,
} from 'expo-crypto'
import type { BackupCipher } from '@/lib/backup/format'

export const cipher: BackupCipher = {
  random: getRandomBytes,
  // A copy: the digest reads the whole buffer behind a view.
  sha256: async (bytes) => new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes.slice())),
  async seal(key, nonce, plain, bound) {
    const sealed = await aesEncryptAsync(plain.slice(), await AESEncryptionKey.import(key), {
      nonce: { bytes: nonce },
      additionalData: bound,
    })
    return sealed.ciphertext({ includeTag: true })
  },
  open: async (key, nonce, sealed, bound) =>
    aesDecryptAsync(AESSealedData.fromParts(nonce, sealed.slice(), 16), await AESEncryptionKey.import(key), {
      additionalData: bound,
    }),
}
