import { compareWindows, type WindowRequest } from './windowComparison'
import {
  checkFacade,
  checkHorizon,
  type HorizonCheck,
  wallPhotos,
  type FacadeRequest,
  type WallRequest,
} from './facade'

self.onmessage = ({ data }: MessageEvent<FacadeRequest | WallRequest | HorizonCheck | WindowRequest>) => {
  if ('profile' in data) self.postMessage(checkHorizon(data))
  else if ('frames' in data) self.postMessage(compareWindows(data))
  else if ('views' in data) self.postMessage(wallPhotos(data))
  else {
    const result = checkFacade(data)
    self.postMessage(result, { transfer: [result.depth.buffer] })
  }
}
