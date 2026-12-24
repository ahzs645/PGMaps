/**
 * What a person said about a camera: accepted, or accepted and moved since. An acceptance never carries over to a
 * camera nobody looked at, and the accepted one is a click away. Each screen decides what "moved" means and what may be
 * accepted; it passes the state in.
 */
import type { ReactNode } from 'react'
import { Check, CircleAlert, RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type AcceptanceState = 'none' | 'accepted' | 'lapsed'

export function AcceptedCamera({
  state,
  title,
  onRestore,
  children,
}: {
  state: Exclude<AcceptanceState, 'none'>
  /** Says who or what; "Accepted" or "The camera has moved since it was accepted" without one. */
  title?: string
  /** Puts the accepted camera back. */
  onRestore?: () => void
  /** The record behind it. */
  children?: ReactNode
}) {
  const accepted = state === 'accepted'
  const Icon = accepted ? Check : CircleAlert
  return (
    <div
      className={cn(
        'space-y-1 rounded-md border p-2 text-xs',
        accepted ? 'border-success-border' : 'border-warning-border',
      )}
      role="status"
    >
      <p className="flex items-center gap-1.5 font-medium">
        <Icon className={cn('h-3.5 w-3.5 shrink-0', accepted ? 'text-success' : 'text-warning')} aria-hidden />
        {title ?? (accepted ? 'Accepted' : 'The camera has moved since it was accepted')}
      </p>
      {children}
      {!accepted && onRestore && (
        <Button type="button" variant="outline" size="xs" touchSize="default" onClick={onRestore}>
          <RotateCcw className="size-3.5" />
          Put the accepted camera back
        </Button>
      )}
    </div>
  )
}
