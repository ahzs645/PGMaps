import { publicPath } from '../offline/versions'
import { reader } from '../maps/source'
import type { ReadOutline } from '@/maps/project-areas/useFocusTiles'
export { focusGround } from '@/maps/project-areas/focusGround'

export const readOutline: ReadOutline = async (path, signal) => {
  if (!publicPath(path) && !path.startsWith('https://maps.gov.bc.ca/')) throw Error('Unsupported area outline.')
  return reader(signal).json<GeoJSON.FeatureCollection>(path)
}

// React Native does not consistently encode URLSearchParams as an HTTP body.
export const readIndex: typeof fetch = (input, init) =>
  fetch(input, init?.body instanceof URLSearchParams ? { ...init, body: init.body.toString() } : init)
