import { Text } from '@expo/ui'
import { useColorScheme } from 'react-native'

/**
 * A form row's second line: smaller and quieter than its first, on both platforms. `ListItem`'s
 * own plain-string supporting text is drawn at the headline's size.
 */
export function Supporting(props: { children: string }) {
  const dark = useColorScheme() === 'dark'
  return <Text textStyle={{ fontSize: 14, lineHeight: 19, color: dark ? '#a1a1a8' : '#636369' }}>{props.children}</Text>
}
