/**
 * Route tools shared by every map: elevation sampling, profile and travel time, vertex editing with
 * undo, snapping to mapped lines, and a fly-along camera. Pure, DOM-free and Hermes-safe: the web
 * (`/dev/outdoors`), the ski page and PGMaps Field import the same code. `docs/route-tools.md` is
 * the contract; browser-only adapters are in `./web/`.
 */
export * from './geometry'
export * from './openMeteo'
export * from './elevation'
export * from './profile'
export * from './edit'
export * from './history'
export * from './snapping'
export * from './flyAlong'
export {
  buildLineNetwork,
  JOIN_TOLERANCE_METRES,
  type LineNetwork,
  type LineNetworkOptions,
  type NetworkEdge,
  type NetworkVertex,
} from './lineNetwork'
