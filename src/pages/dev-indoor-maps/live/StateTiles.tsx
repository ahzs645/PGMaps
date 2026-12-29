import { StatGroup } from '@/components/ui/stat-group'

/** How many are in each state. A press on one shows only those, and another shows them all again. */
export function StateTiles<T extends string>({
  label,
  states,
  name,
  count,
  only,
  onOnly,
  showOnly,
}: {
  label: string
  states: readonly T[]
  name: Record<T, string>
  /** Undefined while the things to count are still loading. */
  count?: (state: T) => number
  only: T | undefined
  onOnly: (state: T | undefined) => void
  /** What a press does, for a screen reader: “Show only open doors”. */
  showOnly: (name: string) => string
}) {
  return (
    <StatGroup
      aria-label={label}
      variant="tiles"
      columns={states.length > 3 ? 4 : 3}
      size="sm"
      items={states.map((state) => ({
        key: state,
        label: name[state],
        value: count ? count(state) : '',
        loading: !count,
        onToggle: () => onOnly(only === state ? undefined : state),
        pressed: only === state,
        toggleLabel: showOnly(name[state].toLowerCase()),
      }))}
    />
  )
}
