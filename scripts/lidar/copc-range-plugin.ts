import type { Plugin } from 'vite'

/**
 * maplibre-gl-lidar 0.21.0 (MIT) turns a local File into one large ArrayBuffer,
 * and its URL reader accepts whole-file responses. Its bundled copc.js already
 * takes a (begin, end) => Promise<Uint8Array> getter. Forward that optional getter
 * for the importer. The name, camera, LAS decoding, node budget and EPT stay native.
 * Keep the change local to the two calls in the pinned ESM bundle. Revisit when
 * upstream exposes a range reader. A dependency update must fail visibly if it
 * would silently restore whole-block reads.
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
        if (code.split(create).length !== 2 || code.split(open).length !== 2)
          throw Error('Review maplibre-gl-lidar range support before updating the streaming loader.')
        return code.replace(create, 'new CopcStreamingLoader(options?.getRange ?? source, {').replace(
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
