import { describe, expect, it, vi } from 'vitest'
import { photoCrop, paintPhotoLayers } from './photoRendering'
import { emptyPhotoEdits, type PhotoSheet } from '@/lib/fieldNotes/photoSheet'
import { stylePhoto } from '@/lib/fieldNotes/photoStyles'

describe('photo exports', () => {
  it('crops to visible working pixels at 2× and leaves out the empty margins', () => {
    const view = { left: 80, top: 30, width: 400, height: 300 }
    expect(photoCrop({ left: 180, top: 30, width: 200, height: 300 }, view, 800, 1200)).toEqual({
      left: 0,
      top: 0,
      width: 800,
      height: 1200,
    })
    expect(photoCrop({ left: -40, top: -60, width: 800, height: 600 }, view, 1600, 1200)).toEqual({
      left: 240,
      top: 180,
      width: 800,
      height: 600,
    })
  })
  it('paints just the visible spans of a chosen feature and drops hidden layers', () => {
    const sheet: PhotoSheet = {
      format: 'pgmaps-photo-layers',
      version: 1,
      width: 150,
      height: 100,
      image: '',
      layers: [
        {
          label: 'Test',
          color: '#ffaa22',
          width: 1,
          runs: [],
          owners: [],
          mask: {
            width: 3,
            height: 3,
            spans: [
              [0, 1, 3, 7],
              [1, 0, 1, 3],
              [1, 1, 3, 7],
            ],
          },
        },
      ],
    }
    const edits = stylePhoto(emptyPhotoEdits(), { layer: 0, feature: 7 }, { fill: 0.5, color: '#123456' })
    const fillRect = vi.fn()
    const context = { fillRect, save: vi.fn(), restore: vi.fn() } as unknown as CanvasRenderingContext2D
    paintPhotoLayers(context, sheet, edits)
    expect(fillRect.mock.calls).toEqual([
      [50, 0, 100, 33],
      [50, 33, 100, 34],
    ])
    expect(context.fillStyle).toBe('#123456')
    expect(context.globalAlpha).toBe(0.5)
    fillRect.mockClear()
    paintPhotoLayers(context, sheet, { ...edits, hidden: [0] })
    expect(fillRect).not.toHaveBeenCalled()
  })
})
