/**
 * The portal's source and WMS layer shapes, as a workspace keeps them. `@/lib/nechakoPortal` declares
 * the same two types beside its DOM readers; a workspace names these so the portable state modules
 * (`state/workspace.ts`) need nothing from it. `state/web.tsx` holds the two declarations equal.
 */
export type PortalSource = {
  name: string
  type: string
  resource: string
  attributions?: string | null
}

export type WmsLayer = {
  name: string
  title: string
  queryable: boolean
  crs: string[]
  styles: { name: string; title: string }[]
  bounds?: [number, number, number, number]
}

export type WmsCapabilities = {
  layers: WmsLayer[]
  featureInfoFormats: string[]
  mapFormats: string[]
}
