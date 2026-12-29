export type ChapterStepProps = {
  direction: 'previous' | 'next' | 'restart'
  subject?: 'chapter' | 'trail' | 'page' | 'step'
  disabled?: boolean
  onPress(): void
}
export const chapterSteps = {
  previous: { name: 'Previous', id: 'previous-chapter', icon: 'chevron.left' },
  next: { name: 'Next', id: 'next-chapter', icon: 'chevron.right' },
  restart: { name: 'Restart', id: 'next-chapter', icon: 'arrow.counterclockwise' },
} as const
