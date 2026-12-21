// The Map / Satellite choice, apart from `map-satellite-imagery.tsx` so DOM-free files can name it without
// reaching the component (which re-exports it).

/** A basemap a page's Layers control offers: the vector map, or Esri imagery under its labels. */
export type ImageryBasemap = 'map' | 'satellite'

/** Map, Satellite or Esri's topographic map (`TOPO_BASEMAPS`), for a map that offers all three. */
export type BasemapWithTopo = ImageryBasemap | 'topo'
