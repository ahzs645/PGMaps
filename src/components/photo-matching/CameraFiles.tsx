/**
 * Opening and saving cameras: one small JSON file (`cameraFile`, `readCameraFile`) that any screen here reads. It holds
 * names and cameras, never a photo.
 */
import { Download, FileInput } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { downloadText } from '@/lib/download'
import { cameraFile } from '@/lib/photoMatching/matchedCamera'

export function CameraFiles({
  cameras,
  fileName,
  onOpen,
  multiple = false,
  disabled = false,
}: {
  /** The cameras to save. */
  cameras: Parameters<typeof cameraFile>[0]
  fileName: string
  onOpen: (files: File[]) => void
  /** Several files at once, one case each, as the bench writes them. */
  multiple?: boolean
  disabled?: boolean
}) {
  return (
    <>
      <FileButton
        size="xs"
        label="Load camera estimates"
        accept=".json,application/json"
        multiple={multiple}
        className="touch:min-h-10"
        disabled={disabled}
        onFiles={(files) => {
          if (files.length) onOpen(files)
        }}
      >
        <FileInput />
        Open cameras
      </FileButton>
      <Button
        type="button"
        size="xs"
        touchSize="default"
        variant="outline"
        disabled={disabled || !cameras.length}
        onClick={() => downloadText(cameraFile(cameras), fileName, 'application/json')}
      >
        <Download />
        Save cameras
      </Button>
    </>
  )
}
