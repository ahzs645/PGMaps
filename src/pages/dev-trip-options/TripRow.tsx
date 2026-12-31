/**
 * The one look of a row about the trip, in Decide and in Book: what kind of thing it is, its name, when it is, what it
 * costs and where it stands. A status has one word, icon and colour on every tab, and heads the list of its rows.
 */
import {
  BedDouble,
  CalendarRange,
  CircleCheck,
  CircleDashed,
  CircleDotDashed,
  CircleHelp,
  ListMinus,
  Shapes,
  Ticket,
  TrainFront,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { SidebarSection } from '@/components/ui/map-panels'
import type { BookingLine } from '@/lib/tripOptions/receipt'
import { CATEGORY } from '@/lib/tripOptions/resolve'

type Kind = Exclude<BookingLine['kind'], 'purchase'>

const KIND: Record<Kind, { name: string; icon: LucideIcon; tone: BadgeTone }> = {
  stay: { name: 'Stay', icon: BedDouble, tone: 'violet' },
  transport: { name: 'Transport', icon: TrainFront, tone: 'cyan' },
  activity: { name: 'Ticket or activity', icon: Ticket, tone: 'orange' },
  order: { name: 'Order of days', icon: CalendarRange, tone: 'neutral' },
  other: { name: 'Other', icon: Shapes, tone: 'neutral' },
}

/** A train ticket is transport, whether it is a decision of its own or only something to buy. */
function kindOf({ kind, category }: { kind: BookingLine['kind']; category?: string }): Kind {
  if (category === CATEGORY.transport && (kind === 'purchase' || kind === 'other')) return 'transport'
  return kind === 'purchase' ? 'activity' : kind
}

export type TripStatus = BookingLine['state'] | 'chosen' | 'settled'

const STATUS: Record<TripStatus, { icon: LucideIcon; tone: BadgeTone; colour: string }> = {
  choose: { icon: CircleHelp, tone: 'info', colour: 'text-info' },
  todo: { icon: CircleDashed, tone: 'warning', colour: 'text-warning' },
  part: { icon: CircleDotDashed, tone: 'warning', colour: 'text-warning' },
  booked: { icon: CircleCheck, tone: 'success', colour: 'text-success' },
  skipped: { icon: ListMinus, tone: 'neutral', colour: 'text-muted-foreground' },
  chosen: { icon: CircleDotDashed, tone: 'neutral', colour: 'text-muted-foreground' },
  settled: { icon: CircleCheck, tone: 'success', colour: 'text-success' },
}

export function StatusBadge({ status, children }: { status: TripStatus; children: ReactNode }) {
  return <Badge tone={STATUS[status].tone}>{children}</Badge>
}

/** A list of rows that stand the same way, headed by that status and how many there are. */
export function StatusSection({
  status,
  title,
  count,
  subtitle,
  children,
}: {
  status: TripStatus
  title: string
  count: number
  subtitle?: ReactNode
  children: ReactNode
}) {
  const { icon, tone, colour } = STATUS[status]
  return (
    <SidebarSection
      icon={icon}
      iconClassName={colour}
      title={title}
      subtitle={subtitle}
      actions={
        count > 0 && (
          <Badge tone={tone} pill>
            {count}
          </Badge>
        )
      }
    >
      {children}
    </SidebarSection>
  )
}

/** What a row shows, inside the button or fold that opens it. */
export function TripRowFace({
  kind,
  category,
  title,
  when,
  detail,
  effect,
  amount,
  payment,
  badge,
}: {
  kind: BookingLine['kind']
  category?: string
  title: string
  when?: string
  /** What tells it from others of its name: a room, a rate, the question asked. */
  detail?: ReactNode
  /** What answering it does to the total. */
  effect?: ReactNode
  amount?: string
  /** Under the amount: paid, due, or a guess. */
  payment?: ReactNode
  badge?: ReactNode
}) {
  const { name, icon: Icon, tone } = KIND[kindOf({ kind, category })]
  return (
    <span className="flex min-w-0 flex-1 items-start gap-3 font-normal">
      <Badge tone={tone} className="mt-0.5 size-8 justify-center p-0" title={name}>
        <Icon className="size-4" aria-hidden />
        <span className="sr-only">{name}</span>
      </Badge>
      <span className="min-w-0 flex-1 space-y-0.5 text-xs">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 text-sm font-medium leading-5">{title}</span>
          {amount && <span className="shrink-0 text-sm font-semibold leading-5 tabular-nums">{amount}</span>}
        </span>
        {(when || payment) && (
          <span className="flex items-baseline justify-between gap-3 text-muted-foreground">
            <span>{when}</span>
            {payment && <span className="shrink-0 tabular-nums">{payment}</span>}
          </span>
        )}
        {detail && <span className="block text-muted-foreground">{detail}</span>}
        {effect && <span className="block tabular-nums">{effect}</span>}
        {badge && <span className="block pt-0.5">{badge}</span>}
      </span>
    </span>
  )
}
