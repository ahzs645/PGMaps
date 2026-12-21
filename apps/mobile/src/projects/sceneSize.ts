import type { MapFrame } from '@/lib/mapApps/interaction'

/** Fit to the visible map for both a publication and its download. The stage
 * top already accounts for the safe area, toolbar and any chapter tabs. */
export function sceneSize(
  window: { width: number; height: number },
  reader?: { frame: MapFrame; stage?: { top: number } },
) {
  if (!reader) return { width: window.width, height: window.height * 0.44 }
  const { frame, stage } = reader
  return { width: frame.width - frame.left, height: Math.max(1, frame.bottom - (stage?.top ?? 100)) }
}
