import { useState } from 'react'
import type { Cloud } from '../cloud'
import type { ExtraStart, SceneExtra } from '../extras/sceneExtra'

export function useBasemap(_cloud: Cloud, { start }: ExtraStart): SceneExtra {
  const [visible, show] = useState(start)
  return { key: 'basemap', visible, show, geometry: null }
}
