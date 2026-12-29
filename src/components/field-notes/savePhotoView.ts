import { saveFileAs } from '@/lib/saveFile'
import type { PhotoSave } from './photoRendering'

export const savePhotoView: PhotoSave = async (format, content) => {
  const png = format === 'png'
  const result = await saveFileAs({
    suggestedName: png ? 'Photo view.png' : 'Photo layers.json',
    type: {
      extension: format,
      mime: png ? 'image/png' : 'application/json',
      description: png ? 'Photo view' : 'Editable photo layers',
    },
    content,
  })
  return result.outcome === 'cancelled'
    ? 'Export cancelled'
    : result.outcome === 'downloaded'
      ? 'Download started'
      : 'Saved'
}
