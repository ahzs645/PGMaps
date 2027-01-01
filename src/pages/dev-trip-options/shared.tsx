/** Small pieces every panel of the trip options page uses. */
import { BookOpen, ChevronDown, Globe, Image, Map as MapIcon, MapPin, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import type { TripOptions } from '@/lib/tripOptions/model'
import { shown, shownChange } from '@/lib/tripOptions/currency'
import { placeLinks, type LinkedPlace } from '@/lib/tripOptions/placeLinks'
import { cn } from '@/lib/utils'

export type Edit = (change: (trip: TripOptions) => TripOptions) => Promise<TripOptions>

/** Who the log and the notes name for what a person does on the page. */
export const YOU = { by: 'You' }

export const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`

/** One thing to set: its name, and the control in a column that all of them share. */
export function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="whitespace-nowrap font-medium">{label}</span>
      <span className="w-52 min-w-0">{children}</span>
    </div>
  )
}

/** A difference to the plan: green when it saves, amber when it costs more, plain when it is the same. */
export function Change({ trip, amount, className }: { trip: TripOptions; amount: number; className?: string }) {
  return (
    <span
      className={cn(
        'tabular-nums',
        amount < 0 ? 'text-success' : amount > 0 ? 'text-warning' : 'text-muted-foreground',
        className,
      )}
    >
      {amount ? shownChange(trip, amount) : 'same total'}
    </span>
  )
}

/** An amount of the trip's currency, in the one the page is read in. */
export function Money({ trip, amount }: { trip: TripOptions; amount: number }) {
  return <span className="tabular-nums">{shown(trip, amount)}</span>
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
          className="text-primary underline decoration-border underline-offset-2 hover:decoration-current"
        >
          {title}
        </a>
      ))}
    </span>
  )
}

const LINK_ICONS: Record<string, LucideIcon> = {
  Website: Globe,
  Photos: Image,
  Wikipedia: BookOpen,
  OpenStreetMap: MapIcon,
}

/** Where else to look at a place: the map everyone has on one press, and the rest in a menu beside it. */
export function PlaceLinks({ place, more = [] }: { place: LinkedPlace; more?: { title: string; url: string }[] }) {
  const all = [...placeLinks(place), ...more]
  const map = all.find(({ title }) => title === 'Google Maps')!
  return (
    <span className="inline-flex">
      <Button asChild size="xs" variant="outline" className="rounded-r-none">
        <a href={map.url} target="_blank" rel="noreferrer">
          <MapPin aria-hidden /> Google Maps
        </a>
      </Button>
      <ActionMenu
        label={`More about ${place.name}`}
        align="start"
        width={184}
        trigger={<ChevronDown className="size-3.5" aria-hidden />}
        triggerClassName="-ml-px flex items-center rounded-r-md border border-input bg-background px-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        items={all.flatMap(({ title, url }) => {
          const Icon = LINK_ICONS[title] ?? Globe
          return title === map.title
            ? []
            : [{ id: title, label: title, href: url, icon: <Icon className="size-4" />, onSelect: () => {} }]
        })}
      />
    </span>
  )
}
