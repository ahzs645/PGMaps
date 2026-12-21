import { Alert, Linking } from 'react-native'
import { googleDirections, type Destination } from './directions.types'

// Let Android send the point to the preferred map app, or offer its chooser.
export function directions(destination: Destination) {
  const { lat, lng, name } = destination
  const point = lat + ',' + lng
  void Linking.openURL(
    destination.driving
      ? googleDirections(destination)
      : 'geo:' + point + '?q=' + point + '(' + encodeURIComponent(name) + ')',
  )
    .catch(() => Linking.openURL(destination.driving ? 'geo:' + point + '?q=' + point : googleDirections(destination)))
    .catch(() => Alert.alert('Unable to open directions'))
}
