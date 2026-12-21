import type { ReactNode } from 'react'
import type { StoryChapter } from '@/lib/mapApps/insights'
import type { storyStops, storyViewport } from '../../projects/reading'

export type StoryStageProps = {
  title: string
  cover?: import('../../projects/documents').StoryCover
  skipCover?: boolean
  actions: { close(): void; share(): void }
  layout: ReturnType<typeof storyViewport>
  resize(height: import('../../projects/reading').PanelHeight): void
  setContinuous(enabled: boolean): void
  mapOnly: boolean
  toggleMap(): void
  chapters?: StoryChapter[]
  index: number
  go(index: number): void
  choice: number
  stops: ReturnType<typeof storyStops>
  jump(choice: number): void
  showTour(value: import('../../projects/reading').StoryTour | undefined): void
  tools: boolean
  openTools(): void
  closeTools(): void
  online: boolean
  form: ReactNode
  children: ReactNode
}
