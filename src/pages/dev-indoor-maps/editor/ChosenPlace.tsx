import { buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { cn } from '@/lib/utils'
import { storeyName } from '../mapFloors'
import { metresText, positionText } from './positions'
import type { Selection, Spot } from './registry'

/** Where the chosen thing is, to copy. */
export function ChosenPlace({ selection, spot }: { selection: Selection; spot: Spot }) {
  const rows = [
    { label: 'Latitude, longitude', text: positionText(spot.at) },
    ...(spot.floor ? [{ label: storeyName(spot.floor.storey) + ', metres', text: metresText(spot.floor) }] : []),
  ]
  return (
    <section
      aria-label="Position"
      data-testid="chosen-place"
      className="mx-3 my-2 rounded-md border bg-muted/50 px-2.5 py-1.5 text-xs"
    >
      <p className="truncate font-medium">{selection.name}</p>
      {rows.map(({ label, text }) => (
        <div key={label} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="text-muted-foreground">{label}</span>{' '}
            <span className="whitespace-nowrap tabular-nums">{text}</span>
          </span>
          <CopyButton
            text={text}
            aria-label={'Copy ' + label.toLowerCase()}
            className={cn(buttonVariants({ variant: 'ghost', size: 'xs' }), 'shrink-0')}
          />
        </div>
      ))}
    </section>
  )
}
