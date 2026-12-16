import { Alert, Linking } from 'react-native'
import { SITE } from '@/lib/mapApps/links'

// These pages must also work when opened from the store without the app installed.
export const fieldLinks = [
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
