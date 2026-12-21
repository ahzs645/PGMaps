import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Notification } from '@/components/ui/notification'
import { cn } from '@/lib/utils'

/**
 * What a workspace reports about the last thing it did: a file opened, an import, a case removed,
 * a save that failed. One value, which the header shows in its message area from the tablet width
 * up, and the notification stack shows on a phone and under a ribbon, where there is no message
 * area. A page holds it and passes it to `WorkspaceHeader` and `WorkspaceTools` as `notice`.
 */
export interface WorkspaceNoticeValue {
  text: string
  /** `error` is announced as an alert; `loading` is a job under way. */
  tone: 'info' | 'loading' | 'error'
  /** A way back from what the notice reports, offered beside it. */
  undo?: () => void
  /** Clears the notice; given, a close button is offered. */
  dismiss?: () => void
}

/**
 * A page's `{ text, error }` notice as a workspace notice. A text ending in an ellipsis is a job
 * under way.
 */
export function workspaceNotice(
  notice: { text: string; error?: boolean } | null | undefined,
  options: { undo?: () => void; dismiss?: () => void } = {},
): WorkspaceNoticeValue | null {
  if (!notice) return null
  return {
    text: notice.text,
    tone: notice.error ? 'error' : notice.text.endsWith('…') ? 'loading' : 'info',
    ...options,
  }
}

/** The notice on one line, with its Undo and close button: the header's message area. */
export function WorkspaceNoticeLine({ notice, testId }: { notice: WorkspaceNoticeValue; testId?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span
        role={notice.tone === 'error' ? 'alert' : 'status'}
        className={cn('truncate text-2xs', notice.tone === 'error' ? 'text-danger' : 'text-foreground')}
        title={notice.text}
        data-testid={testId}
      >
        {notice.text}
      </span>
      {notice.undo && (
        <Button
          type="button"
          size="2xs"
          variant="outline"
          className="shrink-0"
          onClick={notice.undo}
          data-testid={testId && `${testId}-undo`}
        >
          Undo
        </Button>
      )}
      {notice.dismiss && (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="shrink-0 text-muted-foreground"
          aria-label="Dismiss the message"
          title="Dismiss"
          onClick={notice.dismiss}
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    </span>
  )
}

/** The notice as a card in the application's one notification stack. */
export function WorkspaceNoticeCard({ notice, testId }: { notice: WorkspaceNoticeValue; testId?: string }) {
  return (
    <Notification
      id={testId ?? 'workspace-notice'}
      data-testid={testId}
      tone={notice.tone}
      message={notice.text}
      action={
        notice.undo && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={notice.undo}
            data-testid={testId && `${testId}-undo`}
          >
            Undo
          </Button>
        )
      }
      onDismiss={notice.dismiss}
      dismissLabel="Dismiss the message"
    />
  )
}
