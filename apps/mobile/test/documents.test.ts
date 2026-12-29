import { beforeEach, expect, it, vi } from 'vitest'
import { pickDocument, readDocument } from '../src/native/documents'

const { pick, deleted } = vi.hoisted(() => ({ pick: vi.fn(), deleted: vi.fn() }))
vi.mock('expo-document-picker', () => ({ getDocumentAsync: pick }))
vi.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    exists = true
    constructor(public uri: string) {}
    delete() {
      deleted(this.uri)
    }
  },
}))

beforeEach(() => {
  pick.mockReset()
  deleted.mockReset()
})
it('only releases the picker copy, including when a parser fails', async () => {
  const uri = 'file:///cache/DocumentPicker/import.gpx'
  pick.mockResolvedValueOnce({ canceled: false, assets: [{ uri, name: 'import.gpx' }] })
  await expect(
    readDocument('notes', async () => {
      throw Error('Bad GPX')
    }),
  ).rejects.toThrow('Bad GPX')
  expect(deleted).toHaveBeenCalledWith(uri)
  pick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///documents/import.gpx', name: 'import.gpx' }] })
  expect(await readDocument('notes', async (_, name) => name)).toBe('import.gpx')
  expect(deleted).toHaveBeenCalledTimes(1)
})
it('allows one picker at a time and releases the lock on cancellation or failure', async () => {
  pick.mockResolvedValueOnce({ canceled: true })
  const pending = pickDocument('pdf')
  expect(await pickDocument('form')).toBeUndefined()
  expect(await pending).toBeUndefined()
  expect(pick).toHaveBeenCalledTimes(1)
  expect(pick).toHaveBeenCalledWith({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false })
  pick.mockRejectedValueOnce(Error('cancelled'))
  await expect(pickDocument('project')).rejects.toThrow()
  pick.mockResolvedValueOnce({ canceled: true })
  await pickDocument('scene')
  expect(pick).toHaveBeenCalledTimes(3)
})
