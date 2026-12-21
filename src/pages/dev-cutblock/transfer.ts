import type { NavigateFunction } from 'react-router-dom'

export const targets = [
  { path: '/dev/forestry/avast-volume', title: 'AVAST volume' },
  { path: '/dev/forestry/visual-quality', title: 'Visual quality' },
  { path: '/dev/forestry/thlb-impact', title: 'THLB impact' },
  { path: '/dev/forestry/road-design', title: 'Road design' },
]
/** Use the same File interface as each tool's local picker. Keep geometry out of URLs. */
export function sendBlocks(path: string, content: string, navigate: NavigateFunction) {
  const file = new File([content], 'cutblocks.geojson', { type: 'application/geo+json' })
  navigate(path, { state: { cutblockFile: file } })
}
