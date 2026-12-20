import { findBuildingViews, type BuildingSearch } from './buildingFit'

self.onmessage = ({ data }: MessageEvent<BuildingSearch>) => {
  self.postMessage(findBuildingViews(data))
}
