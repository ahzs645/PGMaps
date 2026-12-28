/**
 * `@expo/ui`'s Android `Host` with the app's own appearance and accent. The original follows the phone's
 * light or dark setting and Material's blue, so a button drawn in a screen's own `Host` ignored both
 * (`hostTheme.android.ts`). Metro serves this file in its place on Android (`metro.config.js`); iOS keeps
 * the original, where `tint` reaches every control.
 */
import { Host as Original, type HostProps } from '@expo/ui/jetpack-compose'
import { useTheme } from '../theme'
import { useHostTheme } from './hostTheme.android'

export function Host(props: HostProps) {
  const theme = useTheme()
  const host = useHostTheme()
  // A screen with colours of its own, a project's for one, passes them.
  const own = props.seedColor !== undefined && props.seedColor !== theme.tint
  return <Original {...(own ? { colorScheme: host.colorScheme } : host)} {...props} />
}
