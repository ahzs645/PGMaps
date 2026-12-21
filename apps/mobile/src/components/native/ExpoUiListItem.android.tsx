/**
 * `@expo/ui`'s Android `ListItem`, unchanged unless it is drawn by an app component inside a form
 * section's row (`sectionRow.ts`): there it takes the row's colour and claims the row. Metro serves
 * this file in its place on Android (`metro.config.js`); iOS keeps the original.
 */
import { useContext, useLayoutEffect } from 'react'
import type { ListItemProps } from '@expo/ui'
import { ListItem as Original } from 'pgmaps-expo-ui/ListItem/ListItem'
import { SectionRowContext } from './sectionRow'

export function ListItem(props: ListItemProps) {
  const row = useContext(SectionRowContext)
  useLayoutEffect(() => row?.claim(), [row])
  if (!row || props.colors?.containerColor) return <Original {...props} />
  return <Original {...props} colors={{ ...props.colors, containerColor: row.containerColor }} />
}
