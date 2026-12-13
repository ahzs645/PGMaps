import type { useNativeState } from '@expo/ui/swift-ui'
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
  title: string
  /** The close button, and a drag down unless `locked`. */
  onClose(): void
  /** FieldGroup sections by default. A view with its own scrolling can opt out of the form. */
  children: ReactNode
  /** A dedicated screen with its own scroll surface, e.g. a table. */
  fullScreen?: boolean
  /** The sheet's one confirming action, placed where the platform puts it. */
  action?: SheetAction
  menu?: { label: string; items: SheetAction[] }
  /**
   * Holds the sheet against a drag down, for entries not yet saved. The close button still calls
   * `onClose`, which can then ask.
   */
  locked?: boolean
  /** Always full height, for a form with a keyboard; otherwise it rests at half and pulls up. */
  full?: boolean
  /** Search lives in the navigation area on iOS and above the results on Android. */
  search?: { value: ReturnType<typeof useNativeState<string>>; prompt: string; onChange(text: string): void }
}
