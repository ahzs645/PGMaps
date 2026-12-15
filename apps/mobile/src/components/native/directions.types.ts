export type Destination = { lat: number; lng: number; name: string; driving?: boolean }
export function googleDirections({ lat, lng, driving }: Destination) {
  return (
    'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng + (driving ? '&travelmode=driving' : '')
  )
}
