import type { ReactNode } from 'react'
export interface BareRowProps {
  children: ReactNode
  /** Keep the native grouped background and side margins for compact reader rows. */
  inCard?: boolean
}
