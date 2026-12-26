/**
 * `@expo/ui`'s Android `ListItem`, with two differences. Drawn by an app component inside a form
 * section's row (`sectionRow.ts`), it takes the row's colour and claims the row. And a React Native
 * view at its start or end (every `RowIcon`) goes in an `RNHostView`. Metro serves this file in its
 * place on Android (`metro.config.js`); iOS keeps the original.
 */
import { isValidElement, useContext, useLayoutEffect, type ReactNode } from 'react'
import { RNHostView, type ListItemProps } from '@expo/ui'
import { ListItem as Original } from 'pgmaps-expo-ui/ListItem/ListItem'
import { PresentedContentContext } from 'pgmaps-expo-ui/../PresentedContentContext'
import { RowIcon } from './RowIcon'
import { SectionRowContext } from './sectionRow'

/**
 * Compose can build a row again while React keeps its views: when a section above it goes, for one.
 * Expo hosts a bare React Native view without taking it out of its old place first, and the app
 * closed with "The specified child already has a parent". `RNHostView` takes it out.
 *
 * In a sheet an `RNHostView` also keeps its touches for JavaScript, which would leave a dead spot on
 * the row. This is only a picture, so it is told it is not in a window of its own.
 */
const picture = (node: ReactNode) => (
  <PresentedContentContext.Provider value={false}>
    <RNHostView matchContents>
      <>{node}</>
    </RNHostView>
  </PresentedContentContext.Provider>
)

export function ListItem(props: ListItemProps) {
  const row = useContext(SectionRowContext)
  useLayoutEffect(() => row?.claim(), [row])
  const { leading, trailing } = props
  const item = {
    ...props,
    // The app starts a row only with a picture (an icon, a swatch, a thumbnail); its end may be Compose text.
    leading: isValidElement(leading) ? picture(leading) : leading,
    trailing: isValidElement(trailing) && trailing.type === RowIcon ? picture(trailing) : trailing,
  }
  if (!row || props.colors?.containerColor) return <Original {...item} />
  return <Original {...item} colors={{ ...props.colors, containerColor: row.containerColor }} />
}
