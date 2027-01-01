import { useRead } from '@/lib/state/web/hooks'
import { registerAtom, noRegisterAtom, noStatusAtom, statusAtom } from './registers'

/** An inactive layer contributes neither a loading indicator nor an error. */
export function useRegister<T>(url: string | null) {
  const { data, loading, error, retry } = useRead(url ? registerAtom(url) : noRegisterAtom)
  return { data: (data ?? null) as T | null, loading: !!url && loading, error: error || null, retry }
}

export const useCurrentFires = (enabled: boolean) => useRead(enabled ? statusAtom : noStatusAtom)
