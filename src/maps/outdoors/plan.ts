import createWebShareEngine from '@firstform/json-url/web-share'
import { normalizeOutdoorsPlan, type OutdoorsPlan } from './planModel'
export * from './planModel'
// --- URL sharing -----------------------------------------------------------

const planShareEngine = createWebShareEngine<OutdoorsPlan>({
  codecs: ['raw', 'lz'],
  maxLength: 12000,
  skipUnsupportedCodecs: true,
})

export function encodeOutdoorsPlanToken(plan: OutdoorsPlan): Promise<string> {
  return planShareEngine.compress(plan)
}

export async function decodeOutdoorsPlanToken(token: string): Promise<OutdoorsPlan | null> {
  const decoded = await planShareEngine.tryDecompress(token, null as unknown as OutdoorsPlan, {
    deURI: true,
  })
  return normalizeOutdoorsPlan(decoded)
}
