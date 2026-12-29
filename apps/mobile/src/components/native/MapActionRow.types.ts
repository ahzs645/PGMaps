import type { ReactNode } from 'react'

export type MapActionRowProps = {
  children: ReactNode
  onLocate(): void
}
