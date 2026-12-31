// What a download asks of `@/lib/offlinePacks`: kept free of React Native and the file system, so the checkpoint and
// the download form can read it in tests.
import type { PackRequest, PackSelector } from '@/lib/offlinePacks/model'
import type { Selection } from './area'

/** The pack's area as the person chose it: a corridor keeps its line and width, a drawn shape its outline. */
export function packSelector(selection: Selection): PackSelector {
  const name = selection.coverage?.slice(0, 160)
  const c = selection.corridor
  if (c)
    return c.routeId
      ? { kind: 'route', routeId: c.routeId, line: c.line, bufferMetres: c.bufferMetres, name }
      : { kind: 'corridor', line: c.line, bufferMetres: c.bufferMetres, name }
  if (selection.polygon) return { kind: 'polygon', polygon: selection.polygon, name }
  return { kind: 'bounds', bounds: selection.bounds, name }
}

export const wantsPack = (request?: PackRequest) => !!request && Object.values(request).some(Boolean)
