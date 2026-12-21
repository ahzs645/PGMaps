import createWebShareEngine from '@firstform/json-url/web-share'
import type {
  BcerBoundaryLevel,
  BoundarySource,
  CensusBoundaryLevel,
  BoundaryLevel,
  CityBoundaryLevel,
  CommunityBoundaryLevel,
  DrainageBoundaryLevel,
  FireZoneBoundaryLevel,
  MunicipalityBoundaryLevel,
  NrAdminBoundaryLevel,
  PostalBoundaryLevel,
  RegionalDistrictBoundaryLevel,
  WatershedBoundaryLevel,
} from '@/maps/airquality/types'
import type { ScoreDataSource, ScoreMetricWeightMap, ScoreMethodSettings } from '../types'
import type { MetricRecipe } from './metricRecipes'
import type { WalkabilitySurfaceTuning } from './walkabilitySurface'

export interface ScoreBuilderShareState {
  version: 1
  boundarySource: BoundarySource
  healthBoundaryLevel: BoundaryLevel
  censusBoundaryLevel: CensusBoundaryLevel
  communityBoundaryLevel?: CommunityBoundaryLevel
  regionalDistrictBoundaryLevel?: RegionalDistrictBoundaryLevel
  municipalityBoundaryLevel?: MunicipalityBoundaryLevel
  cityBoundaryLevel?: CityBoundaryLevel
  watershedBoundaryLevel?: WatershedBoundaryLevel
  drainageBoundaryLevel?: DrainageBoundaryLevel
  fireZoneBoundaryLevel?: FireZoneBoundaryLevel
  nrAdminBoundaryLevel?: NrAdminBoundaryLevel
  postalBoundaryLevel?: PostalBoundaryLevel
  bcerBoundaryLevel?: BcerBoundaryLevel
  enabledDataSources: ScoreDataSource[]
  selectedNetworks: string[]
  weights: Partial<ScoreMetricWeightMap>
  methodSettings?: ScoreMethodSettings
  mapSurface?: 'source' | 'boundary'
  customMetricRecipes?: MetricRecipe[]
  walkabilitySurfaceTuning?: WalkabilitySurfaceTuning
}

const shareEngine = createWebShareEngine<ScoreBuilderShareState>({
  codecs: ['raw', 'lz'],
  maxLength: 12000,
  skipUnsupportedCodecs: true,
})

export function encodeScoreBuilderShareState(state: ScoreBuilderShareState): Promise<string> {
  return shareEngine.compress(state)
}

export function decodeScoreBuilderShareState(token: string): Promise<ScoreBuilderShareState> {
  return shareEngine.decompress(token, { deURI: true })
}
