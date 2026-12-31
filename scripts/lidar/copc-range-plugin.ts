import type { Plugin } from 'vite'

/**
 * maplibre-gl-lidar 0.21.0 (MIT) turns a local File into one large ArrayBuffer,
 * and its URL reader accepts whole-file responses. Its bundled copc.js already
 * takes a (begin, end) => Promise<Uint8Array> getter. Forward that optional getter
 * for the importer. If a checked range fails, never retry the URL as a full download.
 * The name, camera, LAS decoding, node budget and EPT stay native.
 * This loader also recognises only WKT1 compound coordinates. Accept the host's
 * horizontal definition for supported WKT1/2 without replacing the file's WKT
 * or the reader for vertical units. Revisit when upstream exposes these hooks.
 */
export function copcRangePlugin(): Plugin {
  return {
    name: 'pgmaps-copc-ranges',
    enforce: 'pre',
    transform: {
      filter: { id: /\/maplibre-gl-lidar\/dist\/LidarLayerAdapter-[^/]+\.js(?:\?.*)?$/ },
      handler(code) {
        const create = 'new CopcStreamingLoader(source, {'
        const open = 'if (typeof this._originalSource === "string") {'
        const horizontal = 'extractProjcsFromWkt$1(this._copc.wkt)'
        const fallback = '&& typeof source === "string") {'
        if ([create, open, horizontal, fallback].some((marker) => code.split(marker).length !== 2))
          throw Error('Review maplibre-gl-lidar ranges and coordinate handling before updating the streaming loader.')
        return code
          .replace(
            create,
            'new CopcStreamingLoader(options?.getRange ?? source, { horizontalProjection: options?.horizontalProjection,',
          )
          .replace(horizontal, `this._options.horizontalProjection?.(this._copc.wkt) ?? ${horizontal}`)
          .replace(fallback, '&& !options?.getRange ' + fallback)
          .replace(
            open,
            `if (typeof this._originalSource === "function") {
            this._source = this._originalSource;
            this._copc = await Copc.create(this._source);
          } else ${open}`,
          )
      },
    },
  }
}
