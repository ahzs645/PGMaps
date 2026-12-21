import { createContext } from 'react'

/**
 * Android: a row of a form section that holds an app component (`ExpoUiFieldSection.android.tsx`).
 * A `ListItem` the component renders takes the row's colour and claims the row, which then draws no
 * card of its own, so the item is the row rather than a card inside one.
 */
export interface SectionRow {
  containerColor: string
  /** Returns the release, for when the item goes away. */
  claim(): () => void
}

export const SectionRowContext = createContext<SectionRow | null>(null)

/**
 * Android: whether the content sits in a section row that pads it, as a platform control or an app
 * component does. A `Picker` there draws its choice as plain text and an arrow, as a `TextInput`
 * draws its text, rather than a text field that pads itself a second time (`ExpoUiPicker.android.tsx`).
 */
export const InsetRowContext = createContext(false)

/**
 * Android: whether a `ListItem` has claimed the app component's row, which then draws no card or
 * padding of the row's own. Content beside the items gets its card from `RowContent`.
 */
export const RowClaimedContext = createContext(false)
