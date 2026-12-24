/** What a photo in the row needs, as a dot: the same colours wherever photos are matched. */
export type PhotoStripTone = 'idle' | 'waiting' | 'working' | 'ready' | 'help' | 'done' | 'failed'

/** The dot's colour per tone: status colours only, so dark mode follows the tokens. */
export const PHOTO_TONE_DOT: Record<PhotoStripTone, string> = {
  idle: 'border border-muted-foreground/60 bg-transparent',
  waiting: 'bg-muted-foreground/40',
  working: 'bg-info animate-pulse',
  ready: 'bg-info',
  help: 'bg-warning',
  done: 'bg-success',
  failed: 'bg-danger',
}
