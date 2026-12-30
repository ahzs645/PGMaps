import type { ReactNode } from 'react'

const SMALL = { width: 80, height: 64 }

/** Shared detail view for the campus and film spot lists. Coordinates and
 * crop width are fractions of the original picture. Shift at an edge so
 * that the mark stays on the feature as the crop reaches the border. */
export function SpotCrop({
  width,
  height,
  x,
  y,
  share,
  box: BOX = SMALL,
  children,
}: {
  width: number
  height: number
  x: number
  y: number
  share: number
  /** Its size on the page, pixels. */
  box?: { width: number; height: number }
  children?: ReactNode
}) {
  const wide = BOX.width / share
  const high = (wide * height) / width
  const left = Math.min(0, Math.max(BOX.width - wide, BOX.width / 2 - x * wide))
  const top =
    high < BOX.height ? (BOX.height - high) / 2 : Math.min(0, Math.max(BOX.height - high, BOX.height / 2 - y * high))
  return (
    <span className="relative block shrink-0 overflow-hidden rounded bg-muted" style={BOX}>
      {children && (
        <span className="absolute block" style={{ width: wide, height: high, left, top }}>
          {children}
        </span>
      )}
      <span
        aria-hidden
        className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-fuchsia-500 shadow-[0_0_0_1px_white]"
        style={{ left: left + x * wide, top: top + y * high }}
      />
    </span>
  )
}
