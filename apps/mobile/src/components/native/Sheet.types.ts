import type { FilterSearchProps } from './FilterSearch.types'
import type { ReactNode } from 'react'

export type SheetAction = { label: string; onPress(): void; disabled?: boolean }

/**
 * A sheet over the map, drawn by the platform: a SwiftUI sheet with a navigation bar on iOS
 * (`Sheet.tsx`), a Material 3 bottom sheet on Android (`Sheet.android.tsx`). Both lay their content
 * out as a grouped form, so a screen writes `FieldGroup.Section`s from `@expo/ui` once and each
 * platform draws them its own way.
 */
export interface SheetProps {
  visible: boolean
  /** Already under a native host, as in a toolbar picker. */
  nested?: boolean
  /** Toggle a search field on the current tab without pushing a new destination. */
  onSearch?(): void
  onPageScroll?(): void
  page?: 'tab' | 'subpage'
  backTitle?: string
  sideWidth?: number
  peek?: { minimized: boolean; stripHeight: number; onChange(): void }
  onShare?: () => void
  expanded?: boolean
  onExpand?(expanded: boolean): void
  onRest?(top: number): void
  onDismiss?(): void
  title: string
  titleContent?: ReactNode
  searchAccessory?: ReactNode
  /** Story reader with its own chapter heading directly beneath the toolbar. */
  reader?: 'story' | 'project'
  /** The form opens with controls directly below the navigation title. */
  compactHeader?: boolean
  /** The close button, and a drag down unless `locked`. */
  onClose(): void
  /** FieldGroup sections by default. A view with its own scrolling can opt out of the form. */
  children: ReactNode
  /** Content such as a virtualized table owns the scroll surface instead of the form. */
  ownsScroll?: boolean
  /** The caller presents a full-screen modal. Reuse the system navigation bar without a second sheet. */
  fullScreen?: boolean
  /** The sheet's one confirming action, placed where the platform puts it. */
  action?: SheetAction
  /** A visible add button alongside the page's overflow menu. */
  addAction?: Pick<SheetAction, 'label' | 'onPress'>
  menu?: { label: string; items: SheetAction[] }
  /**
   * Holds the sheet against a drag down, for entries not yet saved. The close button still calls
   * `onClose`, which can then ask.
   */
  locked?: boolean
  /** Always full height, for a form with a keyboard; otherwise it rests at half and pulls up. */
  full?: boolean
  /** Optional resting height for short forms. They can still expand with a drag. */
  compactHeight?: number
  /** Pin the selected height and form while an embedded control owns a drag. */
  holdPosition?: boolean
  /** Override the system backdrop when content behind the sheet competes with its text. */
  containerColor?: string
  /** Search lives in the navigation area on iOS and above the results on Android. */
  search?: Pick<FilterSearchProps, 'value' | 'prompt' | 'onChange' | 'hasText'>
}
