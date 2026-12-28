import type { ReactNode } from 'react'
import type { PageName } from '../../navigation/routes'

export type PageStackProps = {
  overMap?: boolean
  children: ReactNode
  onClose(): void
  destinations: { name: PageName; content: ReactNode; onBack(): void }[]
}
