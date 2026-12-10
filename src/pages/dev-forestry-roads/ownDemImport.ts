/**
 * Reading a window of a person's own large bare-earth GeoTIFF (`ownDem.ts` holds the rules). The
 * header is read through `Blob` slices, the window through `readLocalDemWindow`, so a 1 GB file
 * costs only the rows the window crosses. No DOM and no network: the file is passed in.
 */
import { openDem, readLocalDemWindow, type DemFile } from './localDemWindow'
import {
  boxSize,
  defaultOwnDemChoice,
  isRefused,
  ownDemExtent,
  ownDemFingerprint,
  ownDemPlan,
  roadsBox,
  type Box,
  type OwnDemInfo,
  type OwnDemRef,
  type OwnDemWindowChoice,
} from './ownDem'
import { roadProjection, type TerrainImportNeeds } from './terrain'
import type { Coordinate, TerrainMetadata, TerrainSource } from './types'

/** Where the open project and the map are, for the window's choices (lon/lat). */
export interface OwnDemWhere {
  view?: Coordinate
  roads?: readonly Coordinate[]
  /** Ground kept round the roads: their section reach and a margin. */
  roadMarginM?: number
}

/** The file's header, as `ownDemPlan` reads it. Refuses what the window reader refuses. */
export async function readOwnDemHeader(file: DemFile): Promise<OwnDemInfo> {
  const dem = await openDem(file)
  return {
    name: file.name,
    size: file.size,
    epsg: dem.epsg,
    corner: dem.corner,
    cell: dem.cell,
    width: dem.image.getWidth(),
    height: dem.image.getHeight(),
  }
}

/** The view and the roads in the file's projection. */
export function whereInFile(info: OwnDemInfo, where: OwnDemWhere): { view?: [number, number]; roads?: Box } {
  const projection = roadProjection(info.epsg)
  const toFile = (c: Coordinate) => projection.forward([c[0], c[1]]) as [number, number]
  const roads = where.roads?.length ? roadsBox(where.roads.map(toFile), where.roadMarginM ?? 0) : null
  return { ...(where.view ? { view: toFile(where.view) } : {}), ...(roads ? { roads } : {}) }
}

/** The question the import asks of a file too large to read whole. */
export function ownDemWindowNeed(info: OwnDemInfo, where: OwnDemWhere): NonNullable<TerrainImportNeeds['window']> {
  const inFile = whereInFile(info, where)
  return { file: info.name, info, ...inFile, suggested: defaultOwnDemChoice(info, inFile) }
}

/**
 * Reads the chosen window and records the file it came from (`TerrainMetadata.ownDem`). Throws with
 * nothing changed when the choice reads nothing.
 */
export async function readOwnDem(
  file: DemFile,
  info: OwnDemInfo,
  choice: OwnDemWindowChoice,
  where: OwnDemWhere,
  verticalReference: string,
  signal?: AbortSignal,
): Promise<{ metadata: TerrainMetadata; source: TerrainSource; summary: string }> {
  const plan = ownDemPlan(info, choice, whereInFile(info, where))
  if (isRefused(plan)) throw Error(plan.refused)
  return readOwnDemBox(file, info, plan.box, choice.cellFactor, verticalReference, signal)
}

/** Reads one box of the file (`ownDemPlan` or `ownDemExtension` chose it) as the terrain. */
export async function readOwnDemBox(
  file: DemFile,
  info: Pick<OwnDemInfo, 'epsg' | 'corner' | 'cell' | 'width' | 'height'>,
  box: Box,
  cellFactor: number,
  verticalReference: string,
  signal?: AbortSignal,
): Promise<{ metadata: TerrainMetadata; source: TerrainSource; summary: string }> {
  const read = await readLocalDemWindow(
    [file],
    { box },
    {
      name: file.name,
      verticalReference,
      sourceLabel: 'Your own GeoTIFF',
      cellFactor,
      readFrom: 'the chosen file',
      signal,
    },
  )
  const extent = ownDemExtent(info)
  const cellM = Math.abs(info.cell[0])
  const ref: OwnDemRef = {
    name: file.name.slice(0, 200),
    size: file.size,
    lastModified: file.lastModified ?? 0,
    fingerprint: await ownDemFingerprint(file),
    epsg: info.epsg,
    cellM,
    cellFactor,
    extent: [extent[0], extent[1], extent[2], extent[3]],
    readSha256: read.metadata.sha256!,
  }
  const whole = box.every((v, i) => Math.abs(v - extent[i]) < cellM / 2)
  const summary = `${whole ? `Read all of ${file.name}` : `Read ${boxSize(box)} of ${file.name} (the file is ${boxSize(extent)})`} at ${cellM * cellFactor} m cells${cellFactor > 1 ? `, each the mean of ${cellFactor} × ${cellFactor} of its ${cellM} m cells` : ''}; ${read.coveragePercent.toFixed(0)}% of them have ground.`
  return { metadata: { ...read.metadata, ownDem: ref }, source: read.source, summary }
}
