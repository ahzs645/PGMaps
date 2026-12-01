/**
 * A shapefile dropped as a folder's contents: its parts joined into layers by name, and what ArcGIS
 * keeps beside them set aside. A forester exporting from ArcGIS Pro drags in `WA009.shp`, `.shx`,
 * `.dbf`, `.prj`, `.sbn`, `.sbx`, `.shp.xml` and the `.shp.<host>.<pid>.sr.lock` files of a layer
 * open in ArcGIS, often with other files beside them; the reader needs the .shp, its .dbf for the
 * attributes, its .prj for the coordinate system and its .cpg for the text encoding, and nothing from
 * the rest. Moved from the visual quality page's `shapeImport.ts` so every importer reads a dropped
 * folder the same way.
 *
 * No DOM and no network: it works on anything with a `name`.
 */

/** The parts of a shapefile a reader takes: geometry, attributes, projection and code page. */
export const SHAPEFILE_PART = /\.(shp|dbf|prj|cpg)$/i

/**
 * What ArcGIS writes beside a shapefile and the reader needs nothing from: the record index, the
 * spatial indexes, the metadata (`.shp.xml`) and the lock files a layer open in ArcGIS leaves
 * (`WA009.shp.LOBBCTSPN.12345.6789.sr.lock`).
 */
export const SHAPEFILE_EXTRA = /\.(shx|sbn|sbx|qix|fix|atx|ain|aih|xml|lock)$/i

/** What a file picker for loose shapefiles should offer beside its other formats. */
export const SHAPEFILE_PARTS_ACCEPT = '.shp,.dbf,.prj,.cpg,.shx'

export type ShapefilePart = 'shp' | 'dbf' | 'prj' | 'cpg'

export interface ShapefileLayer<F> {
  /** The layer's name without the part's extension, as the files spell it. */
  name: string
  shp?: F
  dbf?: F
  prj?: F
  cpg?: F
}

export interface GroupedFiles<F> {
  /** One entry a layer, in the order its first part arrived. */
  layers: ShapefileLayer<F>[]
  /** ArcGIS's index, metadata and lock files, passed over. */
  extras: F[]
  /** Everything else, for the caller to read or route. */
  others: F[]
}

/**
 * Splits picked or dropped files into shapefile layers, ArcGIS extras and other files. `Plan.shp`
 * and `PLAN.DBF` are one layer: names are compared without case. A file's folder path, where the
 * caller passes one as `name`, is kept apart, so two folders' `WA009.shp` stay two layers.
 */
export function groupShapefileParts<F extends { name: string }>(
  files: readonly F[],
  nameOf: (file: F) => string = (file) => file.name,
): GroupedFiles<F> {
  const layers = new Map<string, ShapefileLayer<F>>()
  const extras: F[] = []
  const others: F[] = []
  for (const file of files) {
    const name = nameOf(file)
    const part = SHAPEFILE_PART.exec(name)?.[1]?.toLowerCase() as ShapefilePart | undefined
    if (part) {
      const base = name.slice(0, -part.length - 1)
      const key = base.toLowerCase()
      const layer = layers.get(key) ?? { name: base.split('/').pop() ?? base }
      layer[part] = file
      layers.set(key, layer)
    } else if (SHAPEFILE_EXTRA.test(name)) extras.push(file)
    else others.push(file)
  }
  return { layers: [...layers.values()], extras, others }
}

/**
 * Why a layer cannot be read, or null when it can. A layer with no .shp has no geometry; one with no
 * .prj has coordinates in a projection nothing names, and read as longitude and latitude they land
 * nowhere near BC (BC Albers lands off Africa).
 */
export function shapefileLayerProblem<F extends { name: string }>(layer: ShapefileLayer<F>): string | null {
  const named = layer.shp ?? layer.dbf ?? layer.prj ?? layer.cpg
  if (!layer.shp)
    return `${named?.name ?? layer.name} came without its .shp. Add the layer's .shp, .dbf and .prj together.`
  if (!layer.prj)
    return `${layer.shp.name} came without its .prj, so its coordinate system is unknown. Add the layer's .prj with it.`
  return null
}
