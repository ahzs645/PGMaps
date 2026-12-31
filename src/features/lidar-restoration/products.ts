import { PRODUCTS, type Product, type AnalysisResult } from './model'
import { PEM_PRODUCTS, type PemProduct } from './pemStructure'

export const ALL_PRODUCTS = { ...PRODUCTS, ...PEM_PRODUCTS }
export type AnalysisProduct = Product | PemProduct

export function analysisRaster(result: AnalysisResult, product: AnalysisProduct) {
  if (result.mode === 'restoration') return result.rasters[product]
  if (product === 'terrain' || product === 'slope') return result.rasters[product]
  throw Error('Run restoration metrics to create vegetation and structure layers.')
}
