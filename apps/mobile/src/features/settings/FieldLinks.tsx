import { Alert, Linking } from 'react-native'
import { ListItem } from '@expo/ui'
import { SITE } from '@/lib/mapApps/links'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'

// These pages must also work when opened from the store without the app installed.
const fieldLinks = [
  { label: 'Help and support', path: 'support' },
  { label: 'Privacy policy', path: 'privacy' },
].map(({ label, path }) => {
  const url = `${SITE}/field/${path}/`
  return {
    label,
    onPress: () => {
      void Linking.openURL(url).catch(() =>
        Alert.alert('Could not open the page', `Open ${url} in your browser or email info@ddcnorth.com.`),
      )
    },
  }
})

export function FieldLinks() {
  return (
    <>
      {fieldLinks.map(({ label, onPress }) => (
        <ListItem key={label} onPress={onPress} trailing={<RowIcon name={ROW_ICONS.online} tone="muted" />}>
          {label}
        </ListItem>
      ))}
    </>
  )
}
