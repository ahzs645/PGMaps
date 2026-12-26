import { useAtom } from '@effect/atom-react'
import { DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField } from '@/components/ui/form-field'
import type { LabelGroup } from './campusMarks'
import { labelGroups, labelsOffAtom } from './state/mapLabels'

/** Which labels the map shows. A place that is chosen or searched for shows whatever is off. */
export function LabelChoice() {
  const [off, setOff] = useAtom(labelsOffAtom)
  function show(group: LabelGroup, on: boolean) {
    const next = new Set(off)
    if (on) next.delete(group)
    else next.add(group)
    setOff(next)
  }
  return (
    <DisclosureRow title="Labels on the map" summary={off.size ? off.size + ' hidden' : undefined} className="text-sm">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {(Object.entries(labelGroups) as [LabelGroup, string][]).map(([group, label]) => (
          <CheckboxField
            key={group}
            label={label}
            checked={!off.has(group)}
            onCheckedChange={(on) => show(group, on)}
          />
        ))}
      </div>
    </DisclosureRow>
  )
}
