import { SelectField } from '@/components/ui/form-field'
import { CABIN_COLOURS, CABINS, FLOODLIGHTS, lightsNote, OTHERS, type DressChoice, type NightSkiing } from './rideDress'
import type { SkiHill } from './skiHill'

/** The ride's lit runs and, where a hill has a gondola, its cabins: for the look of it, and never what the resort has. */
export function RideDressFields({
  value,
  onChange,
  hill,
  nightSkiing,
}: {
  value: DressChoice
  onChange: (value: DressChoice) => void
  hill: SkiHill
  nightSkiing: NightSkiing | null
}) {
  const field = <K extends keyof DressChoice>(
    key: K,
    label: string,
    options: ReadonlyArray<{ value: DressChoice[K]; label: string }>,
  ) => (
    <SelectField
      label={label}
      value={value[key]}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next)
        if (chosen) onChange({ ...value, [key]: chosen.value })
      }}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </SelectField>
  )
  const mapped = hill.runs.filter((run) => run.parts.some((part) => part.lit)).length
  return (
    <div className="space-y-2" role="group" aria-label="Lights, skiers and cabins">
      {field('floodlights', 'Floodlights after dark', FLOODLIGHTS)}
      <p className="text-xs text-muted-foreground">
        {lightsNote(value.floodlights, nightSkiing, mapped, hill.floodlights)}{' '}
        {nightSkiing && value.floodlights === 'known' && !mapped && !hill.floodlights && (
          <a href={nightSkiing.source} target="_blank" rel="noreferrer" className="underline">
            Hours, read {nightSkiing.read}
          </a>
        )}
      </p>
      {field('others', 'Other skiers', OTHERS)}
      {value.others !== 'none' && (
        <p className="text-xs text-muted-foreground">Made up, for company. They do not show which runs are open.</p>
      )}
      {hill.lifts.some((lift) => lift.kind === 'gondola') && (
        <div className="grid grid-cols-2 gap-2">
          {field('cabin', 'Gondola cabins', CABINS)}
          {field('cabinPaint', 'Cabin colour', CABIN_COLOURS)}
        </div>
      )}
    </div>
  )
}
