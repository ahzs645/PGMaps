// A face of the 3D view's ground, apart from `TerrainGround.tsx` so DOM-free files can name it without
// reaching the component (which re-exports it).
import type { TerrainVertex } from './terrainMesh'

export interface TerrainFace {
  vertices: TerrainVertex[]
  fill: string
  station?: number
  estimated?: boolean
  terrainGap?: boolean
}
