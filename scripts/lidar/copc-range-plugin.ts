import type { Plugin } from 'vite'

/**
 * maplibre-gl-lidar 0.21.0 (MIT) turns a local File into one large ArrayBuffer,
 * and its URL reader accepts whole-file responses. Its bundled copc.js already
 * takes a (begin, end) => Promise<Uint8Array> getter. Forward that optional getter
 * for the importer. If a checked range fails, never retry the URL as a full download.
 * The name, camera, LAS decoding, node budget and EPT stay native.
 * This loader also recognises only WKT1 compound coordinates. Accept the host's
 * horizontal definition for supported WKT1/2 and GeoKey-only LAS files without
 * replacing the file's WKT or the reader for vertical units. Revisit when
 * upstream exposes these hooks.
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
        const stream = 'this._streamingLoaders.set(id, streamingLoader);'
        const hierarchy = 'console.warn("Failed to load nodes for viewport:", err);'
        const extra = 'DIMENSION_CONFIGS$1[dimName] || { arrayType: "float32" }'
        const full = 'this._loader.load(source, onProgress)'
        const regular = 'if (wkt) try {'
        const projection = 'extractProjcsFromWkt$2(wkt), "EPSG:4326"'
        const vertical = 'verticalUnitFactor = getVerticalUnitConversionFactor$2(wkt);'
        const wasm = '"https://unpkg.com/laz-perf@0.0.7/lib/web/laz-perf.wasm"'
        const positions = 'load(buffer, LAZPerfLoader, {\n\t\t\tlas: {\n\t\t\t\tshape: "mesh",\n\t\t\t\tfp64: false'
        if (
          [create, open, horizontal, fallback, stream, hierarchy, extra, full, positions].some(
            (marker) => code.split(marker).length !== 2,
          ) ||
          [regular, projection, vertical, wasm].some((marker) => code.split(marker).length !== 3)
        )
          throw Error('Review maplibre-gl-lidar ranges, decoder and coordinates before updating the streaming loader.')
        // The adapter ships the same 0.0.7 binary as the restoration worker. Resolving the
        // package by name from here would select its nested 0.0.6 dependency instead.
        // Vite resolves the base path, including when PGMaps is served from a subdirectory.
        const decoder = "import pgmapsLazPerfUrl from './laz-perf.wasm?url';\n"
        return (
          decoder +
          code
            .split(wasm)
            .join('pgmapsLazPerfUrl')
            // Each load owns its projection, even while a previous file is still decoding.
            .replace(
              full,
              '(options?.projection ? Object.assign(new PointCloudLoader(), { pgmapsProjection: options.projection }) : this._loader).load(source, onProgress)',
            )
            // Both the LAS 1.2/1.4 reader and its loaders.gl fallback need the same transformation.
            .split(regular)
            .join('if (this.pgmapsProjection || wkt) try {')
            .split(projection)
            .join('this.pgmapsProjection ?? ' + projection)
            .split(vertical)
            .join('if (wkt) ' + vertical)
            // Keep metre coordinates in double precision until the fallback subtracts its local origin.
            .replace(positions, positions.replace('fp64: false', 'fp64: !!this.pgmapsProjection'))
            .replace(
              create,
              'new CopcStreamingLoader(options?.getRange ?? source, { horizontalProjection: options?.horizontalProjection,',
            )
            .replace(horizontal, `this._options.horizontalProjection?.(this._copc.wkt) ?? ${horizontal}`)
            .replace(fallback, '&& !options?.getRange ' + fallback)
            // After initialization only the loader sees node failures. Send those and hierarchy
            // failures through the control's existing loaderror path for checked streams.
            .replace(
              stream,
              `${stream}
            if (options?.getRange) streamingLoader.on("error", (_, error) => this._emitWithData("loaderror", { error }));`,
            )
            .replace(hierarchy, `streamingLoader._emit("error", err); ${hierarchy}`)
            // The default Float32 attribute rounds distinct row IDs above 2^24 to the same value.
            // Keep only an unscaled uint32 original_row exact, including in point-click events.
            .replace(
              extra,
              () => `dimName === "original_row" && this._copc.eb.some(
                e => e.name === dimName && e.type === "unsigned" && e.length === 4 &&
                  (e.scale ?? 1) === 1 && (e.offset ?? 0) === 0
              ) ? { arrayType: "uint32" } : ${extra}`,
            )
            .replace(
              open,
              `if (typeof this._originalSource === "function") {
            this._source = this._originalSource;
            this._copc = await Copc.create(this._source);
          } else ${open}`,
            )
        )
      },
    },
  }
}
