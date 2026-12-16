// The desktop test runner and clients without the native decoder use fflate.
export interface MapData {
  gunzip(bytes: Uint8Array, stride: number, bands: number, keep: number[]): Promise<Uint8Array>
}
export const nativeMapData: MapData | null = null
