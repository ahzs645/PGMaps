import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'

/** The one thing chosen on the live view: its name, what it says, and what can be done with it. */
export function LiveDetail({
  title,
  subtitle,
  colour,
  facts = [],
  onClose,
  children,
}: {
  title: string
  subtitle?: ReactNode
  colour: string
  facts?: readonly (readonly [label: string, value: ReactNode])[]
  onClose: () => void
  children?: ReactNode
}) {
  return (
    <SidebarSection aria-label={title} className="space-y-3 bg-selected/40">
      <div className="flex items-start gap-2">
        <span className="mt-1 size-3 shrink-0 rounded-full" style={{ backgroundColor: colour }} />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <Button variant="ghost" size="icon-xs" aria-label={'Close ' + title} onClick={onClose}>
          <X />
        </Button>
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 text-right font-medium tabular-nums text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </SidebarSection>
  )
}
