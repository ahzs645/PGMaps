/**
 * GDAL (gdal3.js, WebAssembly in its own worker) for the formats a planner actually has, and for writing a
 * result back out as a File Geodatabase ArcGIS Pro can open. The reading and writing are the toolkit's
 * (`@pgmaps/geo-toolkit/vector-files`); this file serves it PG Maps' copy of GDAL.
 */
import { filesFromDrop, filesFromInput } from '@/components/ui/picked-files'
import { createVectorFiles } from '@pgmaps/geo-toolkit/vector-files'

export { filesFromDrop, filesFromInput }
export {
  detectDatasets,
  expandZips,
  layerGeoJson,
  type DetectedDataset,
  type LayerField,
  type LayerInfo,
  type OutputLayer,
  type SourceFile,
} from '@pgmaps/geo-toolkit/vector-files'

const files = createVectorFiles(async () => {
  const [{ default: initGdalJs }, js, data, wasm] = await Promise.all([
    import('gdal3.js'),
    import('gdal3.js/dist/package/gdal3.js?url'),
    import('gdal3.js/dist/package/gdal3WebAssembly.data?url'),
    import('gdal3.js/dist/package/gdal3WebAssembly.wasm?url'),
  ])
  return initGdalJs({ paths: { js: js.default, data: data.default, wasm: wasm.default } })
})

export const { loadGdal, listLayers, readLayer, writeGeodatabase } = files
/** Borrow the shared GDAL worker for something else, one caller at a time. */
export const withBrowserGdal = files.withGdal
