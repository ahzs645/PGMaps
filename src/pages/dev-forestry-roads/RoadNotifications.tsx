import { useEffect, useState, type ReactNode } from 'react'
import { Notification } from '@/components/ui/notification'

export type RoadToast = {
  id: string
  message: string
  action?: ReactNode
} & (
  | {
      tone: 'loading'
      /** The job as a whole, when `message` is its current step. */
      title?: string
      /** `text` replaces the "step of total" shown beside the message. */
      progress?: { step: number; total: number; text?: string }
    }
  | { tone: 'error'; onDismiss: () => void }
)

/** A job this long gets a clock, so a slow search can be told from a stuck one. */
const CLOCK_AFTER_S = 10
/** How long this has been on screen, as minutes and seconds. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const from = Date.now()
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 1000)
    return () => clearInterval(tick)
  }, [])
  if (seconds < CLOCK_AFTER_S) return null
  return (
    <span className="tabular-nums" aria-label="Time so far">
      {' '}
      · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}

/**
 * Road jobs and failures in the app's shared notification stack.
 * Loading stays visible until the job finishes; errors can be dismissed.
 */
export function RoadNotifications({ items }: { items: RoadToast[] }) {
  return (
    <>
      {items.map((item) =>
        item.tone === 'loading' ? (
          <Notification
            key={item.id}
            id={item.id}
            data-testid="workspace-toast-loading"
            tone="loading"
            title={item.title}
            message={
              <>
                {item.message}
                <Elapsed />
              </>
            }
            action={item.action}
            progress={
              item.progress && {
                value: item.progress.step,
                max: item.progress.total,
                label: item.title ?? item.message,
                ...(item.progress.text === undefined ? {} : { valueText: item.progress.text }),
              }
            }
          />
        ) : (
          <Notification
            key={item.id}
            id={item.id}
            data-testid="workspace-toast-error"
            tone="error"
            message={item.message}
            action={item.action}
            onDismiss={item.onDismiss}
            dismissLabel="Dismiss error notification"
          />
        ),
      )}
    </>
  )
}
