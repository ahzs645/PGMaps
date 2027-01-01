import { describe, expect, it } from 'vitest'
import {
  CHUNK_RELOAD_WINDOW_MS,
  chunkFailureMessage,
  decideChunkFailure,
  isChunkLoadError,
  readReloadMarker,
} from './chunkReload'

const NOW = 1_800_000_000_000
const facts = { now: NOW, lastReloadAt: null, storageWritable: true, networkReachable: true }

describe('isChunkLoadError', () => {
  it('knows each browser’s failed dynamic import and Vite’s stylesheet preload', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://pgmaps.ca/assets/RoadDesign-abc123.js',
      'error loading dynamically imported module: https://pgmaps.ca/assets/x.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/RoadDesign-abc123.css',
    ]) {
      expect(isChunkLoadError(new TypeError(message))).toBe(true)
    }
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'x' })).toBe(true)
  })

  it('leaves a fault in the code alone', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false)
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
  })
})

describe('readReloadMarker', () => {
  it('reads a stored time and refuses anything else', () => {
    expect(readReloadMarker(String(NOW))).toBe(NOW)
    expect(readReloadMarker(null)).toBeNull()
    expect(readReloadMarker('')).toBeNull()
    expect(readReloadMarker('yes')).toBeNull()
    expect(readReloadMarker('-5')).toBeNull()
  })
})

describe('decideChunkFailure', () => {
  it('reloads once, storing the time', () => {
    expect(decideChunkFailure(facts)).toEqual({ kind: 'reload', marker: String(NOW) })
  })

  it('stops when the last reload for this was within the window', () => {
    expect(decideChunkFailure({ ...facts, lastReloadAt: NOW - 5_000 })).toEqual({ kind: 'repeated' })
    expect(decideChunkFailure({ ...facts, lastReloadAt: NOW - CHUNK_RELOAD_WINDOW_MS + 1 })).toEqual({
      kind: 'repeated',
    })
  })

  it('reloads again for a later deploy, after the window', () => {
    expect(decideChunkFailure({ ...facts, lastReloadAt: NOW - CHUNK_RELOAD_WINDOW_MS }).kind).toBe('reload')
  })

  it('counts a marker from the future as recent, so a clock set back cannot loop', () => {
    expect(decideChunkFailure({ ...facts, lastReloadAt: NOW + 3_600_000 })).toEqual({ kind: 'repeated' })
  })

  it('never reloads with no network', () => {
    expect(decideChunkFailure({ ...facts, networkReachable: false })).toEqual({ kind: 'offline' })
  })

  it('never reloads when the marker cannot be kept', () => {
    expect(decideChunkFailure({ ...facts, storageWritable: false })).toEqual({ kind: 'no-guard' })
  })

  it('says why for every outcome', () => {
    for (const kind of ['reload', 'reloading', 'repeated', 'offline', 'no-guard'] as const) {
      const message = chunkFailureMessage(kind)
      expect(message.title.length).toBeGreaterThan(0)
      expect(message.body.length).toBeGreaterThan(0)
    }
    expect(chunkFailureMessage('repeated').title).toBe('This page could not load its files')
  })
})
