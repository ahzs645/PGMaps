import { useId, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

/** A named action keeps the evidence, its state and its touch target together on a narrow screen. */
export function EvidencePanel({ title, children, icon }: { title: ReactNode; children: ReactNode; icon?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="w-full min-w-0 overflow-hidden rounded-lg border border-border bg-background">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-controls={id}
        aria-expanded={open}
        className="h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-3 py-2 text-left text-xs text-foreground hover:bg-info-surface aria-expanded:bg-info-surface"
        onClick={() => setOpen(!open)}
      >
        {icon}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 break-words">{title}</span>
        <span className="shrink-0 font-semibold text-info-foreground">{open ? 'Hide' : 'Show'}</span>
      </Button>
      <div id={id} hidden={!open} className="space-y-2 border-t border-border p-3">
        {children}
      </div>
    </div>
  )
}
