import { useAtomValue } from '@effect/atom-react'
import { useSavedMapStyles } from '@/components/map/savedMapStyles'
import { projectAtom } from '../state/fieldNotes'

export function useProjectStyles(field: boolean) {
  const p = useAtomValue(projectAtom)
  return useSavedMapStyles(field ? p.maps?.[p.activeMap ?? -1] : undefined)
}
