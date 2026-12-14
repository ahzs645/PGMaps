import type { ComponentProps } from 'react'
import type { ScrollView } from 'react-native'

export type ChapterScrollProps = ComponentProps<typeof ScrollView> & {
  chapter: number
  onSwipe(dx: number, dy: number): void
}
