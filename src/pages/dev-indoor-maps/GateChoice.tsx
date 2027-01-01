import { useAtom, useAtomValue } from '@effect/atom-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { gateChoices, type GateChoice } from './gates'
import { buildingLookAtom } from './state/buildingLook'
import { gateAtom } from './state/gates'

const options = (Object.keys(gateChoices) as GateChoice[]).map((value) => ({ value, label: gateChoices[value] }))

/** Whether the folding gate across the Bookstore is shut. */
export function GateField({ value, onChange }: { value: GateChoice; onChange: (value: GateChoice) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">Bookstore gate</p>
      <SegmentedControl label="Bookstore gate" size="sm" value={value} onChange={onChange} options={options} />
    </div>
  )
}
/** The same on the campus map, which has the gate in real materials only. */
export function GateOnMap() {
  const [value, setValue] = useAtom(gateAtom)
  if (useAtomValue(buildingLookAtom) !== 'real') return null
  return (
    <div className="mt-2 sm:mt-3">
      <GateField value={value} onChange={setValue} />
    </div>
  )
}
