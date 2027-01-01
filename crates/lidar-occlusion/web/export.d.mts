import type { Plot } from './analyze.mjs'
export function exportParts(plot: Plot, kind: 'track' | 'beams' | 'voxels'): string[]
