import { Alert, Linking } from 'react-native'
import { googleDirections, type Destination } from './directions.types'

export function directions(destination: Destination) {
  const { lat, lng, name } = destination
  const open = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('Unable to open directions'))
  Alert.alert('Directions', name, [
    {
      text: 'Apple Maps',
      onPress: () =>
        open('https://maps.apple.com/?daddr=' + lat + ',' + lng + (destination.driving ? '&dirflg=d' : '')),
    },
    { text: 'Google Maps', onPress: () => open(googleDirections(destination)) },
    { text: 'Cancel', style: 'cancel' },
  ])
}
