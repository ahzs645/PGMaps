import { PRODUCTS, type Product, type AnalysisResult } from './model'
import { PEM_PRODUCTS, type PemProduct } from './pemStructure'

export const ALL_PRODUCTS = {
  ...PRODUCTS,
  confidence: {
    label: 'Terrain confidence',
    unit: 'class',
    description: '1 measured with class 2 returns, 2 interpolated from neighbours, 3 missing. Includes empty margins.',
  },
  ...PEM_PRODUCTS,
}
export type AnalysisProduct = Product | PemProduct | 'confidence'

export function analysisRaster(result: AnalysisResult, product: AnalysisProduct) {
  if (result.mode === 'restoration') return result.rasters[product]
  if (product === 'terrain' || product === 'slope' || product === 'confidence') return result.rasters[product]
  throw Error('Run restoration metrics to create vegetation and structure layers.')
}
