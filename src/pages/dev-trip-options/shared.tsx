/** Small pieces every panel of the trip options page uses. */
import type { TripOptions } from '@/lib/tripOptions/model'
import { money, signed } from '@/lib/tripOptions/format'
import { cn } from '@/lib/utils'

export type Edit = (change: (trip: TripOptions) => TripOptions) => Promise<TripOptions>

/** Who the log and the notes name for what a person does on the page. */
export const YOU = { by: 'You' }

export const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`

/** A difference to the plan: green when it saves, amber when it costs more, plain when it is the same. */
export function Change({ amount, currency, className }: { amount: number; currency: string; className?: string }) {
  return (
    <span
      className={cn(
        'tabular-nums',
        amount < 0 ? 'text-success' : amount > 0 ? 'text-warning' : 'text-muted-foreground',
        className,
      )}
    >
      {amount ? signed(amount, currency) : 'same total'}
    </span>
  )
}

export function Money({ amount, currency }: { amount: number; currency: string }) {
  return <span className="tabular-nums">{money(amount, currency)}</span>
}

export function ExternalLinks({ links }: { links: { title: string; url: string }[] }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {links.map(({ title, url }) => (
        <a
          key={url + title}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="text-primary underline-offset-2 hover:underline"
        >
          {title}
        </a>
      ))}
    </span>
  )
}
