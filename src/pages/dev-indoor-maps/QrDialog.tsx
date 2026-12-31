import { useState } from 'react'
import { Download, Link2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadBlob, downloadText } from '@/lib/download'
import { qrCode } from './qr'
import { qrLayout, qrSvg } from './qrFile'

/** The code as a picture 1,200 pixels wide, sharp at 10 cm on paper. */
async function qrPng(code: boolean[][], caption: readonly string[]): Promise<Blob> {
  const { width, height, quiet, text } = qrLayout(code, caption)
  // A whole number of pixels to a module keeps its edges sharp.
  const scale = Math.ceil(1200 / width)
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#000000'
  code.forEach((row, y) =>
    row.forEach((on, x) => on && context.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale)),
  )
  context.textAlign = 'center'
  for (const { line, size, y, bold } of text) {
    context.font = (bold ? 'bold ' : '') + size * scale + 'px Helvetica, Arial, sans-serif'
    context.fillText(line, canvas.width / 2, y * scale, canvas.width - 2 * scale)
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('The picture could not be made.'))), 'image/png'),
  )
}

/** A code for a room, or for a sign that says "You are here" and starts directions there. */
export default function QrDialog({
  name,
  file,
  room,
  start,
  onClose,
}: {
  name: string
  file: string
  room: string
  /** Left out where directions cannot start. `at` is the room they start from. */
  start?: { url: string; at: string }
  onClose: () => void
}) {
  const [kind, setKind] = useState<'room' | 'start'>('room')
  const url = kind === 'start' && start ? start.url : room
  const code = qrCode(url)
  const caption = kind === 'start' ? ['You are here', name] : [name, 'UNBC campus map']
  const svg = qrSvg(code, caption)
  const save = 'qr-' + (kind === 'start' ? 'you-are-here-' : '') + file.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return (
    <DialogShell size="md" title={'QR code for ' + name} onClose={onClose}>
      <div className="space-y-4">
        {start && (
          <SegmentedControl
            size="sm"
            label="What the code opens"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'room', label: 'This place' },
              { value: 'start', label: 'You are here' },
            ]}
          />
        )}
        <div
          role="img"
          aria-label={'QR code: ' + caption.join(', ')}
          className="mx-auto w-64 max-w-full overflow-hidden rounded-lg border bg-white [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <p className="text-sm text-muted-foreground">
          {kind === 'start'
            ? 'For a sign on the wall. It opens the map with directions starting here' +
              (start && start.at !== name ? ', from ' + start.at + ' where the room is entered.' : '.')
            : 'It opens the map at this place.'}
        </p>
        <p className="break-all text-xs text-muted-foreground">{url}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={async () => downloadBlob(await qrPng(code, caption), save + '.png')}>
            <Download /> PNG
          </Button>
          <Button size="sm" variant="outline" onClick={() => downloadText(svg, save + '.svg', 'image/svg+xml')}>
            <Download /> SVG
          </Button>
          <CopyButton className={buttonVariants({ size: 'sm', variant: 'outline' })} text={() => url}>
            <Link2 /> Copy link
          </CopyButton>
        </div>
      </div>
    </DialogShell>
  )
}
