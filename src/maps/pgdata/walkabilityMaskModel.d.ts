import type { HeatmapOptionState, HeatmapFactorWeightState } from './walkabilityFactors'
type Model = { activeFactors: unknown[]; areaBufferM: number }
type Mask = { bytes: Uint8Array }
export type MaskGrid = { rows: number; cols: number; imageCoordinates: number[][]; cellSizeM: number }
export function activeModel(options: HeatmapOptionState & { factorWeights: HeatmapFactorWeightState }): Model
export function combineMasks(
  key: string,
  factors: Model['activeFactors'],
  buffer: number,
  masks: MaskGrid & { insideMask: Mask; masks: Record<string, Mask> },
  progress?: (key: string, text: string) => void,
  checkpoint?: () => Promise<void>,
): Promise<MaskGrid & { rle: [number, number][]; bandCounts: Record<number, number> }>
