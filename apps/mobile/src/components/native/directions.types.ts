export type Destination = { lat: number; lng: number; name: string }
export function googleDirections({ lat, lng }: Destination) {
  return 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng
}
