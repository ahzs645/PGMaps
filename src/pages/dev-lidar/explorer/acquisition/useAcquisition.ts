import { useState } from 'react'
import type { Cloud } from '../cloud'
import type { SceneExtra } from '../extras/sceneExtra'

/** One collection file describes both layers: the scanner's path and stations, and the voxels it could not see. */
export function useAcquisition(_cloud: Cloud, start: { hash: string; scanner: boolean; occlusion: boolean }) {
  const [path, showPath] = useState(start.scanner)
  const [voxels, showVoxels] = useState(start.occlusion)
  const scanner: SceneExtra = { key: 'scanner', visible: path, show: showPath, geometry: null }
  const occlusion: SceneExtra = { key: 'occlusion', visible: voxels, show: showVoxels, geometry: null }
  return { scanner, occlusion }
}
