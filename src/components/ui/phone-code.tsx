/**
 * A link as a QR code, so a phone can open what is on this screen without sending it anywhere
 * (docs/library-and-sharing.md, **From a computer**). Drawn only when asked for, and only for links short
 * enough to scan from a screen; a longer one is sent as a link or a file.
 */
import { QrCode } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

/** About a version 28 code: still read from a laptop screen at arm's length. */
const MAX_CODE_CHARS = 1200

export function PhoneCode({ link }: { link: string }) {
  const [picture, setPicture] = useState<string>()
  if (link.length > MAX_CODE_CHARS) return null
  if (picture)
    return (
      <span className="mt-2 block" data-testid="phone-code">
        {/* Always dark on white: many cameras cannot read a light code on a dark ground. */}
        <img src={picture} alt="QR code of the link" className="w-full max-w-64 rounded-md bg-white" />
        <span className="mt-1 block">Scan it with the phone&apos;s camera.</span>
      </span>
    )
  return (
    <Button
      size="xs"
      variant="outline"
      className="mt-2 flex"
      onClick={() =>
        void import('uqr').then(({ renderSVG }) =>
          setPicture('data:image/svg+xml,' + encodeURIComponent(renderSVG(link, { border: 3 }))),
        )
      }
    >
      <QrCode /> Show a code for a phone
    </Button>
  )
}
