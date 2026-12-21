import Dexie, { type EntityTable } from 'dexie'
import { MAX_USER_DATASET_FILE_BYTES, parseUserDatasetText, type ParsedUserDataset } from './parseUserDataset'
export * from './parseUserDataset'

/** Prefix that marks a metric recipe source as a user-uploaded dataset. */
export const USER_DATASET_SOURCE_PREFIX = 'user.'

export interface UserDatasetRecord {
  id: string
  label: string
  fileName: string
  format: 'geojson' | 'csv'
  createdAt: string
  featureCount: number
  propertyKeys: string[]
  collection: GeoJSON.FeatureCollection
}

/** Lightweight projection used for lists so the geometry payload stays in IndexedDB. */
export interface UserDatasetSummary {
  id: string
  label: string
  fileName: string
  format: 'geojson' | 'csv'
  createdAt: string
  featureCount: number
  propertyKeys: string[]
}

class IndexLabDatabase extends Dexie {
  userDatasets!: EntityTable<UserDatasetRecord, 'id'>

  constructor() {
    super('pgmaps-index-lab')
    this.version(1).stores({
      // Geometry lives in the unindexed `collection` field.
      userDatasets: 'id, label, createdAt',
    })
  }
}

let database: IndexLabDatabase | null = null

function getDatabase(): IndexLabDatabase {
  if (!database) database = new IndexLabDatabase()
  return database
}

export function userDatasetSourceId(datasetId: string): `user.${string}` {
  return `${USER_DATASET_SOURCE_PREFIX}${datasetId}` as `user.${string}`
}

export function isUserDatasetSource(source: string): source is `user.${string}` {
  return source.startsWith(USER_DATASET_SOURCE_PREFIX)
}

export async function listUserDatasets(): Promise<UserDatasetSummary[]> {
  const records = await getDatabase().userDatasets.orderBy('createdAt').reverse().toArray()
  return records.map((record) => ({
    id: record.id,
    label: record.label,
    fileName: record.fileName,
    format: record.format,
    createdAt: record.createdAt,
    featureCount: record.featureCount,
    propertyKeys: record.propertyKeys,
  }))
}

export async function loadUserDatasetCollections(): Promise<Record<string, GeoJSON.FeatureCollection>> {
  const records = await getDatabase().userDatasets.toArray()
  return Object.fromEntries(records.map((record) => [userDatasetSourceId(record.id), record.collection]))
}

export async function saveUserDataset(record: UserDatasetRecord): Promise<void> {
  await getDatabase().userDatasets.put(record)
}

export async function deleteUserDataset(id: string): Promise<void> {
  await getDatabase().userDatasets.delete(id)
}

export function createUserDatasetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `upload_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export async function parseUserDatasetFile(file: File): Promise<ParsedUserDataset> {
  if (file.size > MAX_USER_DATASET_FILE_BYTES) {
    throw new Error(`File is larger than ${Math.round(MAX_USER_DATASET_FILE_BYTES / (1024 * 1024))} MB.`)
  }
  const text = await file.text()
  return parseUserDatasetText(text, file.name)
}
