import { useAtom } from '@effect/atom-react'
import { CheckboxField } from '@/components/ui/form-field'
import { fencesShownAtom, signsShownAtom, treesShownAtom } from './state/standing'

/** What stands outdoors and shows when asked for, under the basemaps. There is no choice of what is being edited. */
export function StandingChoice({ editing }: { editing?: 'signs' | 'fences' }) {
  const [signs, setSigns] = useAtom(signsShownAtom)
  const [fences, setFences] = useAtom(fencesShownAtom)
  const [trees, setTrees] = useAtom(treesShownAtom)
  return (
    <div role="group" aria-label="Show outdoors" className="mt-2 space-y-1.5 sm:mt-3">
      {/* A phone's panel begins right under this menu. */}
      <p aria-hidden="true" className="hidden text-xs font-medium text-muted-foreground sm:block">
        Show outdoors
      </p>
      <div className="flex gap-4">
        {editing !== 'signs' && <CheckboxField label="Signs" checked={signs} onCheckedChange={setSigns} />}
        {editing !== 'fences' && <CheckboxField label="Fences" checked={fences} onCheckedChange={setFences} />}
        <CheckboxField label="Trees" checked={trees} onCheckedChange={setTrees} />
      </div>
    </div>
  )
}
