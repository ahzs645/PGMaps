import { fetchJson } from '@/lib/fetchJson'
import { readEnmods, type EnmodsData } from './snapshot'

export * from './snapshot'

export function loadEnmods(signal: AbortSignal): Promise<EnmodsData> {
  return readEnmods(<T>(path: string) => fetchJson<T>(path, signal))
}
