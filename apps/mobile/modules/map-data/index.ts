// The desktop test runner and clients without the native decoder use fflate.
export interface MapData {
  gunzip(bytes: Uint8Array, stride: number, bands: number, keep: number[]): Promise<Uint8Array>
  setTerrain?(tag: number, source: string, exaggeration: number): Promise<boolean>
  hasTerrainElevation?(tag: number): Promise<boolean>
  setForest?(
    tag: number,
    below: string,
    origin: number[],
    instances: Uint8Array,
    atlas: Uint8Array,
    density: number,
  ): Promise<boolean>
}
export const nativeMapData: MapData | null = null
