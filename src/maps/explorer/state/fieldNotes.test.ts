import { expect, it } from 'vitest'
import { testRegistry, settledValue } from '@/lib/state/testing'
import { serializeNotes, maxImage, type FieldNote } from '@/lib/fieldNotes/notebook'
import { readFieldFileAtom } from './fieldNotes'

it('opens only the chosen file and rejects a large photo before decoding', async () => {
  const registry = testRegistry()
  const note: FieldNote = { id: 'road', at: '2026-10-10T00:00:00Z', kind: 'point', points: [[0, 0]], note: 'Test' }
  try {
    const file = new Blob([serializeNotes([note])])
    registry.set(readFieldFileAtom, { file, photo: false, decode: (b) => new TextDecoder().decode(b) })
    expect(await settledValue(registry, readFieldFileAtom)).toEqual({ notes: [note] })
    registry.set(readFieldFileAtom, {
      file: { size: maxImage + 1 },
      photo: true,
      decode: () => {
        throw Error('Decoded')
      },
    })
    await expect(settledValue(registry, readFieldFileAtom)).rejects.toThrow('6 MB')
  } finally {
    registry.dispose()
  }
})
