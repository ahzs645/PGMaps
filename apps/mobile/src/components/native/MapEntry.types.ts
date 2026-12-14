import type { ReactElement } from 'react'

export interface MapEntryProps {
  id: string
  title: string
  onPress?(): void
  children: ReactElement
  actions: {
    id: string
    label: string
    selected?: boolean
    icon?: 'open' | 'download' | 'offline' | 'manage' | 'line' | 'polygon' | 'settings'
    onPress(): void
  }[]
}
